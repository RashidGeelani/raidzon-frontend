import { useEffect, useId, useRef, useState } from 'react';
import { Sheet } from '../../ui/Sheet';
import { ApiError, type AccountSession } from '../identity/data/api';
import { restoreSession } from '../identity/data/session-store';
import { APP_RELEASE, SUPPORT_EMAIL } from '../legal/app-info';
import {
  MAX_MESSAGE, PROBLEM_CATEGORIES, describeBrowser, ownMatches, problemReportsAvailable, sendProblem,
  type ProblemCategory, type ReportMatchChoice,
} from './problem-report';

/**
 * "Report a problem" button and form. With `match` it is an appeal about that removed match. Hidden until the
 * server says it takes reports. What was typed is kept when sending fails and when the sheet is closed.
 */
export function ReportProblem({ match, page = window.location.pathname, className = 'secondary' }: {
  match?: ReportMatchChoice;
  /** Shown to the person and sent: the screen they were on. */
  page?: string;
  className?: string;
}) {
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState<AccountSession | null | undefined>(undefined);
  const [category, setCategory] = useState<ProblemCategory | ''>(match ? 'MATCH_REMOVED' : '');
  const [message, setMessage] = useState('');
  const [matches, setMatches] = useState<ReportMatchChoice[]>([]);
  const [matchId, setMatchId] = useState(match?.id ?? '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const reportId = useRef('');
  const attachedId = useId();
  useEffect(() => {
    let active = true;
    const check = () => void problemReportsAvailable().then((value) => { if (active) setAvailable(value); });
    check();
    window.addEventListener('online', check);
    return () => { active = false; window.removeEventListener('online', check); };
  }, []);
  if (!available) return null;
  const title = match ? 'Ask for a review' : 'Report a problem';
  const platform = describeBrowser(navigator.userAgent);
  const attached = matchId ? (match ?? matches.find((item) => item.id === matchId)) : undefined;

  function start() {
    if (done) { setDone(false); setMessage(''); setMatchId(match?.id ?? ''); setCategory(match ? 'MATCH_REMOVED' : ''); }
    setOpen(true);
    setError('');
    void restoreSession().catch(() => null).then((value) => {
      setSession(value);
      if (value && !match) void ownMatches(value).then((found) => { if (found.length) setMatches(found); });
    });
  }
  async function send() {
    if (!session || !category || !message.trim()) return;
    if (!navigator.onLine) { setError('You’re offline. Your text is kept here; send it when you’re connected.'); return; }
    setSending(true);
    setError('');
    reportId.current ||= crypto.randomUUID();
    try {
      await sendProblem(session, { id: reportId.current, category, message: message.trim(), matchId: matchId || null, appVersion: APP_RELEASE, page, platform });
      reportId.current = '';
      setDone(true);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) setError(`Your sign-in has expired. Sign in again, or email ${SUPPORT_EMAIL}.`);
      else if (cause instanceof ApiError && cause.status < 500) setError(cause.message);
      else setError('Could not send your report. Your text is kept here, so please try again.');
    } finally {
      setSending(false);
    }
  }
  return (
    <>
      <button type="button" className={className} onClick={start}>{title}</button>
      {open && (
        <Sheet title={title} eyebrow="SUPPORT" onClose={() => setOpen(false)}>
          {done ? (
            <>
              <p role="status">Thanks. Your report was sent to the RaidzOn team.</p>
              <p className="field-note">If we reply, you’ll see it in your notifications.</p>
              <div className="report-actions"><button type="button" className="primary" onClick={() => setOpen(false)}>Done</button></div>
            </>
          ) : session === undefined ? (
            <p role="status">Checking your account…</p>
          ) : session === null ? (
            <>
              <p>Email us and tell us what happened. If you can sign in, you can also send a report from here.</p>
              <div className="report-actions">
                <a className="secondary" href="/?tab=profile">Sign in</a>
                <a className="primary" href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('raidzOn support')}`}>Email {SUPPORT_EMAIL}</a>
              </div>
            </>
          ) : (
            <form className="problem-form" onSubmit={(event) => { event.preventDefault(); void send(); }}>
              {!match && (
                <label>
                  What is it about?
                  <select required value={category} onChange={(event) => setCategory(event.target.value as ProblemCategory)}>
                    <option value="" disabled>Choose one</option>
                    {PROBLEM_CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                </label>
              )}
              <label>
                {match ? 'Why should we look at it again?' : 'What happened?'}
                <textarea required rows={5} maxLength={MAX_MESSAGE} value={message} aria-describedby={attachedId} onChange={(event) => setMessage(event.target.value)} />
                <small>{message.length} of {MAX_MESSAGE}</small>
              </label>
              {!match && matches.length > 0 && (
                <label>
                  Which match? (optional)
                  <select value={matchId} onChange={(event) => setMatchId(event.target.value)}>
                    <option value="">No match</option>
                    {matches.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                  </select>
                </label>
              )}
              <div className="problem-attached" id={attachedId}>
                <strong>Sent with your report</strong>
                <ul>
                  <li>Your account, so we can reply</li>
                  {attached && <li>Match: {attached.title}</li>}
                  <li>App: {APP_RELEASE}</li>
                  <li>Page: {page}</li>
                  <li>Browser: {platform}</li>
                </ul>
              </div>
              {error && <p role="alert" className="error">{error}</p>}
              <div className="report-actions">
                <button type="button" className="secondary" onClick={() => setOpen(false)}>Cancel</button>
                <button className="primary" disabled={sending || !category || !message.trim()}>{sending ? 'Sending…' : error ? 'Try again' : 'Send report'}</button>
              </div>
            </form>
          )}
        </Sheet>
      )}
    </>
  );
}
