import { api, type AccountSession } from '../identity/data/api';

export const PROBLEM_CATEGORIES = [
  { value: 'NOT_WORKING', label: 'Something isn’t working' },
  { value: 'WRONG_STATS', label: 'Wrong score or stats' },
  { value: 'ACCOUNT', label: 'Account or sign-in' },
  { value: 'MATCH_REMOVED', label: 'My match was removed' },
  { value: 'OTHER', label: 'Something else' },
] as const;
export type ProblemCategory = (typeof PROBLEM_CATEGORIES)[number]['value'];
export const categoryLabel = (value: string) => PROBLEM_CATEGORIES.find((item) => item.value === value)?.label ?? value;
export const MAX_MESSAGE = 1000;

export interface ReportMatchChoice { id: string; title: string }

/** Browser and phone type in plain words, e.g. "Chrome 131 on Android". Nothing that identifies the person. */
export function describeBrowser(userAgent: string) {
  const system = /Android/.test(userAgent) ? 'Android' : /iPhone|iPad|iPod/.test(userAgent) ? 'iPhone or iPad' : /Windows/.test(userAgent) ? 'Windows'
    : /Macintosh/.test(userAgent) ? 'Mac' : /Linux|CrOS/.test(userAgent) ? 'Linux' : 'an unknown device';
  // Order matters: Edge and Samsung Internet also say Chrome, and Chrome also says Safari.
  const browsers: [string, RegExp][] = [
    ['Edge', /Edg(?:A|iOS)?\/(\d+)/], ['Samsung Internet', /SamsungBrowser\/(\d+)/], ['Opera', /OPR\/(\d+)/], ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
    ['Chrome', /(?:Chrome|CriOS)\/(\d+)/], ['Safari', /Version\/(\d+).*Safari/],
  ];
  for (const [name, pattern] of browsers) {
    const version = userAgent.match(pattern)?.[1];
    if (version) return `${name} ${version} on ${system}`;
  }
  return `A browser on ${system}`;
}

let available: Promise<boolean> | null = null;
/** False on servers from before this feature (they would refuse the report). A failed check is tried again next time. */
export function problemReportsAvailable() {
  available ??= api<{ problemReports?: boolean }>('/auth/capabilities')
    .then((result) => result?.problemReports === true)
    .catch(() => { available = null; return false; });
  return available;
}

/** The person's own matches to choose from: ones they created, then ones they played in. A failed list is just left out. */
export async function ownMatches(session: AccountSession): Promise<ReportMatchChoice[]> {
  interface Row { id: string; teamA: string; teamB: string; scoreA: number; scoreB: number }
  const [created, played] = await Promise.all([
    api<{ recentMatches?: Row[] }>('/account/dashboard', undefined, session.token).then((data) => data?.recentMatches ?? []).catch(() => []),
    api<{ matches?: Row[] }>('/account/played-matches', undefined, session.token).then((data) => data?.matches ?? []).catch(() => []),
  ]);
  return [...new Map([...created, ...played].map((row) => [row.id, { id: row.id, title: `${row.teamA} ${row.scoreA}–${row.scoreB} ${row.teamB}` }])).values()];
}

export interface ProblemInput {
  /** Kept for every retry of the same report, so a lost answer doesn't file it twice. */
  id: string;
  category: ProblemCategory;
  message: string;
  matchId: string | null;
  appVersion: string;
  page: string;
  platform: string;
}
export const sendProblem = (session: AccountSession, input: ProblemInput) =>
  api<{ received: boolean }>('/account/problem-reports', input, session.token);
