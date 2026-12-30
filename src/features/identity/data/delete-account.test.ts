import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { db } from '../../matches/data/match-db';
import { ApiError } from './api';
import { restoreSession, saveSession } from './session-store';
import { checkProof, deleteAccount, deleteErrorMessage } from './delete-account';

const session = { token: 'a'.repeat(43), accountId: 'account', deviceId: 'device', expiresAt: Date.now() + 60_000 };
const proof = 'p'.repeat(43);
const store = new Map<string, string>();
beforeEach(async () => {
  await saveSession(session);
  await db.metadata.put({ key: 'device-secret', value: 'secret' });
  await db.players.put({ id: 'p1', phone: '+919876543210', name: 'Asha', owner: 'account' });
  await db.teams.put({ id: 't1', accountId: 'account', savedAt: 1, detail: {} as never });
  store.clear();
  store.set('raidzon.display', '{"theme":"light"}');
  vi.stubGlobal('localStorage', { clear: () => store.clear() });
  vi.stubGlobal('sessionStorage', { clear: () => undefined });
});
afterEach(async () => {
  await Promise.all(db.tables.map((table) => table.clear()));
  vi.unstubAllGlobals();
});
const rows = async () => (await Promise.all(db.tables.map((table) => table.count()))).reduce((a, b) => a + b, 0);
const reply = (status: number, body: unknown) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));

it('sends the fresh-code proof, then clears every local table and the browser settings', async () => {
  const fetch = reply(200, { deleted: true, teamsTransferred: 1, teamsArchived: 0, tournamentsHidden: 0 });
  vi.stubGlobal('fetch', fetch);
  const result = await deleteAccount(session, proof);
  expect(result.teamsTransferred).toBe(1);
  const [url, init] = fetch.mock.calls[0];
  expect(String(url)).toMatch(/\/api\/v1\/account\/delete$/);
  expect(init.method).toBe('POST');
  expect(JSON.parse(init.body)).toEqual({ verificationToken: proof });
  expect(init.headers.Authorization).toBe(`Bearer ${session.token}`);
  expect(await rows()).toBe(0);
  expect(store.size).toBe(0);
  expect(await restoreSession()).toBeNull();
});

it('a refusal or a dropped connection leaves this device exactly as it was', async () => {
  const before = await rows();
  vi.stubGlobal('fetch', reply(403, { code: 'VERIFICATION_REQUIRED', message: 'Verify your phone number again.' }));
  await expect(deleteAccount(session, proof)).rejects.toBeInstanceOf(ApiError);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
  await expect(deleteAccount(session, proof)).rejects.toThrow('Failed to fetch');
  expect(await rows()).toBe(before);
  expect(store.size).toBe(1);
  expect(await restoreSession()).toEqual(session);
});

it('explains each failure in plain words', () => {
  expect(deleteErrorMessage(new ApiError(429, 'x', 'RATE_LIMITED'))).toMatch(/Wait an hour/);
  expect(deleteErrorMessage(new ApiError(403, 'x', 'VERIFICATION_REQUIRED'))).toMatch(/expired or was already used/);
  expect(deleteErrorMessage(new ApiError(401, 'x'))).toMatch(/Sign in again/);
  expect(deleteErrorMessage(new ApiError(404, 'x', 'ACCOUNT_NOT_FOUND'))).toMatch(/already deleted/);
  expect(deleteErrorMessage(new ApiError(404, 'x'))).toMatch(/not available yet/); // backend without V28
  expect(deleteErrorMessage(new ApiError(503, 'x'))).toMatch(/server had a problem/);
  expect(deleteErrorMessage(new TypeError('Failed to fetch'))).toMatch(/offline/);
  expect(deleteErrorMessage(new Error('anything'), false)).toMatch(/offline/);
  expect(deleteErrorMessage(new ApiError(422, 'Enter the code from the SMS.'))).toBe('Enter the code from the SMS.');
});

it('the proof must be the same account on the same device', () => {
  expect(() => checkProof(session, session)).not.toThrow();
  expect(() => checkProof({ ...session, accountId: 'other' }, session)).toThrow('same phone number');
  expect(() => checkProof({ ...session, deviceId: 'other' }, session)).toThrow('same phone number');
});
