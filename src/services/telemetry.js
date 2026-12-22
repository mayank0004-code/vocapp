/**
 * telemetry.js — Zero-dependency, PII-scrubbed error tracking.
 *
 * Forwards scrubbed errors to:
 *   1. `window.__VOCAPP_TELEMETRY_HOOK__(payload)` if attached (e.g. future Sentry adapter)
 *   2. `import.meta.env.VITE_ERROR_ENDPOINT` via sendBeacon/fetch if configured
 *   3. `console.warn` in dev mode
 */

const DEDUPE_WINDOW_MS = 30_000;
const MAX_REPORTS_PER_SESSION = 20;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const BEARER_RE = /Bearer\s+[A-Za-z0-9._-]+/gi;
const JWT_RE = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g;

const IGNORED_MESSAGE_RE = /ResizeObserver loop|auth\/popup-closed-by-user|auth\/cancelled-popup-request|AbortError/i;

let initialized = false;
let isReporting = false;
let sessionCount = 0;
const recentKeys = new Map();

export function scrubText(raw, maxLen = 400) {
  return String(raw || '')
    .replace(EMAIL_RE, '[email]')
    .replace(BEARER_RE, 'Bearer [token]')
    .replace(JWT_RE, '[token]')
    .slice(0, maxLen);
}

function getSafeRoute() {
  try {
    return typeof window !== 'undefined' ? window.location.pathname || '/' : '/';
  } catch {
    return '/';
  }
}

function getUiVersion() {
  return 'v2';
}

export function buildErrorPayload(error, context = {}) {
  const errObj = error instanceof Error ? error : null;
  const rawMessage = errObj ? errObj.message : String(error || 'Unknown error');
  const code = typeof error?.code === 'string' ? scrubText(error.code, 64) : undefined;
  const name = scrubText(errObj?.name || context.name || 'Error', 64);
  const message = scrubText(rawMessage, 360);
  const stack = errObj?.stack ? scrubText(errObj.stack, 1500) : undefined;
  const componentStack = context.componentStack ? scrubText(context.componentStack, 800) : undefined;

  return {
    level: context.level || 'error',
    source: scrubText(context.source || 'runtime', 64),
    name,
    message,
    ...(code ? { code } : {}),
    ...(stack ? { stack } : {}),
    ...(componentStack ? { componentStack } : {}),
    route: getSafeRoute(),
    uiVersion: getUiVersion(),
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
    timestamp: new Date().toISOString()
  };
}

export function reportError(error, context = {}) {
  if (isReporting || sessionCount >= MAX_REPORTS_PER_SESSION) return null;

  const rawCheck = `${error?.code || ''} ${error?.name || ''} ${error?.message || error || ''}`;
  if (IGNORED_MESSAGE_RE.test(rawCheck)) return null;

  isReporting = true;
  try {
    const payload = buildErrorPayload(error, context);
    const dedupeKey = `${payload.source}:${payload.name}:${payload.message}`;
    const now = Date.now();
    const prev = recentKeys.get(dedupeKey);
    if (prev && now - prev < DEDUPE_WINDOW_MS) {
      return null;
    }
    recentKeys.set(dedupeKey, now);
    sessionCount += 1;

    if (typeof window !== 'undefined' && typeof window.__VOCAPP_TELEMETRY_HOOK__ === 'function') {
      try {
        window.__VOCAPP_TELEMETRY_HOOK__(payload);
      } catch {
        // Never let a telemetry sink break the app
      }
    }

    const endpoint = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_ERROR_ENDPOINT : '';
    if (endpoint && typeof navigator !== 'undefined') {
      const body = JSON.stringify(payload);
      try {
        if (navigator.sendBeacon) {
          navigator.sendBeacon(endpoint, new Blob([body], { type: 'application/json' }));
        } else if (typeof fetch === 'function') {
          fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
        }
      } catch {
        // Swallow network errors from telemetry
      }
    }

    if (typeof import.meta !== 'undefined' && import.meta.env?.DEV) {
      console.warn('[telemetry]', payload);
    }

    return payload;
  } finally {
    isReporting = false;
  }
}

export function initTelemetry() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('error', (event) => {
    reportError(event.error || event.message || 'Window error', { source: 'window.error' });
  });

  window.addEventListener('unhandledrejection', (event) => {
    reportError(event.reason || 'Unhandled rejection', { source: 'unhandledrejection' });
  });
}

export function resetTelemetryForTest() {
  initialized = false;
  isReporting = false;
  sessionCount = 0;
  recentKeys.clear();
}
