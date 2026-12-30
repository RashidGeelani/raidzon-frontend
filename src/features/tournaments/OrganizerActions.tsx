import { useState } from 'react';
import { api, type AccountSession } from '../identity/data/auth-client';
import type { FormatFixture } from './data/format-types';
import { PlaceFields, placeFrom, usePlaces } from './PlaceFields';
import { detailsBody, detailsProblem, liveFixtures, removalNote, teamHasPlayed, type TeamRemoval } from './organizer-actions';

interface Info { name: string; venue: string; startsOn: string; halfMinutes: number; state?: string | null; district?: string | null }

/** Overview → "Edit details": the create form's fields; half length is fixed once a match has been played. */
export function EditTournamentDetails({ tournament, played, busy, online, finished, onSave }: {
  tournament: Info;
  played: boolean;
  busy: boolean;
  online: boolean;
  finished: boolean;
  onSave: (body: Info) => Promise<boolean>;
}) {
  const [problem, setProblem] = useState('');
  const places = usePlaces(online && !finished);
  if (finished) return null;
  return (
    <details className="tournament-action-form">
      <summary>Edit details</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const form = {
            name: String(data.get('name') ?? ''),
            venue: String(data.get('venue') ?? ''),
            startsOn: String(data.get('date') ?? ''),
            halfMinutes: Number(data.get('half') ?? tournament.halfMinutes),
          };
          const wrong = detailsProblem(form);
          setProblem(wrong);
          if (!wrong) void onSave({ ...detailsBody(form), ...(places ? placeFrom(data) : {}) }).then((saved) => { if (saved) (event.target as HTMLFormElement).closest('details')?.removeAttribute('open'); });
        }}
      >
        <fieldset disabled={busy || !online}>
          <label>Tournament name<input name="name" required maxLength={100} defaultValue={tournament.name} /></label>
          <label>Venue<input name="venue" required maxLength={160} defaultValue={tournament.venue} /></label>
          {places && <PlaceFields options={places} state={tournament.state} district={tournament.district} />}
          <label>Start date<input name="date" required type="date" defaultValue={tournament.startsOn} /></label>
          <label>
            Half duration (minutes)
            <input name="half" required type="number" min={1} max={60} defaultValue={tournament.halfMinutes} disabled={played} />
          </label>
          {played && <p className="field-note">Half length is fixed now that a match has been played. Scorers can still change it for a single match.</p>}
          {problem && <p role="alert" className="error">{problem}</p>}
          <button className="primary">Save details</button>
        </fieldset>
      </form>
    </details>
  );
}

/** Overview → "Finish tournament": only with no match being played; can't be undone. */
export function FinishTournament({ fixtures, finishedAt, busy, online, onFinish }: {
  fixtures: Pick<FormatFixture, 'matchId' | 'status'>[];
  finishedAt?: string | null;
  busy: boolean;
  online: boolean;
  onFinish: () => void;
}) {
  if (finishedAt)
    return (
      <div className="tournament-info-card">
        <small>FINISHED</small>
        <p>Finished on {new Date(finishedAt).toLocaleDateString()}. Results, the table and the champion stay on the public page. Nothing can be changed any more.</p>
      </div>
    );
  const live = liveFixtures(fixtures);
  const left = fixtures.filter((fixture) => !fixture.matchId).length;
  return (
    <div className="tournament-info-card">
      <small>FINISH TOURNAMENT</small>
      <p>When every match is played, finish the tournament. Team requests close and it becomes read-only: no more teams, rosters, fixtures or detail changes. This can’t be undone.</p>
      {live > 0 && <p role="status" className="field-note">{live === 1 ? 'A match is still being played. Finish it first.' : `${live} matches are still being played. Finish them first.`}</p>}
      <button
        type="button"
        className="danger"
        disabled={busy || !online || live > 0}
        onClick={() => {
          const unplayed = left ? `${left} fixture${left === 1 ? ' has' : 's have'} no match and will stay unplayed. ` : '';
          if (window.confirm(`Finish this tournament? ${unplayed}Team requests close and nothing can be changed afterwards. This can’t be undone.`)) onFinish();
        }}
      >
        Finish tournament
      </button>
    </div>
  );
}

/** Teams → a team → "Remove team": only before it has played; its unplayed fixtures go too. */
export function RemoveTeam<D>({ account, tournamentId, team, fixtures, generated, finished, busy, online, onRemoved }: {
  account: AccountSession;
  tournamentId: string;
  team: { id: string; name: string };
  fixtures: Pick<FormatFixture, 'matchId' | 'teamAId' | 'teamBId'>[];
  generated: boolean;
  finished: boolean;
  busy: boolean;
  online: boolean;
  onRemoved: (detail: D, note: string) => void;
}) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  if (finished) return null;
  if (teamHasPlayed(fixtures, team.id))
    return <p className="field-note">{team.name} has played (or is playing) a match in this tournament, so it can’t be removed. Its results stay in the table.</p>;
  return (
    <div className="tournament-action-form remove-team">
      <p className="field-note">
        Remove takes {team.name} and its roster out of this tournament. Its unplayed fixtures are deleted
        {generated ? '; fixtures made by Generate fixtures are cleared and need generating again' : ''}.
      </p>
      {error && <p role="alert" className="error">{error}</p>}
      <button
        type="button"
        className="danger"
        disabled={busy || working || !online}
        onClick={() => {
          if (!window.confirm(`Remove ${team.name}? Its roster and unplayed fixtures are removed from this tournament.${generated ? ' Generated fixtures are cleared, so generate them again afterwards.' : ''}`)) return;
          setWorking(true);
          setError('');
          api<TeamRemoval<D>>(`/tournaments/${tournamentId}/teams/${team.id}/remove`, {}, account.token)
            .then((result) => onRemoved(result.detail, removalNote(team.name, result)))
            .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not remove the team. Try again.'))
            .finally(() => setWorking(false));
        }}
      >
        {working ? 'Removing…' : 'Remove team'}
      </button>
    </div>
  );
}
