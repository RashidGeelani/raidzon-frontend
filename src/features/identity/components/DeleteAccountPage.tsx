import { useEffect, useState } from 'react';
import { InfoLayout, SUPPORT_EMAIL } from '../../legal/InfoPages';
import { normalizePhone } from '../../matches/data/match-repository';
import { api, ApiError, deviceCredentials, type AccountSession } from '../data/auth-client';
import { clearSession, restoreSession, saveSession } from '../data/session-store';
import { checkProof, deleteAccount, deleteErrorMessage, GOES, STAYS } from '../data/delete-account';
import { WidgetPhoneSignIn } from './WidgetPhoneSignIn';

const signOutProof = (proof: AccountSession) => api('/auth/logout', {}, proof.token).catch(() => undefined);

/**
 * Phone + code, then a raidzOn session for this device. MSG91's widget where the server offers it
 * (like sign-in), otherwise raidzOn's own SMS code. fixedPhone: confirm that number without asking for it.
 */
function PhoneCode({
  online,
  widget,
  fixedPhone,
  sendLabel,
  verifyLabel,
  onSession,
}: {
  online: boolean;
  widget: boolean;
  fixedPhone?: string;
  sendLabel: string;
  verifyLabel: string;
  onSession: (session: AccountSession) => Promise<void>;
}) {
  const [phone, setPhone] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function exchange(path: string, body: object) {
    const device = await deviceCredentials();
    const session = await api<AccountSession>(path, { ...body, ...device });
    if (session.deviceId !== device.deviceId) throw new Error('Sign-in device mismatch.');
    await onSession(session);
  }
  if (widget)
    return (
      <WidgetPhoneSignIn
        online={online}
        fixedPhone={fixedPhone}
        sendLabel={sendLabel}
        verifyLabel={verifyLabel}
        onToken={(accessToken) => exchange('/auth/widget', { accessToken })}
      />
    );
  return (
    <form
      className="widget-signin"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setMessage('');
        void (async () => {
          if (challenge) await exchange('/auth/verify', { challengeId: challenge, code });
          else {
            const device = await deviceCredentials();
            const result = await api<{ challengeId: string }>('/auth/challenges', { phone: fixedPhone ?? normalizePhone(phone), ...device });
            setChallenge(result.challengeId);
          }
        })()
          .catch((error: unknown) => setMessage(deleteErrorMessage(error)))
          .finally(() => setBusy(false));
      }}
    >
      {!fixedPhone && (
        <label>
          Mobile number
          <span className="signin-phone">
            <b aria-hidden="true">🇮🇳 +91</b>
            <input type="tel" autoComplete="tel" inputMode="tel" required value={phone} disabled={!!challenge || busy} placeholder="98765 43210" onChange={(event) => setPhone(event.target.value)} />
          </span>
        </label>
      )}
      {challenge && (
        <label>
          Code sent to {fixedPhone ?? phone}
          <input required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} />
        </label>
      )}
      {message && (
        <p className="error" role="alert">
          {message}
        </p>
      )}
      <button className="primary signin-card-submit" disabled={!online || busy || (!!challenge && code.length !== 6)}>
        {busy ? 'Please wait…' : challenge ? verifyLabel : sendLabel}
      </button>
    </form>
  );
}

