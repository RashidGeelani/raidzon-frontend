/**
 * Organizer tools on the tournament screen: edit details, remove a team, finish the tournament.
 * The server enforces every rule; these helpers word the result and hide buttons that can't work.
 */
import type { FormatFixture } from './data/format-types';

export interface DetailsForm { name: string; venue: string; startsOn: string; halfMinutes: number }

/** Same rules as creating a tournament: name up to 100, venue up to 160, a date, 1–60 minute halves. */
export function detailsProblem(form: DetailsForm) {
  if (!form.name.trim() || form.name.trim().length > 100) return 'Enter the tournament name (up to 100 characters).';
  if (!form.venue.trim() || form.venue.trim().length > 160) return 'Enter the venue (up to 160 characters).';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.startsOn)) return 'Choose the start date.';
  if (!Number.isInteger(form.halfMinutes) || form.halfMinutes < 1 || form.halfMinutes > 60) return 'Use 1–60 minutes per half.';
  return '';
}
export const detailsBody = (form: DetailsForm) => ({ name: form.name.trim(), venue: form.venue.trim(), startsOn: form.startsOn, halfMinutes: form.halfMinutes });

/** A team can be removed only while none of its fixtures has a match (started or finished). */
export const teamHasPlayed = (fixtures: Pick<FormatFixture, 'matchId' | 'teamAId' | 'teamBId'>[], teamId: string) =>
  fixtures.some((fixture) => !!fixture.matchId && (fixture.teamAId === teamId || fixture.teamBId === teamId));

export interface TeamRemoval<D> { detail: D; fixturesRemoved: number; regenerate: boolean }
/** What happened, in words, after a team was removed. */
export function removalNote(name: string, result: { fixturesRemoved: number; regenerate: boolean }) {
  const fixtures = result.fixturesRemoved === 1 ? '1 unplayed fixture' : `${result.fixturesRemoved} unplayed fixtures`;
  if (result.regenerate)
    return `${name} removed. The draw no longer fits, so ${fixtures} ${result.fixturesRemoved === 1 ? 'was' : 'were'} cleared: go to Format and generate the fixtures again.`;
  return result.fixturesRemoved ? `${name} removed, with ${fixtures}.` : `${name} removed.`;
}

/** Matches still being played: the tournament can't be finished until they end. */
export const liveFixtures = (fixtures: Pick<FormatFixture, 'matchId' | 'status'>[]) =>
  fixtures.filter((fixture) => !!fixture.matchId && fixture.status !== 'COMPLETED').length;

export const FINISHED_NOTE = 'This tournament is finished, so it can’t be changed.';
