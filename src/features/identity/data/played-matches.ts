import { api, ApiError } from './api';

export interface PlayedMatch {
  id: string;
  teamA: string;
  teamB: string;
  scoreA: number;
  scoreB: number;
  status: string;
  playedAt: number;
  tournamentName: string | null;
  raidPoints: number;
  tacklePoints: number;
  counts: boolean;
  /** Why it doesn't count; null when it does. Newer servers may send codes not listed below. */
  reason: string | null;
  /** The public page /watch/{id} opens. */
  viewable: boolean;
}
export interface PlayedPage {
  matches: PlayedMatch[];
  /** Pass as `before` for older matches; null on the last page. */
  nextBefore: string | null;
}

export const STATS_RULE =
  'Only completed tournament matches count, in tournaments with at least 4 teams and 3 completed matches. Friendlies, practice matches and matches scored by someone who also played in them don’t count. Some older matches still count under the earlier rule.';

const REASONS = new Map([
  ['FRIENDLY', 'Friendly, not counted'],
  ['NOT_FINISHED', 'Not finished, not counted'],
  ['REMOVED', 'Removed by RaidzOn, not counted'],
  ['PRACTICE', 'Practice, not counted'],
  ['SELF_SCORED', 'Scorer also played, not counted'],
  ['TOURNAMENT_TOO_SMALL', 'Tournament too small so far, not counted'],
  ['TEST_DATA', 'Test match, not counted'],
]);
export const countLabel = (match: Pick<PlayedMatch, 'counts' | 'reason'>) =>
  match.counts ? 'Counts' : (REASONS.get(match.reason ?? '') ?? 'Not counted');

/** One page, newest first. Null when the server is too old to have this list. */
export async function loadPlayedMatches(token: string, before?: string): Promise<PlayedPage | null> {
  try {
    const page = await api<PlayedPage>(
      `/account/played-matches${before ? `?before=${encodeURIComponent(before)}` : ''}`,
      undefined,
      token,
    );
    return Array.isArray(page?.matches) ? page : null;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