/** The two lists shown before anything happens (also used by the tests). */
export function DeleteExplanation() {
  return (
    <>
      <h2>What is deleted</h2>
      <ul className="handover-points">
        {GOES.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <h2>What stays</h2>
      <ul className="handover-points">
        {STAYS.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <p className="field-note">You can sign up again later with the same number, but you start fresh: your old stats do not come back.</p>
    </>
  );
}

type Step = 'explain' | 'confirm' | 'working' | 'done';

/** raidzon.com/delete-account: the web way to delete an account (Google Play asks for this link). */
export function DeleteAccountPage() {
  const [online, setOnline] = useState(navigator.onLine);
  /** undefined while loading. */
  const [account, setAccount] = useState<AccountSession | null | undefined>(undefined);
  const [widget, setWidget] = useState<boolean | null>(null);
  const [phone, setPhone] = useState('');
  const [step, setStep] = useState<Step>('explain');
  const [proof, setProof] = useState<AccountSession | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const network = () => setOnline(navigator.onLine);
    window.addEventListener('online', network);
    window.addEventListener('offline', network);
    void restoreSession()
      .catch(() => null)
      .then(setAccount);
    return () => {
      window.removeEventListener('online', network);
      window.removeEventListener('offline', network);
    };
  }, []);
  useEffect(() => {
    if (!online || widget !== null) return;
    void api<{ widgetAvailable?: boolean }>('/auth/capabilities')
      .then((result) => setWidget(result.widgetAvailable === true))
      .catch(() => undefined);
  }, [online, widget]);
  // The code goes to the account's own number, so load it from the server.
  useEffect(() => {
    if (!account || !online || phone) return;
    let active = true;
    api<{ phone: string }>('/account/dashboard', undefined, account.token)
      .then((dashboard) => active && setPhone(dashboard.phone))
      .catch(async (error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) {
          await clearSession(account);
          setAccount(null);
        } else setMessage(deleteErrorMessage(error));
      });
    return () => {
      active = false;
    };
  }, [account, online, phone]);

  function keep() {
    if (proof) void signOutProof(proof);
    setProof(null);
    setStep('explain');
    setMessage('');
  }
  async function finish() {
    if (!account || !proof) return;
    setStep('working');
    setMessage('');
    try {
      await deleteAccount(account, proof.token);
      setStep('done');
    } catch (error) {
      setMessage(deleteErrorMessage(error));
      if (error instanceof ApiError && (error.status === 403 || error.status === 401)) {
        // The proof is single-use or the sign-in ended: start again with a new code.
        setProof(null);
        setStep('explain');
        if (error.status === 401) {
          await clearSession(account);
          setAccount(null);
        }
      } else setStep('confirm'); // offline, server error, rate limit: the same code can be retried for 5 minutes
    }
  }

  const fallback = (
    <p className="field-note">
      Can’t sign in, or no longer have that number? Email <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Delete my raidzOn account')}`}>{SUPPORT_EMAIL}</a> with the phone number on your account. We’ll check it’s you before deleting anything.
    </p>
  );
  return (
    <InfoLayout eyebrow="YOUR ACCOUNT" title="Delete your raidzOn account" intro="This removes your personal data from raidzOn. Match scores stay, so other teams’ results and tournament tables stay correct.">
      <section className="info-section handover-sheet delete-account" aria-live="polite">
        {step === 'done' ? (
          <>
            <h2>Your account has been deleted</h2>
            <p>You’re signed out, and raidzOn’s data has been cleared from this device. You can sign up again with the same number at any time; you’ll start fresh.</p>
            <a className="secondary" href="/">
              Back to raidzOn
            </a>
          </>
        ) : account === undefined ? (
          <p role="status">Loading…</p>
        ) : step === 'working' ? (
          <p role="status">Deleting your account…</p>
        ) : step === 'confirm' ? (
          <>
            <p className="handover-warning">
              This <strong>cannot be undone</strong>. Your account and everything listed under “What is deleted” goes now.
            </p>
            <button type="button" className="danger" disabled={!online} onClick={() => void finish()}>
              Delete my account forever
            </button>
            <button type="button" className="secondary" onClick={keep}>
              Keep my account
            </button>
          </>
        ) : (
          <>
            <DeleteExplanation />
            {!online ? (
              <p className="field-note">You are offline. Connect to the internet to delete your account.</p>
            ) : widget === null ? (
              <p role="status">Checking sign-in…</p>
            ) : !account ? (
              <>
                <h2>Sign in to delete your account</h2>
                <PhoneCode
                  online={online}
                  widget={widget}
                  sendLabel="Send code"
                  verifyLabel="Sign in"
                  onSession={async (session) => {
                    await saveSession(session);
                    setAccount(session);
                  }}
                />
              </>
            ) : !phone ? (
              <p role="status">Loading your account…</p>
            ) : (
              <>
                <p>To make sure it is you, we will send a code to {phone}.</p>
                <PhoneCode
                  online={online}
                  widget={widget}
                  fixedPhone={phone}
                  sendLabel="Send code to confirm"
                  verifyLabel="Check code"
                  onSession={async (fresh) => {
                    try {
                      checkProof(fresh, account);
                    } catch (error) {
                      await signOutProof(fresh);
                      throw error;
                    }
                    setProof(fresh);
                    setStep('confirm');
                    setMessage('');
                  }}
                />
              </>
            )}
          </>
        )}
        {message && (
          <p className="error" role="alert">
            {message}
          </p>
        )}
        {step !== 'done' && fallback}
      </section>
    </InfoLayout>
  );
}
