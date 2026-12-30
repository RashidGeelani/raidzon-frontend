/** Contact address shown on Help and Privacy. Set VITE_SUPPORT_EMAIL at build time. */
export const SUPPORT_EMAIL = (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined)?.trim() || 'support@raidzon.com';

declare const __APP_VERSION__: string;
declare const __BUILD_DATE__: string;
/** Release shown to users, e.g. "Version 0.1.0 · 2026-10-19". Set in vite.config.ts. */
export const APP_RELEASE = `Version ${__APP_VERSION__} · ${__BUILD_DATE__}`;
