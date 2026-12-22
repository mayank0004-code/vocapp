/**
 * Login.jsx — Public landing page & Google sign-in screen (dark v2 tokens).
 */
import React, { useEffect, useState } from 'react';
import AppLogo from '../components/AppLogo';
import {
  APP_NAME,
  CONTACT_EMAIL,
  LEGAL_PATHS,
  shouldInterceptLinkClick
} from '../config/legal';
import '../styles/public.css';

const WEBVIEW_RE = /(FBAN|FBAV|Instagram|LinkedInApp|Line\/|MicroMessenger|Twitter|Snapchat)/i;

function isInAppWebView() {
  if (typeof navigator === 'undefined') return false;
  return WEBVIEW_RE.test(navigator.userAgent || '');
}

function mapAuthError(err) {
  const code = err?.code || '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return { message: '', showRedirectFallback: false };
  }
  if (code === 'auth/popup-blocked') {
    return {
      message: 'Your browser blocked the Google sign-in pop-up. Allow pop-ups or continue below.',
      showRedirectFallback: true
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      message: 'Network error. Check your connection and try again.',
      showRedirectFallback: false
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      message: 'Sign-in is not enabled for this domain yet.',
      showRedirectFallback: false
    };
  }
  const clean = String(err?.message || 'Unable to sign in. Please try again.').replace(/^Firebase:\s*/i, '');
  return { message: clean, showRedirectFallback: false };
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29A7.18 7.18 0 0 1 4.9 12c0-.8.14-1.57.37-2.29V6.62H1.29A11.96 11.96 0 0 0 0 12c0 1.92.46 3.74 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}

