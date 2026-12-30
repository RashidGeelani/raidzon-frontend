import { describe, expect, it } from 'vitest';
import { detailsBody, detailsProblem, liveFixtures, removalNote, teamHasPlayed } from './organizer-actions';

const form = { name: ' Valley Cup ', venue: 'Polo Ground', startsOn: '2026-12-01', halfMinutes: 20 };

describe('organizer tools', () => {
  it('checks edited details with the create rules and trims them', () => {
    expect(detailsProblem(form)).toBe('');
    expect(detailsProblem({ ...form, name: ' ' })).toBe('Enter the tournament name (up to 100 characters).');
    expect(detailsProblem({ ...form, venue: 'x'.repeat(161) })).toBe('Enter the venue (up to 160 characters).');
    expect(detailsProblem({ ...form, startsOn: '' })).toBe('Choose the start date.');
    expect(detailsProblem({ ...form, halfMinutes: 61 })).toBe('Use 1–60 minutes per half.');
    expect(detailsBody(form)).toEqual({ name: 'Valley Cup', venue: 'Polo Ground', startsOn: '2026-12-01', halfMinutes: 20 });
  });

  it('allows removing only a team that has not played, and words the result', () => {
    const fixtures = [{ matchId: 'm1', teamAId: 'a', teamBId: 'b' }, { matchId: null, teamAId: 'b', teamBId: 'c' }];
    expect(teamHasPlayed(fixtures, 'a')).toBe(true);
    expect(teamHasPlayed(fixtures, 'c')).toBe(false);
    expect(removalNote('Bulls', { fixturesRemoved: 2, regenerate: false })).toBe('Bulls removed, with 2 unplayed fixtures.');
    expect(removalNote('Bulls', { fixturesRemoved: 0, regenerate: false })).toBe('Bulls removed.');
    expect(removalNote('Bulls', { fixturesRemoved: 1, regenerate: true })).toBe(
      'Bulls removed. The draw no longer fits, so 1 unplayed fixture was cleared: go to Format and generate the fixtures again.',
    );
  });

  it('counts matches still being played (finishing waits for them)', () => {
    expect(liveFixtures([{ matchId: 'm1', status: 'LIVE' }, { matchId: 'm2', status: 'COMPLETED' }, { matchId: null, status: null }])).toBe(1);
  });
});
