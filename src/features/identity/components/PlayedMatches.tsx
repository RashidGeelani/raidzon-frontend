import { useEffect, useRef, useState } from 'react';
import type { AccountSession } from '../data/api';
import { ReportProblem } from '../../support/ReportProblem';
import { countLabel, loadPlayedMatches, type PlayedMatch } from '../data/played-matches';

export function PlayedMatchRow({ match }: { match: PlayedMatch }) {
  const title = `${match.teamA} ${match.scoreA}–${match.scoreB} ${match.teamB}`;
  return (
    <li>
      {match.viewable ? <a href={`/watch/${match.id}`}>{title}</a> : <strong>{title}</strong>}
      <small>{new Date(match.playedAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}{match.tournamentName ? ` · ${match.tournamentName}` : ''}</small>
      <span className="played-match-result">
        <span>You: {match.raidPoints} raid, {match.tacklePoints} tackle</span>
        <span className={`ui-chip${match.counts ? ' ui-chip-success' : ''}`}>{countLabel(match)}</span>
      </span>
      {match.reason === 'REMOVED' && <ReportProblem match={{ id: match.id, title }} page="Profile" />}
    </li>
  );
}

/** "Matches I played in" on Profile. Loads on its own, so a failure here never hides the rest of the profile. */
export function PlayedMatches({ account, online, revision }: { account: AccountSession; online: boolean; revision: string }) {
  const [matches, setMatches] = useState<PlayedMatch[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  // Bumped by every reload, so an older page that arrives late is not added to a fresh list.
  const generation = useRef(0);
  async function load(before?: string) {
    const current = before ? generation.current : ++generation.current;
    setBusy(true);
    setError(false);
    try {
      const page = await loadPlayedMatches(account.token, before);
      if (current !== generation.current) return;
      setUnsupported(!page);
      if (page) {
        setMatches((shown) => (before ? [...(shown ?? []), ...page.matches] : page.matches));
        setNext(page.nextBefore ?? null);
      }
    } catch {
      if (current === generation.current) setError(true);
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (!online) return;
    void load();
    return () => { generation.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.token, online, revision, retry]);
  if (unsupported) return null;
  return (
    <section className="played-matches ui-card" aria-labelledby="played-matches-title" aria-busy={busy}>
      <h3 id="played-matches-title">Matches I played in</h3>
      {matches && matches.length > 0 && <ul>{matches.map((match) => <PlayedMatchRow key={match.id} match={match} />)}</ul>}
      {matches?.length === 0 && <p>No matches yet. When a scorer adds you with your phone number, the match appears here.</p>}
      {!online && <p>{matches ? 'Offline. Showing the last loaded matches.' : 'Offline. Reconnect to load your matches.'}</p>}
      {online && !matches && !error && <p role="status">Loading your matches…</p>}
      {online && error && <p role="alert">Unable to load your matches. <button type="button" className="quiet" onClick={() => (matches && next ? void load(next) : setRetry((value) => value + 1))}>Try again</button></p>}
      {next && !(online && error) && <button type="button" className="secondary" disabled={!online || busy} onClick={() => void load(next)}>{busy ? 'Loading…' : 'Show older matches'}</button>}
    </section>
  );
}
