import { useEffect, useRef, useState } from 'react';
import { api, ApiError, deviceCredentials, type AccountSession } from '../data/auth-client';
import { db, normalizePhone } from '../../matches/data/match-repository';
import { needsSync, syncMatch } from '../../sync/data/sync-matches';
import { markSynced, runSerialized } from '../../sync/data/live-sync';
import { isScorable, type LocalMatch } from '../../scoring/domain/match-types';
import { WidgetPhoneSignIn } from './WidgetPhoneSignIn';
import { clearSession, flushLogouts, restoreSession, saveSession } from '../data/session-store';
import { AccountDashboard } from './AccountDashboard';
import { clearAllSetupDrafts } from '../../matches/data/setup-draft';
import { claimDeviceGuestMatches, isClaimableGuest } from '../data/claim-guest-matches';
import { TournamentExplorer } from '../../tournaments/TournamentExplorer';
import { TeamsScreen } from '../../teams/TeamsScreen';
import type { Focus } from '../../notifications/notification-client';
import type { PreparedFixture } from '../../tournaments/types';

export function AccountSync({
  online,
  matches,
  onPrepareFixture,
  onScoreMatch,
  onSignedIn,
  section = 'all',
  focus = null,
}: {
  online: boolean;
  matches: LocalMatch[];
  onPrepareFixture: (fixture: PreparedFixture) => void;
  onScoreMatch?: (id: string) => void;
  onSignedIn?: () => void;
  section?: 'all' | 'tournaments' | 'teams' | 'profile';
  focus?: Focus | null;
}) {
  // Session survives reload until expiry; scoring remains available independently.
  const [account, setAccount] = useState<AccountSession | null>(null);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<{
    challengeId: string;
    expiresAt: number;
    resendAt: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [available, setAvailable] = useState<boolean | null>(null);
  const [widgetAvailable, setWidgetAvailable] = useState(false);
  const [capabilityError, setCapabilityError] = useState(false);
  const [capabilityRetry, setCapabilityRetry] = useState(0);
  useEffect(() => { if (account) onSignedIn?.(); }, [account, onSignedIn]);
  useEffect(() => {
    void restoreSession()
      .then(setAccount)
      .catch(() => setMessage('Unable to restore sign-in. Local scoring remains available.'));
  }, []);
  useEffect(() => {
    if (!online || account) return;
    let active = true;
    setCapabilityError(false);
    setAvailable(null);
    setWidgetAvailable(false);
    void api<{ smsAvailable: boolean; widgetAvailable?: boolean }>('/auth/capabilities')
      .then((result) => {
        if (!active) return;
        setAvailable(result.smsAvailable);
        setWidgetAvailable(result.widgetAvailable === true);
      })
      .catch(() => { if (active) setCapabilityError(true); });
    return () => { active = false; };
  }, [online, account, capabilityRetry]);
  const working = useRef(false);
  async function run(work: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setMessage('');
    try {
      await work();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Unable to connect. Your matches are saved on this device.',
      );
      if (error instanceof ApiError && error.status === 401) {
        await clearSession(account ?? undefined);
        setAccount(null);
      }
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function synchronize(session: AccountSession) {
    await flushLogouts().catch(() => undefined);
    await claimDeviceGuestMatches(session);
    let count = 0;
    let failed = 0;
    for (const match of await db.matches.toArray()) {
      if (!isScorable(match.rulesetVersion) || !needsSync(match))
        continue;
      if (match.serverAccountId && match.serverAccountId !== session.accountId) continue;
      if (match.localAccountId && match.localAccountId !== session.accountId) continue;
      if (match.scoringDelegated) continue;
      if (match.ownerSessionId !== session.deviceId) continue;
      if (!match.localAccountId && !match.serverAccountId) continue;
      try {
        // Shares the per-match queue with live scoring, so the two never upload the same match at once.
        await runSerialized(match.id, () => syncMatch(match.id, session));
        markSynced(match.id);
        count++;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) throw error;
        failed++;
      }
    }
    setMessage(
      failed
        ? `${failed} match${failed === 1 ? '' : 'es'} could not sync yet. Saved scores remain on this device.`
        : count
        ? `${count} match${count === 1 ? '' : 'es'} synchronized.`
        : 'Your matches are up to date.',
    );
  }
  const pendingVersions = matches
    .filter(needsSync)
    .map((m) => `${m.id}:${m.version}:${m.localAccountId ?? ''}`)
    .join('|');
  useEffect(() => {
    if (!online) return;
    const attempt = () => {
      if (account) void run(() => synchronize(account));
      else void flushLogouts().catch(() => undefined);
    };
    const timer = setTimeout(attempt, 500);
    const retry = setInterval(attempt, 15000);
    return () => {
      clearTimeout(timer);
      clearInterval(retry);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, account, pendingVersions]);
  const pending = account
    ? matches.filter((match) =>
        isClaimableGuest(match, account) ||
        (needsSync(match) &&
          (match.localAccountId === account.accountId || match.serverAccountId === account.accountId)),
      ).length
    : 0;
  // Sync status, sign-out and upload errors belong to Profile, not to Tournaments or Teams.
  const accountArea = section === 'profile' || section === 'all';
  return (
    <section className={`account-sync ${section === 'profile' ? 'account-sync-profile' : section === 'tournaments' ? 'account-sync-tournaments' : section === 'teams' ? 'account-sync-teams' : ''}`}>
      <h2>{section === 'tournaments' ? 'My tournaments' : section === 'teams' ? 'My teams' : account ? 'Your account' : 'Sign in'}</h2>
      {!account && section === 'teams' && (
        <div className="profile-guest" aria-label="Signed-out teams">
          <span className="profile-avatar" aria-hidden="true">⚑</span>
          <h2>Your teams</h2>
          <p>Sign in with your phone to save squads, add a manager and coach, and load a lineup in one tap.</p>
        </div>
      )}
      {!account && section === 'profile' && (
        <div className="profile-guest" aria-label="Signed-out profile">
          <span className="profile-avatar" aria-hidden="true">G</span>
          <h2>Your raidzOn profile</h2>
          <p>Sign in with your phone to see your tournaments, teams, matches, and player performance.</p>
          <span className="profile-role">Guest scorer</span>
        </div>
      )}
      {!account && section === 'all' && <p>Score offline at any time. Sign in to back up matches from this device automatically when connected.</p>}
      {account && accountArea && <p role="status" className="account-sync-status">{pending ? `${pending} match${pending === 1 ? '' : 'es'} waiting to sync` : 'Matches are up to date'} · {online ? 'Online' : 'Offline'}</p>}
      {!online && <p>You’re offline. Continue scoring; reconnect to sign in or sync.</p>}
      {account && section === 'profile' && (
        <AccountDashboard
          key={account.accountId}
          account={account}
          online={online}
          revision={matches.map((match) => `${match.id}:${match.serverVersion ?? -1}`).join('|')}
          onOpenMatch={onScoreMatch}
        />
      )}
      {account && section === 'teams' && <TeamsScreen key={`teams-${account.accountId}`} account={account} online={online} focusTeamId={focus?.teamId || focus?.view === 'invitations' ? `${focus.teamId ?? ''}#${focus.nonce}` : undefined} />}
      {section === 'tournaments' ? (
        <TournamentExplorer
          key={`tournaments-${account?.accountId ?? 'guest'}`}
          account={account}
          online={online}
          matches={matches}
          onPrepareFixture={onPrepareFixture}
          onScoreMatch={onScoreMatch}
          focus={focus?.tournamentId ? focus : null}
        />
      ) : null}
      {account ? accountArea && (
        <div className="sync-controls">
          {busy && <span>Syncing saved matches…</span>}
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await clearSession(account);
                // Setup drafts hold players' phone numbers; don't leave them for the next person.
                clearAllSetupDrafts();
                setAccount(null);
                setChallenge(null);
                setCode('');
                setMessage('Signed out. Local matches remain available.');
                if (online) await flushLogouts();
              })
            }
          >
            Sign out
          </button>
          {section === 'profile' && <a className="delete-account-link" href="/delete-account">Delete my account</a>}
        </div>
      ) : (
        <div className="signin-card">
          <div className="signin-card-head">
            <span className="signin-card-icon" aria-hidden="true">✆</span>
            <div>
              <strong>Sign in with your phone</strong>
              <small>{widgetAvailable ? 'We’ll text you a verification code. No password needed.' : challenge ? `Enter the 6-digit code we sent to ${phone}.` : 'We’ll text you a 6-digit code. No password needed.'}</small>
            </div>
          </div>
          {available === null && !widgetAvailable ? (
        <div className="profile-signin-note" role="status">
          <p>{!online ? 'Connect to the internet to sign in.' : capabilityError ? 'The sign-in server could not be reached. Your offline matches remain saved on this device.' : 'Checking sign-in availability…'}</p>
          {online && capabilityError && <button className="secondary" onClick={() => setCapabilityRetry((value) => value + 1)}>Retry sign-in</button>}
        </div>
      ) : widgetAvailable ? (
        <WidgetPhoneSignIn
          online={online}
          onToken={async (accessToken) => {
            const credentials = await deviceCredentials();
            const session = await api<AccountSession>('/auth/widget', { accessToken, ...credentials });
            if (session.deviceId !== credentials.deviceId) throw new Error('Sign-in device mismatch.');
            await saveSession(session);
            setAccount(session);
          }}
        />
      ) : available === false ? (
        <p className="profile-signin-note">Phone sign-in is temporarily unavailable. You can still score offline; your matches stay saved on this device.</p>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const credentials = await deviceCredentials();
              if (challenge) {
                if (Date.now() >= challenge.expiresAt)
                  throw new Error('This code expired. Request a new code.');
                const session = await api<AccountSession>('/auth/verify', {
                  challengeId: challenge.challengeId,
                  code,
                  ...credentials,
                });
                if (session.deviceId !== credentials.deviceId)
                  throw new Error('Sign-in device mismatch.');
                await saveSession(session);
                setAccount(session);
                setCode('');
                setChallenge(null);
              } else {
                const result = await api<{
                  challengeId: string;
                  expiresAt: number;
                  resendAfterSeconds: number;
                }>('/auth/challenges', { phone: normalizePhone(phone), ...credentials });
                setChallenge({
                  ...result,
                  resendAt: Date.now() + result.resendAfterSeconds * 1000,
                });
                setMessage('Code requested. Enter the six-digit code from your SMS.');
              }
            });
          }}
        >
          <label>
            Mobile number
            <span className="signin-phone">
              <b aria-hidden="true">🇮🇳 +91</b>
              <input
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                value={phone}
                required
                disabled={!!challenge || busy}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="98765 43210"
              />
            </span>
          </label>
          {challenge && (
            <label>
              Verification code
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                required
                onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
              />
            </label>
          )}
          <div className="sync-controls">
            <button className="primary signin-card-submit" disabled={!online || busy}>
              {busy ? 'Please wait…' : challenge ? 'Sign in' : 'Send code'}
            </button>
            {challenge && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  if (Date.now() < challenge.resendAt) {
                    setMessage('Please wait 60 seconds between code requests.');
                    return;
                  }
                  setChallenge(null);
                  setCode('');
                  setMessage('Enter your number and request a new code.');
                }}
              >
                Change number / new code
              </button>
            )}
          </div>
        </form>
      )}
          <p className="signin-card-legal">Your number is never shown on public scorecards. <a href="/privacy">Privacy policy</a></p>
        </div>
      )}
      {message && (!account || accountArea) && <p role="status">{message}</p>}
      {accountArea && matches
        .filter((match) => match.syncError || match.fixtureRef?.linkError)
        .map((match) => (
          <p className="error" key={match.id}>
            {match.name}: {match.syncError || `not counted in the tournament — ${match.fixtureRef?.linkError}`}
          </p>
        ))}
    </section>
  );
}
