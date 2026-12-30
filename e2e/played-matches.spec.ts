import { test, expect, type Page } from '@playwright/test';

const SHOTS = '../Claude outputs/played-matches';
const row = (id: string, extra: object = {}) => ({
  id, teamA: 'Valley Raiders', teamB: 'Hill Tigers', scoreA: 31, scoreB: 28, status: 'COMPLETED',
  playedAt: Date.UTC(2026, 11, 20, 9), tournamentName: null, raidPoints: 7, tacklePoints: 2, counts: false, reason: 'FRIENDLY', viewable: false, ...extra,
});
const PAGE_ONE = {
  matches: [
    row('m1', { tournamentName: 'Kashmir Kabaddi Cup 2026', raidPoints: 12, tacklePoints: 5, counts: true, reason: null, viewable: true }),
    row('m2'),
    row('m3', { tournamentName: 'Sopore Winter League', reason: 'TOURNAMENT_TOO_SMALL', viewable: true }),
    row('m4', { teamA: 'Baramulla District Kabaddi Association Seniors', teamB: 'Bandipora Youth Sports Club Kabaddi Team', reason: 'SELF_SCORED' }),
    row('m5', { status: 'LIVE', reason: 'NOT_FINISHED' }),
    row('m6', { reason: 'REMOVED' }),
  ],
  nextBefore: 'm6',
};
type Answer = { status?: number; json: unknown };

/** Opens Profile, signed in, with played-matches answered by `played`. */
async function openProfile(page: Page, played: (before: string | null) => Answer | Promise<Answer>) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith('/account/played-matches')) return route.fulfill(await played(url.searchParams.get('before')));
    let json: unknown = [];
    if (path.endsWith('/capabilities')) json = { smsAvailable: true };
    if (path.endsWith('/challenges')) json = { challengeId: 'test', expiresAt: Date.now() + 300000, resendAfterSeconds: 60 };
    if (path.endsWith('/verify'))
      json = { token: 'a'.repeat(43), accountId: 'acc', deviceId: route.request().postDataJSON().deviceId, expiresAt: Date.now() + 3600000 };
    if (path.endsWith('/account/notifications')) json = { unread: 0, items: [] };
    if (path.endsWith('/account/dashboard'))
      json = {
        accountId: 'acc', phone: '+919876543210', tournamentCount: 0, teamCount: 0, ownedMatchCount: 0, recentMatches: [],
        playerProfile: { id: 'p', name: 'Aamir Bhat', matchCount: 1, raidPoints: 12, tacklePoints: 5, superRaids: 0, superTackles: 0, superTens: 1, highFives: 1 },
      };
    await route.fulfill({ json });
  });
  await page.goto('/');
  await page.getByLabel('Mobile number').fill('9876543210');
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await page.getByLabel('Verification code', { exact: true }).fill('123456');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Profile' }).click();
  await expect(page.getByLabel('Player performance')).toContainText('Raid points');
  return page.getByRole('region', { name: 'Matches I played in' });
}

test('lists my matches with labels, links only public ones and loads older ones', async ({ page }) => {
  const section = await openProfile(page, (before) => ({ json: before === 'm6' ? { matches: [row('m7')], nextBefore: null } : PAGE_ONE }));
  await expect(section.getByRole('listitem')).toHaveCount(6);
  const first = section.getByRole('listitem').first();
  await expect(first).toContainText('Kashmir Kabaddi Cup 2026');
  await expect(first).toContainText('You: 12 raid, 5 tackle');
  await expect(first.locator('.ui-chip')).toHaveText('Counts');
  await expect(section.getByRole('listitem').nth(1).locator('.ui-chip')).toHaveText('Friendly, not counted');
  await expect(section.getByRole('link')).toHaveCount(2);
  await expect(section.getByRole('link').first()).toHaveAttribute('href', '/watch/m1');
  await expect(page.locator('.profile-stats-rule')).toContainText('at least 4 teams and 3 completed matches');
  // Nothing spills sideways at phone width, and links are reachable by keyboard with a comfortable tap size.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await section.getByRole('link').first().focus();
  await page.keyboard.press('Tab');
  await expect(section.getByRole('link').nth(1)).toBeFocused();
  expect((await section.getByRole('link').first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Tab');
  await expect(section.getByRole('button', { name: 'Show older matches' })).toBeFocused();
  await page.setViewportSize({ width: 390, height: 1800 }); // tall, so the tab bar doesn't cover the list
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await page.locator('.profile-performance').screenshot({ path: `${SHOTS}/stats-note-${theme}.png` });
    await section.screenshot({ path: `${SHOTS}/played-matches-${theme}.png` });
  }
  await section.getByRole('button', { name: 'Show older matches' }).press('Enter');
  await expect(section.getByRole('listitem')).toHaveCount(7);
  await expect(section.getByRole('button')).toHaveCount(0);
});

test('shows loading, then an empty list', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const section = await openProfile(page, async () => { await held; return { json: { matches: [], nextBefore: null } }; });
  await expect(section).toContainText('Loading your matches…');
  release();
  await expect(section).toContainText('No matches yet.');
});

test('a failure leaves the rest of Profile alone and can be retried', async ({ page }) => {
  let fail = true;
  const section = await openProfile(page, () => (fail ? { status: 500, json: { code: 'SERVER_ERROR', message: 'x' } } : { json: PAGE_ONE }));
  await expect(section.getByRole('alert')).toContainText('Unable to load your matches.');
  fail = false;
  await section.getByRole('button', { name: 'Try again' }).click();
  await expect(section.getByRole('listitem')).toHaveCount(6);
});

test('a failed older page keeps the list and retries that page', async ({ page }) => {
  let fail = true;
  const section = await openProfile(page, (before) =>
    !before ? { json: PAGE_ONE } : fail ? { status: 500, json: {} } : { json: { matches: [row('m7')], nextBefore: null } });
  await section.getByRole('button', { name: 'Show older matches' }).click();
  await expect(section.getByRole('alert')).toBeVisible();
  await expect(section.getByRole('listitem')).toHaveCount(6);
  fail = false;
  await section.getByRole('button', { name: 'Try again' }).click();
  await expect(section.getByRole('listitem')).toHaveCount(7);
});

test('offline keeps the loaded matches', async ({ page, context }) => {
  const section = await openProfile(page, () => ({ json: PAGE_ONE }));
  await expect(section.getByRole('listitem')).toHaveCount(6);
  await context.setOffline(true);
  await expect(section).toContainText('Offline. Showing the last loaded matches.');
  await expect(section.getByRole('listitem')).toHaveCount(6);
  await expect(section.getByRole('button', { name: 'Show older matches' })).toBeDisabled();
});

test('an old server without the list just hides the section', async ({ page }) => {
  const section = await openProfile(page, () => ({ status: 404, json: { code: 'NOT_FOUND', message: 'Route not found.' } }));
  await expect(page.getByLabel('Match milestones')).toBeVisible();
  await expect(section).toHaveCount(0);
});
