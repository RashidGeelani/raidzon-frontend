import { test, expect, type Page } from '@playwright/test';

const SHOTS = '../Claude outputs/report-and-district';
type Answer = { status?: number; json: unknown };
type Mock = (path: string, url: URL, body: Record<string, unknown> | null) => Answer | undefined;

const JK = 'Jammu and Kashmir';
const PLACES = {
  states: [JK, 'Maharashtra', 'Punjab'], districts: { [JK]: ['Baramulla', 'Jammu', 'Srinagar'] },
  places: [{ state: JK, district: 'Baramulla', tournaments: 1 }, { state: JK, district: 'Srinagar', tournaments: 1 }],
};
const cup = (id: string, name: string, district: string | null, venue = 'Polo Ground') =>
  ({ id, name, venue, startsOn: '2026-12-10', halfMinutes: 20, raidSeconds: 30, state: district && JK, district });
const CUPS = [cup('c1', 'Dal Lake Cup', 'Srinagar'), cup('c2', 'Apple Town Trophy', 'Baramulla'), cup('c3', 'Old Cup', null)];

async function mock(page: Page, extra: Mock = () => undefined, options: { reports?: boolean; admin?: boolean } = {}) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const custom = extra(path, url, route.request().method() === 'POST' ? route.request().postDataJSON() : null);
    if (custom) return route.fulfill(custom);
    let json: unknown = [];
    if (path === '/auth/capabilities') json = { smsAvailable: true, ...(options.reports === false ? {} : { problemReports: true }) };
    if (path === '/auth/challenges') json = { challengeId: 'test', expiresAt: Date.now() + 300000, resendAfterSeconds: 60 };
    if (path === '/auth/verify') json = { token: 'a'.repeat(43), accountId: 'acc', deviceId: route.request().postDataJSON().deviceId, expiresAt: Date.now() + 3600000 };
    if (path === '/account/notifications') json = { unread: 0, items: [] };
    if (path === '/account/played-matches') json = { matches: [], nextBefore: null };
    if (path === '/public/explore') json = { live: [], players: [] };
    if (path === '/account/dashboard')
      json = {
        accountId: 'acc', phone: '+919876543210', tournamentCount: 0, teamCount: 0, ownedMatchCount: 1, admin: options.admin,
        recentMatches: [{ id: 'gone', teamA: 'Valley Raiders', teamB: 'Hill Tigers', scoreA: 31, scoreB: 28, status: 'COMPLETED', updatedAt: 1, removed: true }],
        playerProfile: { id: 'p', name: 'Aamir Bhat', matchCount: 1, raidPoints: 12, tacklePoints: 5, superRaids: 0, superTackles: 0, superTens: 1, highFives: 1 },
      };
    await route.fulfill({ json });
  });
}
async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Mobile number').fill('9876543210');
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await page.getByLabel('Verification code', { exact: true }).fill('123456');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Profile' }).click();
  await expect(page.getByLabel('Player performance')).toContainText('Raid points');
}
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
async function shots(page: Page, name: string) {
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await page.screenshot({ path: `${SHOTS}/${name}-${theme}.png`, animations: 'disabled' });
  }
}

