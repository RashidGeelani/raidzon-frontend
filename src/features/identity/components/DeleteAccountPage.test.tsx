import { expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

// Set by vite.config.ts at build time; InfoPages reads them when it loads.
vi.hoisted(() => Object.assign(globalThis, { __APP_VERSION__: 'test', __BUILD_DATE__: 'today' }));
const { DeleteAccountPage, DeleteExplanation } = await import('./DeleteAccountPage');
const { HelpPage, PrivacyPage } = await import('../../legal/InfoPages');

it('lists what is deleted and what stays, with the same wording as the app', () => {
  const markup = renderToStaticMarkup(<DeleteExplanation />);
  expect(markup).toContain('What is deleted');
  expect(markup).toContain('Your phone number, and your sign-in on every phone');
  expect(markup).toContain('&quot;Deleted player&quot;');
  expect(markup).toContain('What stays');
  expect(markup).toContain('Match scores and raid history');
  expect(markup).toContain('you start fresh');
});

it('the page has a heading and an email fallback for people who cannot sign in', () => {
  const markup = renderToStaticMarkup(<DeleteAccountPage />);
  expect(markup).toContain('<h1>Delete your raidzOn account</h1>');
  expect(markup).toContain('Loading…');
  expect(markup).toContain('mailto:support@raidzon.com?subject=Delete%20my%20raidzOn%20account');
});

it('privacy and help point to the delete page and keep email as a fallback', () => {
  const privacy = renderToStaticMarkup(<PrivacyPage />);
  expect(privacy).toContain('href="/delete-account"');
  expect(privacy).toContain('Deleting your account');
  expect(privacy).toContain('mailto:support@raidzon.com');
  expect(privacy).toContain('Vercel Analytics');
  expect(privacy).not.toContain('You can ask us to delete');
  expect(renderToStaticMarkup(<HelpPage />)).toContain('href="/delete-account"');
});
