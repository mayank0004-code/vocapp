import { lazy } from 'react';
import { isChunkLoadError } from '../app/PageErrorBoundary';

// Pages opened on demand are split out of the startup bundle. Each loader is
// also exported so the app can warm them up once it is idle (see preloadPages).
const loaders = {
  DrillPage: () => import('./practice/DrillPage'),
  VaultPage: () => import('./practice/VaultPage'),
  AnthologyPage: () => import('./practice/AnthologyPage'),
  SettingsPage: () => import('./settings/SettingsPage'),
  SessionOverlay: () => import('./session/SessionOverlay'),
};

const RELOAD_KEY = 'vocapp.chunkReloadAt';

// After a deploy the old hashed chunks are gone, so a tab that was open
// before it can't load a page it hasn't opened yet. Reload once to pick up
// the new build; if that already happened moments ago, let the page's
// error boundary explain instead of looping.
export function reloadForNewVersion() {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < 15000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch { /* storage unavailable: still try once */ }
  window.location.reload();
  return true;
}

const withRecovery = (load) => () => load().catch((err) => {
  if (isChunkLoadError(err) && reloadForNewVersion()) {
    return new Promise(() => {}); // the page is reloading
  }
  throw err;
});

export const DrillPage = lazy(withRecovery(loaders.DrillPage));
export const VaultPage = lazy(withRecovery(loaders.VaultPage));
export const AnthologyPage = lazy(withRecovery(loaders.AnthologyPage));
export const SettingsPage = lazy(withRecovery(loaders.SettingsPage));
export const SessionOverlay = lazy(withRecovery(loaders.SessionOverlay));

// Fetch the split pages in the background so the first open is instant.
export function preloadPages() {
  const run = () => Object.values(loaders).forEach(load => load().catch(() => {}));
  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    window.requestIdleCallback(run, { timeout: 4000 });
  } else {
    setTimeout(run, 2000);
  }
}
