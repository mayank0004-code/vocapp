export const APP_NAME = 'Vocapp';
export const CONTACT_EMAIL = 'essehikuchbhi@gmail.com';
export const LEGAL_LAST_UPDATED = 'December 2026';

export const LEGAL_PATHS = {
  privacy: '/privacy',
  terms: '/terms'
};

export function isLegalPath(pathname) {
  return pathname === LEGAL_PATHS.privacy || pathname === LEGAL_PATHS.terms;
}

export function normalizeAppPath(pathname) {
  if (isLegalPath(pathname)) return pathname;
  return '/';
}

// Keep Cmd/Ctrl/Shift/middle-click opening real hrefs in a new tab.
export function shouldInterceptLinkClick(event) {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}
