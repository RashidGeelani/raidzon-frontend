import { useEffect, useState } from 'react';
import { requestInstallNudge } from '../../app/install';
import { Tabs } from '../../ui/Tabs';
import { TournamentLeaders } from '../scoring/components/SyncedLeaderboards';
import { api, type AccountSession } from '../identity/data/auth-client';
import { TournamentDashboard } from './TournamentDashboard';
import { MatchActions } from '../scorecard/MatchActions';
import type { LocalMatch } from '../scoring/domain/match-types';
import type { PreparedFixture } from './types';
import type { TournamentListItem } from './data/upcoming-fixtures';
import { DistrictFilter, usePlaces } from './PlaceFields';
import { placeQuery, rememberPlace, rememberedPlace, samePlace, venueText, type Place } from './data/places';
import { RequestToJoin } from './RequestToJoin';
import type { Sponsor } from './sponsors';
import type { Focus } from '../notifications/notification-client';
import { BracketView, GroupTables, StagedFixtures } from './FormatViews';
import { TournamentPosterButton, tournamentLink } from '../posters/PosterShareButton';
import { FORMAT_LABELS, sideName, type FormatFixture, type FormatStanding, type TournamentFormat, type TournamentGroup } from './data/format-types';

export interface PublicTournamentDetail {
  tournament: TournamentListItem;
  teams: { id: string; name: string; players: string[] }[];
  fixtures: FormatFixture[];
  standings: FormatStanding[];
  registrationOpen?: boolean;
  format?: TournamentFormat;
  groups?: TournamentGroup[];
  championId?: string | null;
  sponsors?: Sponsor[];
}

/** GET /public/explore: unfinished public matches (tournament fixtures and shared friendlies) and matching players. */
interface ExploreResult {
  live: { matchId: string; tournamentId: string | null; tournamentName: string | null; teamA: string; teamB: string; scoreA: number; scoreB: number; status: string }[];
  players: { playerId: string; name: string; matches: number; raidPoints: number; tacklePoints: number; teamName?: string | null }[];
}

