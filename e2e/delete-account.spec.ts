import { test, expect, type Page } from '@playwright/test';

// raidzon.com/delete-account end to end: sign in, confirm with a fresh code, final confirm, delete, done.
// Every API call is mocked (nothing leaves the test). Screenshots go to DELETE_SHOTS when set.
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const PHONE = '+919876543210';
const phoneSize = { width: 390, height: 844 };

async function shot(page: Page, name: string) {
  if (process.env.DELETE_SHOTS) await page.screenshot({ path: `${process.env.DELETE_SHOTS}/${name}.png`, fullPage: true });
}
/** A fake backend; deleteStatus picks how POST /account/delete answers. */
async function mockApi(page: Page, deleteStatus = 200) {
  const calls: { path: string; body: Record<string, unknown>; auth?: string }[] = [];
  let verifies = 0;
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const body = request.postDataJSON() ?? {};
    calls.push({ path, body, auth: request.headers().authorization });
    const json = (status: number, data: unknown) => route.fulfill({ status, json: data });
    if (path === '/auth/capabilities') return json(200, { smsAvailable: true, widgetAvailable: false });
    if (path === '/auth/challenges') return json(200, { challengeId: `challenge-${calls.length}`, expiresAt: Date.now() + 300_000, resendAfterSeconds: 60 });
    if (path === '/auth/verify') {
      verifies++;
      // First code signs in; the second is the fresh proof for deleting.
      return json(200, { token: (verifies === 1 ? 's' : 'p').repeat(43), accountId: ACCOUNT, deviceId: body.deviceId, expiresAt: Date.now() + 3_600_000 });
    }
    if (path === '/account/dashboard') return json(200, { accountId: ACCOUNT, phone: PHONE, playerProfile: null, recentMatches: [] });
    if (path === '/auth/logout') return json(200, { signedOut: true });
    if (path === '/account/delete')
      return deleteStatus === 200
        ? json(200, { deleted: true, teamsTransferred: 1, teamsArchived: 0, tournamentsHidden: 0 })
        : json(deleteStatus, { code: 'VERIFICATION_REQUIRED', message: 'Verify your phone number again.' });
    return json(404, { code: 'NOT_FOUND', message: 'Not mocked.' });
  });
  return calls;
}
async function signInAndConfirm(page: Page) {
  await page.goto('/delete-account');
  await expect(page.getByRole('heading', { name: 'Delete your raidzOn account' })).toBeVisible();
  await expect(page.getByText('Match scores and raid history')).toBeVisible();
  await page.getByLabel('Mobile number').fill('98765 43210');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel(/Code sent to/).fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(`we will send a code to ${PHONE}`)).toBeVisible();
  await page.getByRole('button', { name: 'Send code to confirm' }).click();
  await page.getByLabel(/Code sent to/).fill('654321');
  await page.getByRole('button', { name: 'Check code' }).click();
  await expect(page.getByText('cannot be undone')).toBeVisible();
}
const localRows = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open('raidzon');
        open.onsuccess = () => {
          const count = open.result.transaction('metadata').objectStore('metadata').count();
          count.onsuccess = () => resolve(count.result);
        };
      }),
  );

for (const colorScheme of ['light', 'dark'] as const)
  test(`deletes the account and clears this device (${colorScheme})`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: phoneSize, colorScheme });
    const page = await context.newPage();
    const calls = await mockApi(page);
    await signInAndConfirm(page);
    await shot(page, `${colorScheme}-confirm`);
    expect(await localRows(page)).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Delete my account forever' }).click();
    await expect(page.getByRole('heading', { name: 'Your account has been deleted' })).toBeVisible();
    await shot(page, `${colorScheme}-done`);
    const deletion = calls.find((call) => call.path === '/account/delete')!;
    expect(deletion.body).toEqual({ verificationToken: 'p'.repeat(43) });
    expect(deletion.auth).toBe(`Bearer ${'s'.repeat(43)}`);
    expect(await localRows(page)).toBe(0);
    await context.close();
  });

test('an expired code deletes nothing and asks for a new one', async ({ browser }) => {
  const context = await browser.newContext({ viewport: phoneSize });
  const page = await context.newPage();
  await mockApi(page, 403);
  await signInAndConfirm(page);
  await page.getByRole('button', { name: 'Delete my account forever' }).click();
  await expect(page.getByRole('alert')).toContainText('expired or was already used');
  await expect(page.getByRole('button', { name: 'Send code to confirm' })).toBeVisible();
  expect(await localRows(page)).toBeGreaterThan(0);
  await shot(page, 'expired');
  await context.close();
});

test('keeping the account signs the one-time proof out', async ({ browser }) => {
  const context = await browser.newContext({ viewport: phoneSize });
  const page = await context.newPage();
  const calls = await mockApi(page);
  await signInAndConfirm(page);
  await page.getByRole('button', { name: 'Keep my account' }).click();
  await expect(page.getByRole('button', { name: 'Send code to confirm' })).toBeVisible();
  await expect.poll(() => calls.some((call) => call.path === '/auth/logout' && call.auth === `Bearer ${'p'.repeat(43)}`)).toBe(true);
  expect(calls.some((call) => call.path === '/account/delete')).toBe(false);
  await context.close();
});
