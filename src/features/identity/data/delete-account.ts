// "Delete my account" (raidzon.com/delete-account; the app has the same in Profile).
// The server removes personal data and keeps scores (POST /account/delete, backend V28); this browser then
// forgets everything raidzOn saved in it.
import { db as appDb, type RaidzOnDatabase } from '../../matches/data/match-db';
import { api, ApiError, type AccountSession } from './api';

/** What the server did with the things other people rely on. */
export interface DeleteResult {
  deleted: boolean;
  teamsTransferred: number;
  teamsArchived: number;
  tournamentsHidden: number;
}

/** Same wording as the app (raidzonapp/src/ui/delete-account.tsx). */
export const GOES = [
  'Your phone number, and your sign-in on every phone',
  'Your notifications and phone alerts',
  'Team invites you have not answered, and join requests still waiting',
  'Your name on your player profile (it becomes "Deleted player") and your public player page',
  'Your places in teams, and your manager or coach roles',
  'Everything raidzOn saved on this device, including matches not yet uploaded',
];
export const STAYS = [
  'Match scores and raid history, so other teams’ results and tables stay correct',
  'Teams you own go to their longest-standing manager or coach. With nobody to take over, they are archived',
  'Tournaments you organise are hidden from public lists. Their results still count',
];

/** Empties every local table (matches, taps, players, squads, session, device ID) and the browser's settings. */
export async function wipeThisDevice(database: RaidzOnDatabase = appDb) {
  await database.transaction('rw', database.tables, () => Promise.all(database.tables.map((table) => table.clear())));
  try {
    localStorage.clear();
    sessionStorage.clear();
  } catch {
    /* storage blocked: nothing saved there */
  }
}

/** Deletes on the server first; only when it says "done" is this device wiped. A failure touches nothing here. */
export async function deleteAccount(session: AccountSession, proofToken: string, database: RaidzOnDatabase = appDb) {
  const result = await api<DeleteResult>('/account/delete', { verificationToken: proofToken }, session.token);
  await wipeThisDevice(database);
  return result;
}

/** The fresh-code proof must be the same account on this same device (like "Continue scoring here"). */
export function checkProof(proof: Pick<AccountSession, 'accountId' | 'deviceId'>, account: Pick<AccountSession, 'accountId' | 'deviceId'>) {
  if (proof.accountId !== account.accountId || proof.deviceId !== account.deviceId)
    throw new Error('Verify the same phone number you are signed in with.');
}

/** Plain words for whatever went wrong while deleting. Nothing is deleted in any of these cases. */
export function deleteErrorMessage(error: unknown, online = typeof navigator === 'undefined' || navigator.onLine): string {
  if (error instanceof ApiError) {
    if (error.status === 429) return 'Too many attempts. Wait an hour and try again.';
    if (error.status === 403) return 'That code has expired or was already used. Send a new code and try again.';
    if (error.status === 401) return 'Your sign-in has ended. Sign in again, then try once more.';
    if (error.status === 404 && error.code === 'ACCOUNT_NOT_FOUND') return 'This account was already deleted.';
    if (error.status === 404) return 'Account deletion is not available yet. Please email us instead.';
    if (error.status >= 500) return 'The raidzOn server had a problem. Nothing was deleted. Try again in a few minutes.';
    return error.message;
  }
  if (!online || error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError'))
    return 'You are offline or raidzOn could not be reached. Nothing was deleted. Check your connection and try again.';
  return error instanceof Error ? error.message : 'Something went wrong. Nothing was deleted. Please try again.';
}