test('sends a report, keeps the text when sending fails, and shows what is attached', async ({ page, context }) => {
  const sent: Record<string, unknown>[] = [];
  let status = 500;
  await mock(page, (path, _url, body) => {
    if (path !== '/account/problem-reports') return undefined;
    sent.push(body!);
    return { status, json: status === 200 ? { received: true } : { code: 'SERVER_ERROR', message: 'x' } };
  });
  await signIn(page);
  const button = page.getByRole('button', { name: 'Report a problem' });
  await button.scrollIntoViewIfNeeded();
  await shots(page, 'profile-button');
  await button.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Report a problem' });
  await expect(sheet.getByRole('button', { name: 'Send report' })).toBeDisabled();
  await sheet.getByLabel('What is it about?').selectOption('WRONG_STATS');
  await sheet.getByLabel('What happened?').fill('My tackle points are <b>wrong</b>');
  await sheet.getByLabel('Which match? (optional)').selectOption('gone');
  const attached = sheet.locator('.problem-attached');
  await expect(attached).toContainText('Match: Valley Raiders 31–28 Hill Tigers');
  await expect(attached).toContainText('Page: Profile');
  await expect(attached).toContainText(/Browser: Chrome \d+ on/);
  await fits(page);
  await shots(page, 'report-form');

  await context.setOffline(true);
  await sheet.getByRole('button', { name: 'Send report' }).click();
  await expect(sheet.getByRole('alert')).toContainText('You’re offline');
  expect(sent).toHaveLength(0);
  await context.setOffline(false);
  await sheet.getByRole('button', { name: 'Try again' }).click();
  await expect(sheet.getByRole('alert')).toContainText('Could not send your report');
  // Closing doesn't lose it either.
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await button.click();
  await expect(sheet.getByLabel('What happened?')).toHaveValue('My tackle points are <b>wrong</b>');
  status = 200;
  await sheet.getByRole('button', { name: 'Send report' }).click();
  await expect(sheet.getByRole('status')).toHaveText('Thanks. Your report was sent to the RaidzOn team.');
  await shots(page, 'report-sent');
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]); // same ID: the server files it once
  expect(Object.keys(sent[0]!).sort()).toEqual(['appVersion', 'category', 'id', 'matchId', 'message', 'page', 'platform']);
  expect(sent[0]).toMatchObject({ category: 'WRONG_STATS', matchId: 'gone', page: 'Profile' });
});

test('a removed match opens an appeal about that match, and a limit is explained', async ({ page }) => {
  let sent: Record<string, unknown> | null = null;
  await mock(page, (path, _url, body) => {
    if (path !== '/account/problem-reports') return undefined;
    sent = body;
    return { status: 429, json: { code: 'REPORT_LIMIT', message: "You've sent a lot of reports today. Try again tomorrow." } };
  });
  await signIn(page);
  await page.getByText(/^My synced matches/).click();
  await page.getByRole('button', { name: 'Ask for a review' }).click();
  const sheet = page.getByRole('dialog', { name: 'Ask for a review' });
  await expect(sheet.getByLabel('What is it about?')).toHaveCount(0);
  await expect(sheet.locator('.problem-attached')).toContainText('Match: Valley Raiders 31–28 Hill Tigers');
  await sheet.getByLabel('Why should we look at it again?').fill('We played this at Polo Ground.');
  await shots(page, 'appeal');
  await sheet.getByRole('button', { name: 'Send report' }).click();
  await expect(sheet.getByRole('alert')).toContainText('Try again tomorrow');
  await expect(sheet.getByLabel('Why should we look at it again?')).toHaveValue('We played this at Polo Ground.');
  expect(sent).toMatchObject({ category: 'MATCH_REMOVED', matchId: 'gone' });
});

test('signed-out people get the support email, and an older server hides the button', async ({ page }) => {
  await mock(page);
  await page.goto('/help');
  await page.getByRole('button', { name: 'Report a problem' }).scrollIntoViewIfNeeded();
  await shots(page, 'help-button');
  await page.getByRole('button', { name: 'Report a problem' }).click();
  const sheet = page.getByRole('dialog', { name: 'Report a problem' });
  await expect(sheet.getByRole('link', { name: /^Email / })).toHaveAttribute('href', /^mailto:support@raidzon\.com/);
  await expect(sheet.getByRole('textbox')).toHaveCount(0);
  await fits(page);
  await shots(page, 'signed-out');
  await page.unrouteAll();
  await mock(page, undefined, { reports: false });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Report a scoring problem' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('button', { name: 'Report a problem' })).toHaveCount(0);
});