export function TournamentExplorer({ account, online, matches, onPrepareFixture, onScoreMatch, focus = null }: {
  account: AccountSession | null; online: boolean; matches: LocalMatch[]; onPrepareFixture: (fixture: PreparedFixture) => void;
  onScoreMatch?: (id: string) => void; focus?: Focus | null;
}) {
  const [mine, setMine] = useState(false);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const places = usePlaces(online);
  const [chosen, setChosen] = useState(rememberedPlace);
  // Filter only while the filter is on screen, so a remembered district never narrows the list with no way to clear it.
  const place = chosen && places?.places.some((item) => samePlace(item, chosen)) ? chosen : null;
  const placeKey = placeQuery(place);
  function choosePlace(next: Place | null) {
    const kept = next && { state: next.state, district: next.district };
    setChosen(kept);
    rememberPlace(kept);
  }
  const [items, setItems] = useState<TournamentListItem[]>([]);
  const [explore, setExplore] = useState<ExploreResult>({ live: [], players: [] });
  const [joined, setJoined] = useState<string[]>([]);
  const [own, setOwn] = useState<string[]>([]);
  const [detail, setDetail] = useState<PublicTournamentDetail | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [detailTab, setDetailTab] = useState<'teams' | 'matches' | 'standings' | 'bracket' | 'leaders'>('teams');
  useEffect(() => { setMine(false); setDetail(null); }, [account?.accountId]);
  // A tapped notification opens the organizer's own view of that tournament.
  useEffect(() => {
    if (!focus?.tournamentId) return;
    if (focus.view === 'public') { setMine(false); void open(focus.tournamentId); return; }
    if (account) { setCreating(false); setMine(true); setDetail(null); }
    // open() only reads state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.nonce, focus?.tournamentId, account]);
  useEffect(() => {
    let active = true;
    if (!online) { setMessage('Reconnect to browse tournaments.'); return; }
    setMessage('Loading tournaments…');
    void api<TournamentListItem[]>(`/public/tournaments?search=${encodeURIComponent(query)}${placeKey}`)
      .then((value) => { if (active) { setItems(value); setMessage(''); } })
      .catch(() => { if (active) setMessage('Could not load tournaments. Please try again.'); });
    // Live matches refresh every 30 s; the player list follows the search.
    const loadExplore = () => api<ExploreResult>(`/public/explore?search=${encodeURIComponent(query)}${placeKey}`)
      .then((value) => { if (active) setExplore(value); }).catch(() => undefined);
    void loadExplore();
    const timer = setInterval(() => void loadExplore(), 30_000);
    return () => { active = false; clearInterval(timer); };
  }, [query, online, placeKey]);
  useEffect(() => {
    let active = true;
    setJoined([]);
    setOwn([]);
    if (account && online) {
      void api<string[]>('/account/joined-tournaments', undefined, account.token)
        .then((value) => { if (active) setJoined(value); }).catch(() => undefined);
      // Tournaments this account organizes: managed from My tournaments, not joined or requested.
      void api<{ id: string }[]>('/tournaments', undefined, account.token)
        .then((value) => { if (active) setOwn(value.map((item) => item.id)); }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [account?.accountId, account?.token, online, mine]);
  async function open(id: string) {
    setDetailTab('teams');
    setBusy(true); setMessage('');
    try {
      const [result, mineNow] = await Promise.all([
        api<PublicTournamentDetail>(`/public/tournaments/${id}`),
        account ? api<{ id: string }[]>('/tournaments', undefined, account.token).catch(() => null) : Promise.resolve(null),
      ]);
      if (mineNow) setOwn(mineNow.map((item) => item.id));
      setDetail(result);
    }
    catch { setMessage('Could not load tournament details.'); }
    finally { setBusy(false); }
  }
  async function join(id: string) {
    if (!account) { setMessage('Sign in with your phone below to join this tournament.'); return; }
    setBusy(true);
    try {
      await api(`/tournaments/${id}/join`, {}, account.token);
      setJoined((current) => [...new Set([...current, id])]);
      setMessage('Joined. Its fixtures and scores now appear in Matches.');
      requestInstallNudge('followed');
    } catch { setMessage('Could not join. Please reconnect and try again.'); }
    finally { setBusy(false); }
  }
  const teamName = (id: string) => detail?.teams.find((team) => team.id === id)?.name ?? 'Team';
  return <section className="tournament-screen" aria-label="Browse tournaments">
    <div className="list-filter-tabs">
      <button className={!mine ? 'active' : ''} onClick={() => { setMine(false); setDetail(null); }}>Explore tournaments</button>
      {account && <button className={mine ? 'active' : ''} onClick={() => { setCreating(false); setMine(true); }}>My tournaments</button>}
    </div>
    {mine && account ? <TournamentDashboard account={account} online={online} matches={matches} onPrepareFixture={onPrepareFixture} onScoreMatch={onScoreMatch} startCreating={creating} focus={focus} /> : <>
      {!detail ? <>
        <header className="list-screen-heading"><h2>Tournaments</h2><p>Find competitions, follow teams, and catch every score.</p></header>
        <form className="tournament-search" onSubmit={(event) => { event.preventDefault(); setQuery(search.trim()); }}>
          <label><span className="sr-only">Search tournaments by name, venue, team or player</span><input type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} placeholder="Name, team or venue" /></label>
          <button type="submit" disabled={!online}>Search</button>
        </form>
        {places && <DistrictFilter options={places} place={place} onChange={choosePlace} />}
        {explore.live.length > 0 && <section className="home-block" aria-label="Live now">
          <h2><i className="dot live" aria-hidden="true" /> Live now</h2>
          {explore.live.map((match) => <article className="home-match" key={match.matchId}>
            <span className="home-match-meta">{match.tournamentName ?? 'Friendly match'}</span>
            <span className="home-match-teams"><strong>{match.teamA}</strong><b>{match.scoreA} : {match.scoreB}</b><strong>{match.teamB}</strong></span>
            <MatchActions matchId={match.matchId} matches={matches} onScore={onScoreMatch} />
          </article>)}
        </section>}
        {explore.players.length > 0 && <section className="home-block" aria-label="Players">
          <h2>Players</h2>
          {explore.players.map((player) => <a className="leaderboard-row" key={player.playerId} href={`/players/${player.playerId}`}>
            <span className="player-avatar">{player.name.slice(0, 1)}</span>
            <span className="leaderboard-person"><strong>{player.name}</strong><small>{[player.teamName, `${player.matches} ${player.matches === 1 ? 'match' : 'matches'}`].filter(Boolean).join(' · ')}</small></span>
            <span className="leaderboard-points"><strong>{player.raidPoints + player.tacklePoints}</strong><small>points</small></span>
          </a>)}
        </section>}
        {query && items.length > 0 && <h2 className="explore-results-title">Tournaments</h2>}
        <div className="tournament-list">{items.map((item) => <button className="tournament-list-card" key={item.id} disabled={!online || busy} onClick={() => void open(item.id)}>
          <span className="tournament-card-top"><strong>{item.name}</strong>{own.includes(item.id) ? <em>ORGANIZER</em> : joined.includes(item.id) && <em>JOINED</em>}</span>
          <span className="tournament-card-venue">{venueText(item)}</span><span className="tournament-card-date">{item.startsOn}</span>
        </button>)}</div>
        {!message && items.length === 0 && (place
          ? <div className="list-empty"><p>No tournaments in {place.district}{query ? ` match “${query}”` : ' yet'}.</p><button type="button" className="secondary" onClick={() => choosePlace(null)}>Show all districts</button></div>
          : <p className="list-empty">No tournaments found.</p>)}
      </> : <>
        <header className="tournament-detail-header"><button className="tournament-back" onClick={() => setDetail(null)} aria-label="Back to tournament search">←</button><div><h2>{detail.tournament.name}</h2><p>{venueText(detail.tournament)} · {detail.tournament.startsOn}</p></div>
          {own.includes(detail.tournament.id)
            ? <button className="tournament-join-inline" onClick={() => { setCreating(false); setMine(true); setDetail(null); }}>Manage</button>
            : <button className={`tournament-join-inline ${joined.includes(detail.tournament.id) ? 'joined' : ''}`} disabled={busy || !online || joined.includes(detail.tournament.id)} onClick={() => void join(detail.tournament.id)}>{joined.includes(detail.tournament.id) ? '✓ Joined' : 'Join'}</button>}
        </header>
        {own.includes(detail.tournament.id)
          ? <p className="muted">You organize this tournament. Manage teams, fixtures and scoring from My tournaments.</p>
          : <>
            <p className="muted">Join to follow matches. Only the organizer can manage and score them.</p>
            <RequestToJoin account={account} online={online} tournamentId={detail.tournament.id} registrationOpen={detail.registrationOpen !== false} />
          </>}
        {detail.format && <p className="tournament-format-chip">{FORMAT_LABELS[detail.format.type]}{detail.format.type === 'GROUPS_KNOCKOUT' ? ` · ${detail.format.groupCount} group${detail.format.groupCount === 1 ? '' : 's'}` : ''}</p>}
        {detail.championId && <div className="champion-banner"><span aria-hidden="true">🏆</span><div><small>CHAMPIONS</small><strong>{teamName(detail.championId)}</strong></div></div>}
        <Tabs
          label="Tournament information"
          value={detailTab}
          onChange={setDetailTab}
          items={(['teams', 'matches', 'standings', 'bracket', 'leaders'] as const)
            .filter((tab) => (tab === 'bracket' ? !!detail.format && detail.format.type !== 'LEAGUE' : tab === 'standings' ? detail.format?.type !== 'KNOCKOUT' : true))
            .map((tab) => ({ value: tab, label: tab === 'standings' ? 'Table' : tab[0].toUpperCase() + tab.slice(1) }))}
        />
        {detailTab === 'teams' && <><h3>Teams</h3><ul className="tournament-team-list">{detail.teams.map((team, index) => <li key={team.id}><span className={`tournament-team-mark side-${index % 2}`} aria-hidden="true">{team.name.slice(0, 2).toUpperCase()}</span><span className="tournament-team-text"><strong>{team.name}</strong><small>{team.players.length ? `${team.players.length} player${team.players.length === 1 ? '' : 's'}` : 'Squad not added yet'}</small></span></li>)}</ul></>}
        {detailTab === 'matches' && <>
        <StagedFixtures fixtures={detail.fixtures} groups={detail.groups ?? []} renderFixture={(fixture) => <article className="upcoming-match-card">{fixture.roundName && <small className="fixture-stage">{fixture.roundName}</small>}<strong>{sideName(fixture, 'A', teamName)} vs {sideName(fixture, 'B', teamName)}</strong><p>{fixture.status ? `${fixture.scoreA ?? 0} : ${fixture.scoreB ?? 0} · ${fixture.status.replaceAll('_', ' ')}` : 'Upcoming'}</p><small>{fixture.scheduledAt ? new Date(fixture.scheduledAt).toLocaleString() : 'Time to be confirmed'}</small>{fixture.matchId && <MatchActions matchId={fixture.matchId} matches={matches} onScore={onScoreMatch} completed={fixture.status === 'COMPLETED'} />}</article>} />
        {!detail.fixtures.length && <p>No fixtures yet.</p>}
        <TournamentPosterButton detail={detail} kind="fixtures" link={tournamentLink(detail.tournament.id)} />
        </>}
        {detailTab === 'standings' && <><GroupTables standings={detail.standings} groups={detail.groups ?? []} format={detail.format} /><TournamentPosterButton detail={detail} kind="table" link={tournamentLink(detail.tournament.id)} /></>}
        {detailTab === 'leaders' && <TournamentLeaders tournamentId={detail.tournament.id} online={online} />}
        {detailTab === 'bracket' && <BracketView fixtures={detail.fixtures} teamName={teamName} championId={detail.championId} />}
      </>}
      {message && <p role="status">{message}</p>}
    </>}
  </section>;
}