export default function Login({
  login,
  loginWithRedirect = null,
  redirectError = null,
  onOpenLegal = () => {}
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showRedirectFallback, setShowRedirectFallback] = useState(false);
  const inAppBrowser = isInAppWebView();

  useEffect(() => {
    if (!redirectError) return;
    const mapped = mapAuthError(redirectError);
    if (mapped.message) setError(mapped.message);
  }, [redirectError]);

  const handleLogin = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setShowRedirectFallback(false);
    try {
      await login();
    } catch (err) {
      const mapped = mapAuthError(err);
      if (mapped.message) setError(mapped.message);
      setShowRedirectFallback(mapped.showRedirectFallback && typeof loginWithRedirect === 'function');
    } finally {
      setBusy(false);
    }
  };

  const handleRedirectLogin = async () => {
    if (busy || typeof loginWithRedirect !== 'function') return;
    setBusy(true);
    setError('');
    try {
      await loginWithRedirect();
    } catch (err) {
      const mapped = mapAuthError(err);
      if (mapped.message) setError(mapped.message);
      setBusy(false);
    }
  };

  const handleLegalLink = (path) => (e) => {
    if (!shouldInterceptLinkClick(e)) return;
    e.preventDefault();
    onOpenLegal(path);
  };

  return (
    <div className="pub-root">
      <header className="pub-header">
        <div className="pub-header-inner">
          <a href="/" className="pub-brand" onClick={(e) => { if (shouldInterceptLinkClick(e)) e.preventDefault(); }}>
            <AppLogo size={32} variant="badge" />
            <span>{APP_NAME}</span>
          </a>
          <button
            type="button"
            className="pub-btn pub-btn-ghost pub-btn-compact"
            onClick={handleLogin}
            disabled={busy}
          >
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
      </header>

      <main className="pub-wrap">
        <section className="pub-hero">
          <div className="pub-hero-copy">
            <span className="pub-eyebrow">Built for professionals &amp; non-native writers</span>
            <h1 className="pub-title">
              Turn words you notice into natural English you actually use.
            </h1>
            <p className="pub-lead">
              Most vocabulary apps stop at memorizing definitions. {APP_NAME} captures words in context,
              schedules spaced repetition, and coaches your real sentences until they read effortlessly.
            </p>

            <div className="pub-cta-stack">
              {inAppBrowser && (
                <div className="pub-hint">
                  Google Sign-In works best in Safari or Chrome rather than inside an app browser.
                </div>
              )}

              {error && (
                <div aria-live="polite" className="pub-error">
                  {error}
                </div>
              )}

              <button
                type="button"
                className="pub-btn pub-btn-pri"
                onClick={handleLogin}
                disabled={busy}
              >
                <GoogleIcon />
                <span>{busy ? 'Connecting to Google…' : 'Continue with Google'}</span>
              </button>

              {showRedirectFallback && (
                <button
                  type="button"
                  className="pub-btn pub-btn-ghost"
                  onClick={handleRedirectLogin}
                  disabled={busy}
                >
                  Continue with redirect sign-in
                </button>
              )}

              <p className="pub-note">
                By continuing, you agree to our{' '}
                <a href={LEGAL_PATHS.terms} onClick={handleLegalLink(LEGAL_PATHS.terms)}>Terms</a>
                {' '}and{' '}
                <a href={LEGAL_PATHS.privacy} onClick={handleLegalLink(LEGAL_PATHS.privacy)}>Privacy Policy</a>.
              </p>
            </div>
          </div>

          <aside className="pub-preview" aria-label="Sample Vocapp word breakdown">
            <div className="pub-preview-top">
              <div>
                <span className="pub-preview-label">Sample Breakdown</span>
                <p className="pub-preview-word">prudent</p>
              </div>
              <span className="pub-pill pub-pill-ok">Next review · 14d</span>
            </div>

            <div className="pub-preview-callout">
              <span className="pub-preview-label">In your context</span>
              Careful and forward-looking before committing time, money, or reputation.
            </div>

            <div>
              <span className="pub-preview-label">Natural pairings</span>
              <div className="pub-preview-row">
                <span className="pub-chip">prudent choice</span>
                <span className="pub-chip">prudent approach</span>
                <span className="pub-chip">prudent reserve</span>
              </div>
            </div>

            <div>
              <span className="pub-preview-label">AI Writing Coach</span>
              <p className="pub-note" style={{ color: 'var(--fg2)', fontSize: '13.5px' }}>
                &ldquo;Try saying who acted directly instead of &lsquo;was a prudent decision made by&rsquo;.&rdquo;
              </p>
            </div>
          </aside>
        </section>

        <section className="pub-section" aria-labelledby="how-it-works">
          <h2 id="how-it-works" className="pub-section-title">How it works</h2>
          <div className="pub-grid">
            <article className="pub-card">
              <span className="pub-card-num">01</span>
              <h3>Capture in context</h3>
              <p>
                Save any word along with the sentence where you spotted it. Get clear register cues,
                common traps, word families, and natural collocations in seconds.
              </p>
            </article>

            <article className="pub-card">
              <span className="pub-card-num">02</span>
              <h3>Lock it in with recall</h3>
              <p>
                Active-recall flashcards and a tuned 1 → 3 → 7 → 14 → 25 → 40 → 60 → 90-day
                spaced-repetition ladder bring words back right before they fade.
              </p>
            </article>

            <article className="pub-card">
              <span className="pub-card-num">03</span>
              <h3>Sharpen real phrasing</h3>
              <p>
                Practice Grammar, Flow, Context, and Punctuation across adaptive levels (L1–L5).
                Every slip lands in your private Mistake Vault until you fix it.
              </p>
            </article>
          </div>
        </section>

        <footer className="pub-footer">
          <span>© {new Date().getFullYear()} {APP_NAME}</span>
          <div className="pub-footer-links">
            <a href={LEGAL_PATHS.privacy} onClick={handleLegalLink(LEGAL_PATHS.privacy)}>Privacy Policy</a>
            <a href={LEGAL_PATHS.terms} onClick={handleLegalLink(LEGAL_PATHS.terms)}>Terms of Service</a>
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </div>
        </footer>
      </main>
    </div>
  );
}
