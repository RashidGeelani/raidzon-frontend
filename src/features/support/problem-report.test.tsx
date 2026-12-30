import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DistrictFilter, PlaceFields } from '../tournaments/PlaceFields';
import { loadPlaces, placeQuery, rememberPlace, rememberedPlace, samePlace, venueText, type PlaceOptions } from '../tournaments/data/places';
import { focusFor } from '../notifications/notification-client';
import { describeBrowser } from './problem-report';

const options: PlaceOptions = {
  states: ['Jammu and Kashmir', 'Punjab'], districts: { 'Jammu and Kashmir': ['Jammu', 'Srinagar'] },
  places: [{ state: 'Jammu and Kashmir', district: 'Srinagar', tournaments: 3 }],
};
afterEach(() => vi.unstubAllGlobals());

describe('problem reports', () => {
  it('names the browser in plain words, without the full user agent', () => {
    const android = 'Mozilla/5.0 (Linux; Android 14; SM-A155F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
    expect(describeBrowser(android)).toBe('Chrome 131 on Android');
    expect(describeBrowser(android.replace('Chrome/', 'SamsungBrowser/27.0 Chrome/'))).toBe('Samsung Internet 27 on Android');
    expect(describeBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')).toBe('Safari 18 on iPhone or iPad');
    expect(describeBrowser('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Edge 131 on Windows');
    expect(describeBrowser('something odd')).toBe('A browser on an unknown device');
  });
  it('a reply is only read in the notification list; it opens nothing', () => {
    expect(focusFor({ id: 'n', kind: 'PROBLEM_REPLY', title: 't', body: 'b', tournamentId: null, teamId: null, createdAt: '', read: false }, 1)).toBeNull();
  });
});

describe('tournament places', () => {
  it('adds the district to the venue unless it is already there', () => {
    expect(venueText({ venue: 'Polo Ground', district: 'Srinagar' })).toBe('Polo Ground, Srinagar');
    expect(venueText({ venue: 'Polo Ground, SRINAGAR', district: 'Srinagar' })).toBe('Polo Ground, SRINAGAR');
    expect(venueText({ venue: 'Polo Ground' })).toBe('Polo Ground');
  });
  it('matches districts without case and builds the query', () => {
    expect(samePlace({ state: 'Punjab', district: 'moga' }, { state: 'Punjab', district: 'Moga' })).toBe(true);
    expect(samePlace({ state: 'Punjab', district: 'Moga' }, { state: 'Delhi', district: 'Moga' })).toBe(false);
    expect(placeQuery({ state: 'Jammu and Kashmir', district: 'Srinagar' })).toBe('&state=Jammu%20and%20Kashmir&district=Srinagar');
    expect(placeQuery(null)).toBe('');
  });
  it('remembers the choice, and copes with blocked or broken storage', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    rememberPlace({ state: 'Punjab', district: 'Moga' });
    expect(rememberedPlace()).toEqual({ state: 'Punjab', district: 'Moga' });
    rememberPlace(null);
    expect(rememberedPlace()).toBeNull();
    store.set('raidzon:explore-district', '{oops');
    expect(rememberedPlace()).toBeNull();
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    rememberPlace({ state: 'Punjab', district: 'Moga' });
    expect(rememberedPlace()).toBeNull();
  });
  it('treats an older server as "no districts", but reports real failures', async () => {
    const answer = (status: number, json: unknown) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } }));
    answer(200, options); expect(await loadPlaces()).toEqual(options);
    answer(401, { code: 'UNAUTHORIZED', message: 'x' }); expect(await loadPlaces()).toBeNull();
    answer(404, { code: 'NOT_FOUND', message: 'x' }); expect(await loadPlaces()).toBeNull();
    answer(200, []); expect(await loadPlaces()).toBeNull();
    answer(500, { code: 'X', message: 'x' }); await expect(loadPlaces()).rejects.toThrow();
  });
  it('offers a list or a typed district, and hides an empty filter', () => {
    const fields = (state?: string, district?: string) => renderToStaticMarkup(<PlaceFields options={options} state={state} district={district} />);
    expect(fields()).not.toContain('name="district"');
    expect(fields('Jammu and Kashmir', 'Srinagar')).toMatch(/<select name="district">.*<option selected="">Srinagar/);
    expect(fields('Punjab', 'Moga')).toMatch(/<input[^>]*name="district" value="Moga"/);
    const filter = (value: PlaceOptions) => renderToStaticMarkup(<DistrictFilter options={value} place={null} onChange={() => {}} />);
    expect(filter({ ...options, places: [] })).toBe('');
    expect(filter(options)).toContain('Srinagar (3)');
  });
});