test('an admin reads reports as plain text and closes one with a reply', async ({ page }) => {
  const report = {
    id: 'r1', category: 'MATCH_REMOVED', message: '<img src=x onerror="window.hacked=1">\nWe played it', status: 'OPEN', reply: null, createdAt: Date.UTC(2026, 11, 27), closedAt: null,
    reporterName: 'Aamir Bhat', reporterPhone: '+919876500000', appVersion: 'Version 0.1.1', page: '/help', platform: 'Chrome 131 on Android',
    match: { id: 'gone', teamA: 'Valley Raiders', teamB: 'Hill Tigers', scoreA: 31, scoreB: 28, removed: true, removedReason: 'Fake match', watchable: false },
  };
  let reply: unknown;
  await mock(page, (path, url, body) => {
    if (path === '/admin/problem-reports') return { json: url.searchParams.get('status') === 'OPEN' ? [report] : [] };
    if (path === '/admin/problem-reports/r1/close') { reply = body!.reply; return { json: { ...report, status: 'CLOSED', reply, closedAt: 1 } }; }
    return undefined;
  }, { admin: true });
  await signIn(page);
  const panel = page.locator('details', { hasText: 'Admin · Problem reports' });
  await panel.locator('summary').click();
  await expect(panel).toContainText('<img src=x onerror="window.hacked=1">');
  expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();
  await expect(panel).toContainText('(removed: Fake match)');
  await panel.getByLabel(/^Reply/).fill('Restored, sorry!');
  await page.setViewportSize({ width: 390, height: 1800 });
  await fits(page);
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await panel.screenshot({ path: `${SHOTS}/admin-${theme}.png`, animations: 'disabled' });
  }
  await panel.getByRole('button', { name: 'Reply and close' }).click();
  await expect(panel).toContainText('Closed with a reply: “Restored, sorry!”');
  expect(reply).toBe('Restored, sorry!');
  await panel.getByRole('button', { name: 'Closed' }).click();
  await expect(panel).toContainText('No closed problem reports.');
});

const explore: Mock = (path, url) => {
  const district = url.searchParams.get('district');
  if (path === '/public/tournament-places') return { json: PLACES };
  if (path === '/public/tournaments')
    return { json: CUPS.filter((item) => (!district || item.district === district) && item.name.toLowerCase().includes(url.searchParams.get('search')!.toLowerCase())) };
  if (path === '/public/explore')
    return { json: { players: [], live: district === 'Baramulla' ? [] : [{ matchId: 'm1', tournamentId: 'c1', tournamentName: 'Dal Lake Cup', teamA: 'A', teamB: 'B', scoreA: 1, scoreB: 2, status: 'LIVE' }] } };
  return undefined;
};
/** The guest choice is remembered, so only the first visit asks. */
async function openExplore(page: Page, first = true) {
  await page.goto('/');
  if (first) await page.getByRole('button', { name: 'Continue offline', exact: true }).click();
  await page.getByRole('button', { name: 'Tournaments', exact: true }).click();
}

