import { useState } from 'react';
import { api, type AccountSession } from '../data/auth-client';
import { categoryLabel } from '../../support/problem-report';

interface AdminProblem {
  id: string;
  category: string;
  message: string;
  status: 'OPEN' | 'CLOSED';
  reply: string | null;
  createdAt: number;
  closedAt: number | null;
  reporterName: string | null;
  reporterPhone: string | null;
  appVersion: string | null;
  page: string | null;
  platform: string | null;
  match: { id: string; teamA: string; teamB: string; scoreA: number; scoreB: number; removed: boolean; removedReason: string | null; watchable: boolean } | null;
}

/** Admin list on the Profile tab: what people sent with "Report a problem", newest first. */
export function AdminProblems({ account, online }: { account: AccountSession; online: boolean }) {
  const [status, setStatus] = useState<'OPEN' | 'CLOSED'>('OPEN');
  const [items, setItems] = useState<AdminProblem[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  async function load(next = status) {
    setStatus(next);
    setItems(null);
    setLoading(true);
    setError('');
    try {
      const found = await api<AdminProblem[]>(`/admin/problem-reports?status=${next}`, undefined, account.token);
      setItems(Array.isArray(found) ? found : []);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  }
  return (
    <details className="profile-matches admin-reports" onToggle={(event) => { if (event.currentTarget.open && !items && online) void load(); }}>
      <summary>Admin · Problem reports</summary>
      <div className="list-filter-tabs" role="group" aria-label="Which problem reports">
        {(['OPEN', 'CLOSED'] as const).map((value) => (
          <button key={value} type="button" className={status === value ? 'active' : ''} aria-pressed={status === value} disabled={!online || loading} onClick={() => void load(value)}>
            {value === 'OPEN' ? 'Open' : 'Closed'}
          </button>
        ))}
      </div>
      {!online && <p>Offline. Reconnect to see problem reports.</p>}
      {error && <p role="alert" className="error">{error} <button type="button" className="quiet" disabled={!online} onClick={() => void load()}>Try again</button></p>}
      {loading && <p role="status">Loading problem reports…</p>}
      {items && !items.length && <p>{status === 'OPEN' ? 'No open problem reports.' : 'No closed problem reports.'}</p>}
      {items && items.length > 0 && (
        <ul className="admin-report-list">
          {items.map((item) => (
            <ProblemCard key={item.id} item={item} account={account} online={online} onChange={(next) => setItems((shown) => (shown ?? []).map((row) => (row.id === next.id ? next : row)))} />
          ))}
        </ul>
      )}
    </details>
  );
}

function ProblemCard({ item, account, online, onChange }: { item: AdminProblem; account: AccountSession; online: boolean; onChange: (next: AdminProblem) => void }) {
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function close() {
    setBusy(true);
    setError('');
    try {
      onChange(await api<AdminProblem>(`/admin/problem-reports/${item.id}/close`, { reply: reply.trim() || null }, account.token));
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const match = item.match;
  return (
    <li className="admin-report">
      <div className="admin-report-head"><strong>{categoryLabel(item.category)}</strong><small>{new Date(item.createdAt).toLocaleString()}</small></div>
      <small>{[item.reporterName, item.reporterPhone].filter(Boolean).join(' · ')}</small>
      <blockquote className="problem-message">{item.message}</blockquote>
      {match && (
        <p>
          Match: {match.watchable ? <a href={`/watch/${match.id}`} target="_blank" rel="noreferrer">{match.teamA} {match.scoreA}–{match.scoreB} {match.teamB}</a> : `${match.teamA} ${match.scoreA}–${match.scoreB} ${match.teamB}`}
          {match.removed && <> (removed{match.removedReason ? `: ${match.removedReason}` : ''})</>}
          <small>Match ID for Match reports: {match.id}</small>
        </p>
      )}
      <small>{[item.appVersion, item.page, item.platform].filter(Boolean).join(' · ')}</small>
      {item.status === 'CLOSED' ? (
        <p>{item.reply ? `Closed with a reply: “${item.reply}”` : 'Closed without a reply.'}</p>
      ) : (
        <form className="problem-form" onSubmit={(event) => { event.preventDefault(); void close(); }}>
          <label>
            Reply (optional, they get it as a notification)
            <textarea rows={2} maxLength={300} value={reply} onChange={(event) => setReply(event.target.value)} />
          </label>
          {error && <p role="alert" className="error">{error}</p>}
          <div className="report-actions"><button className="secondary" disabled={busy || !online}>{busy ? 'Closing…' : reply.trim() ? 'Reply and close' : 'Close report'}</button></div>
        </form>
      )}
    </li>
  );
}
