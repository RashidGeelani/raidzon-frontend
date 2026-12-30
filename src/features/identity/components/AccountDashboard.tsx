import { useEffect, useState } from 'react';
import { api, type AccountSession } from '../data/auth-client';
import { OPEN_NOTIFICATIONS } from '../../notifications/notification-client';
import { ShareScorecard } from '../../scorecard/ShareScorecard';
import { EditPlayerProfile } from './EditPlayerProfile';
import { PlayedMatches } from './PlayedMatches';
import { STATS_RULE } from '../data/played-matches';
import { AdminReports, AdminStats } from './AdminReports';
import { AdminProblems } from './AdminProblems';
import { ReportProblem } from '../../support/ReportProblem';
import { APP_RELEASE } from '../../legal/InfoPages';
import { ContinueScoringHere } from '../../sync/MatchHandover';

interface Dashboard {
  accountId: string;
  phone: string;
  playerProfile: {
    id: string;
    name: string;
    matchCount: number;
    raidPoints: number;
    tacklePoints: number;
    superRaids: number;
    superTackles: number;
    /** Completed matches with 10+ raid points. Older servers may not send it. */
    superTens?: number;
    /** Completed matches with 5+ tackle points. */
    highFives?: number;
  } | null;
  tournamentCount: number;
  teamCount: number;
  ownedMatchCount: number;
  recentMatches: {
    id: string;
    teamA: string;
    teamB: string;
    status: string;
    scoreA: number;
    scoreB: number;
    updatedAt: number;
    /** Quick match with filled-in names: not counted in stats. */
    practice?: boolean;
    /** Taken down by a RaidzOn admin. */
    removed?: boolean;
    /** You score this unfinished match, but on another phone: it can be moved here. */
    scoringElsewhere?: boolean;
  }[];
  /** This account can review match reports. */
  admin?: boolean;
}
export function AccountDashboard({
  account,
  online,
  revision,
  onOpenMatch,
}: {
  account: AccountSession;
  online: boolean;
  revision: string;
  /** Opens a match after it was moved to this phone. */
  onOpenMatch?: (matchId: string) => void;
}) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!online) return;
    let active = true;
    void api<Dashboard>('/account/dashboard', undefined, account.token)
      .then((result) => {
        if (!active) return;
        if (result.accountId !== account.accountId)
          throw new Error('Account response did not match this session.');
        setData(result);
        setError('');
      })
      .catch(() => {
        if (active) setError('Unable to load your account. Local scoring is still available.');
      });
    return () => {
      active = false;
    };
  }, [account.accountId, account.token, online, revision, refresh]);
  const profile = data?.playerProfile;
  const displayName = profile?.name ?? 'Court organizer';
  const initials = displayName.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
  return (
    <section aria-label="My account" className="account-dashboard profile-screen">
      {data && <>
        <header className="profile-hero">
          <span className="profile-avatar" aria-hidden="true">{initials}</span>
          <h2>{displayName}</h2>
          <p>{data.phone}</p>
          {/* Role from what the account actually does, not a fixed label. */}
          {(data.tournamentCount ?? 0) > 0 ? <span className="profile-role">🏆 Tournament Organizer</span>
            : data.ownedMatchCount > 0 ? <span className="profile-role">📋 Match Scorer</span>
            : profile ? <span className="profile-role">⚡ Player</span> : null}
        </header>
        <div className="profile-summary" aria-label="Organizer totals">
          <div><strong>{data.tournamentCount ?? 0}</strong><span>Tournaments</span></div>
          <div><strong>{data.teamCount ?? 0}</strong><span>Teams</span></div>
          <div><strong>{data.ownedMatchCount}</strong><span>Matches</span></div>
        </div>
        <section className="profile-performance" aria-label="Player performance">
          <div className="profile-section-title">
            <h3>My player profile</h3>
            <span>{profile ? `${profile.matchCount} match appearances` : 'No linked player record yet'}</span>
          </div>
          <div className="profile-performance-grid">
            <div><strong>{profile?.raidPoints ?? 0}</strong><span>Raid points</span></div>
            <div><strong>{profile?.tacklePoints ?? 0}</strong><span>Tackle points</span></div>
            <div><strong>{profile?.superRaids ?? 0}</strong><span>Super raids</span></div>
            <div><strong>{profile?.superTackles ?? 0}</strong><span>Super tackles</span></div>
          </div>
          <div className="profile-performance-grid profile-milestones" aria-label="Match milestones">
            <div className="super-ten">
              <strong>{profile?.superTens ?? 0}</strong>
              <em className="milestone-tag super-ten">Super 10</em>
              <span>10+ raid pts in a match</span>
            </div>
            <div className="high-five">
              <strong>{profile?.highFives ?? 0}</strong>
              <em className="milestone-tag high-five">High 5</em>
              <span>5+ tackle pts in a match</span>
            </div>
          </div>
          {!profile && <p>When a team adds your verified number and that match syncs, your player stats will appear here.</p>}
          <p className="field-note profile-stats-rule">{STATS_RULE}</p>
        </section>
        <PlayedMatches account={account} online={online} revision={revision} />
        <div className="profile-menu">
          <div className="profile-menu-row">
            <span className="profile-menu-icon" aria-hidden="true">✎</span>
            <div><strong>Edit Profile</strong><small>Update your player name</small></div>
            {profile ? <EditPlayerProfile account={account} phone={data.phone} name={profile.name} online={online} onSaved={() => setRefresh((value) => value + 1)} /> : <span className="profile-later">Link a player first</span>}
          </div>
          <button type="button" className="profile-menu-row profile-menu-link" onClick={() => window.dispatchEvent(new Event(OPEN_NOTIFICATIONS))}><span className="profile-menu-icon" aria-hidden="true">♢</span><div><strong>Notifications</strong><small>Join requests, approvals and team updates</small></div><span className="profile-menu-chevron" aria-hidden="true">›</span></button>
          <a className="profile-menu-row profile-menu-link" href="/help"><span className="profile-menu-icon" aria-hidden="true">?</span><div><strong>Help & Support</strong><small>How scoring works, FAQs and contact · {APP_RELEASE}</small></div><span className="profile-menu-chevron" aria-hidden="true">›</span></a>
          <a className="profile-menu-row profile-menu-link" href="/privacy"><span className="profile-menu-icon" aria-hidden="true">⛉</span><div><strong>Privacy policy</strong><small>What we collect and how it is used</small></div><span className="profile-menu-chevron" aria-hidden="true">›</span></a>
        </div>
        <ReportProblem page="Profile" />
        {data.recentMatches.some((match) => match.scoringElsewhere) && (
          <section className="handover-list" aria-label="Live on another phone">
            <h3>Live on another phone</h3>
            <p className="field-note">You are scoring these matches on a different phone. If that phone is lost or not working, carry on here.</p>
            <ul>
              {data.recentMatches.filter((match) => match.scoringElsewhere).map((match) => (
                <li key={match.id}>
                  <strong>{match.teamA} {match.scoreA}–{match.scoreB} {match.teamB}</strong>
                  <small><span className="handover-badge">Live on another phone</span> · updated {new Date(match.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
                  <ContinueScoringHere
                    matchId={match.id}
                    title={`${match.teamA} vs ${match.teamB}`}
                    online={online}
                    phone={data.phone}
                    onDone={(id) => {
                      setRefresh((value) => value + 1);
                      onOpenMatch?.(id);
                    }}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
        <details className="profile-matches">
          <summary>My synced matches · {data.ownedMatchCount}</summary>
          {data.recentMatches.length ? <ul>{data.recentMatches.map((match) => <li key={match.id}>
            <strong>{match.teamA} {match.scoreA}–{match.scoreB} {match.teamB}</strong>
            <small>{match.status === 'COMPLETED' ? 'Completed' : 'In progress'} · {new Date(match.updatedAt).toLocaleString()}{match.practice ? ' · Practice, not counted in stats' : ''}</small>
            {match.removed ? <><small className="match-removed-note">Removed by RaidzOn after a report. It no longer counts and can’t be shared.</small><ReportProblem match={{ id: match.id, title: `${match.teamA} ${match.scoreA}–${match.scoreB} ${match.teamB}` }} page="Profile" /></> : <ShareScorecard matchId={match.id} token={account.token} online={online} />}
          </li>)}</ul> : <p>Your synced matches will appear here.</p>}
          {data.ownedMatchCount > 20 && <p>Showing your 20 most recently updated matches.</p>}
        </details>
        {data.admin && <AdminStats account={account} online={online} />}
        {data.admin && <AdminReports account={account} online={online} />}
        {data.admin && <AdminProblems account={account} online={online} />}
      </>}
      {!online && (
        <p>
          Offline —{' '}
          {data ? 'showing the last loaded account details.' : 'reconnect to load your profile.'}
        </p>
      )}
      {online && !data && !error && <p>Loading account…</p>}
      {error && <p>{error} <button className="quiet" disabled={!online} onClick={() => setRefresh((value) => value + 1)}>Try again</button></p>}
    </section>
  );
}