test('Explore filters by district with search and Live now, and remembers it', async ({ page }) => {
  await mock(page, explore);
  await openExplore(page);
  const cards = page.locator('.tournament-list-card');
  await expect(cards).toHaveCount(3);
  await expect(cards.first()).toContainText('Polo Ground, Srinagar');
  await expect(page.getByRole('region', { name: 'Live now' })).toBeVisible();
  const filter = page.getByLabel('District');
  await filter.selectOption({ label: 'Baramulla (1)' });
  await expect(cards).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Live now' })).toHaveCount(0);
  expect((await filter.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await fits(page);
  await shots(page, 'explore-filter');
  await page.getByLabel('Search tournaments').fill('dal');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('.list-empty')).toContainText('No tournaments in Baramulla match “dal”.');
  await shots(page, 'explore-empty');
  await page.getByRole('button', { name: 'Show all districts' }).click();
  await expect(cards).toHaveCount(1);
  await filter.selectOption({ label: 'Srinagar (1)' });
  await openExplore(page, false);
  await expect(filter.locator('option:checked')).toHaveText('Srinagar (1)');
  await expect(cards).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(cards).toHaveCount(3);
});

test('no filter when no tournament has a district, or on an older server', async ({ page }) => {
  let places: Answer = { json: { ...PLACES, places: [] } };
  // A remembered district must not narrow the list when there is no filter to clear it with.
  await page.addInitScript((state) => localStorage.setItem('raidzon:explore-district', JSON.stringify({ state, district: 'Srinagar' })), JK);
  await mock(page, (path, url, body) => (path === '/public/tournament-places' ? places : explore(path, url, body)));
  await openExplore(page);
  await expect(page.locator('.tournament-list-card')).toHaveCount(3);
  await expect(page.getByLabel('District')).toHaveCount(0);
  places = { status: 401, json: { code: 'UNAUTHORIZED', message: 'Sign in.' } };
  await openExplore(page, false);
  await expect(page.locator('.tournament-list-card')).toHaveCount(3);
  await expect(page.getByLabel('District')).toHaveCount(0);
});

test('organizers pick a place when creating, and can change it later', async ({ page }) => {
  const posts: Record<string, unknown>[] = [];
  let saved = cup('new', 'Valley Cup', 'Srinagar');
  await mock(page, (path, url, body) => {
    if (path === '/public/tournament-places') return { json: PLACES };
    if (path === '/tournaments' && !body) return { json: posts.length ? [saved] : [] };
    if (path === '/tournaments' || path.startsWith('/tournaments/new')) {
      if (body) { posts.push(body); saved = { ...saved, ...body, id: 'new' } as typeof saved; }
      return { json: { tournament: saved, teams: [], fixtures: [], standings: [] } };
    }
    return explore(path, url, body);
  });
  await signIn(page);
  await page.getByRole('button', { name: 'Tournaments', exact: true }).click();
  await page.getByRole('button', { name: 'My tournaments', exact: true }).click();
  await page.getByText('Host your own tournament').click();
  await page.getByLabel('Tournament name').fill('Valley Cup');
  await page.getByLabel('Venue').fill('Polo Ground');
  await page.getByLabel('Start date').fill('2026-12-10');
  await expect(page.getByLabel('District (optional)')).toHaveCount(0);
  await page.getByLabel('State (optional)').selectOption(JK);
  await page.getByLabel('District (optional)').selectOption('Srinagar');
  await page.setViewportSize({ width: 390, height: 1300 });
  await fits(page);
  await shots(page, 'create-tournament');
  await page.getByRole('button', { name: 'Create tournament' }).click();
  await expect(page.locator('.tournament-info-card').first()).toContainText(`Srinagar, ${JK}`);
  expect(posts[0]).toMatchObject({ state: JK, district: 'Srinagar' });
  await page.getByText('Edit details', { exact: true }).click();
  await expect(page.getByLabel('District (optional)')).toHaveValue('Srinagar');
  await page.getByLabel('State (optional)').selectOption('Punjab');
  await expect(page.getByLabel('District (optional)')).toHaveValue('');
  await page.getByLabel('District (optional)').fill(' Moga ');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect.poll(() => posts[1]).toMatchObject({ state: 'Punjab', district: 'Moga' });
});

test('the public tournament page shows the district with the venue', async ({ page }) => {
  const id = '11111111-1111-4111-8111-111111111111';
  await mock(page, (path) => (path === `/public/tournaments/${id}` ? { json: { tournament: cup(id, 'Dal Lake Cup', 'Srinagar'), teams: [], fixtures: [], standings: [] } } : undefined));
  await page.goto(`/tournaments/${id}`);
  await expect(page.locator('.info-hero')).toContainText('Polo Ground, Srinagar · 2026-12-10');
  await shots(page, 'public-tournament');
});
