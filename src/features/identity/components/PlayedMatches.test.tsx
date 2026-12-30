import { afterEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { countLabel, loadPlayedMatches, type PlayedMatch } from '../data/played-matches';
import { PlayedMatchRow } from './PlayedMatches';

const match: PlayedMatch = {
  id: 'm1', teamA: 'Valley Raiders', teamB: 'Hill Tigers', scoreA: 31, scoreB: 28, status: 'COMPLETED', playedAt: 1_790_000_000_000,
  tournamentName: 'Valley Cup', raidPoints: 12, tacklePoints: 5, counts: true, reason: null, viewable: true,
};
const answer = (status: number, body: unknown) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
afterEach(() => vi.unstubAllGlobals());

it('shows the score, the player’s own points and that it counts', () => {
  const markup = renderToStaticMarkup(<PlayedMatchRow match={match} />);
  expect(markup).toContain('<a href="/watch/m1">Valley Raiders 31–28 Hill Tigers</a>');
  expect(markup).toContain('Valley Cup');
  expect(markup).toContain('You: 12 raid, 5 tackle');
  expect(markup).toContain('>Counts<');
});

it('never links a match that has no public page', () => {
  const markup = renderToStaticMarkup(<PlayedMatchRow match={{ ...match, counts: false, reason: 'FRIENDLY', viewable: false }} />);
  expect(markup).not.toContain('href');
  expect(markup).toContain('Friendly, not counted');
});

it('has plain wording for every reason, and for one it does not know', () => {
  const label = (reason: string | null) => countLabel({ counts: false, reason });
  for (const reason of ['REMOVED', 'NOT_FINISHED', 'PRACTICE', 'SELF_SCORED', 'TEST_DATA', 'FRIENDLY', 'TOURNAMENT_TOO_SMALL'])
    expect(label(reason)).toMatch(/.+, not counted$/);
  expect(label('SOMETHING_NEW')).toBe('Not counted');
  expect(label(null)).toBe('Not counted');
});

it('asks for older matches after the last one shown', async () => {
  answer(200, { matches: [match], nextBefore: null });
  expect((await loadPlayedMatches('t', 'm0'))?.matches).toHaveLength(1);
  expect(String(vi.mocked(fetch).mock.calls[0]![0])).toMatch(/\/api\/v1\/account\/played-matches\?before=m0$/);
});

it('treats an old server as "not available" but reports real failures', async () => {
  answer(404, { code: 'NOT_FOUND', message: 'Route not found.' });
  expect(await loadPlayedMatches('t')).toBeNull();
  answer(500, { code: 'SERVER_ERROR', message: 'x' });
  await expect(loadPlayedMatches('t')).rejects.toThrow();
});
