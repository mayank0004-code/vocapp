import React, { useEffect } from 'react';
import {
  APP_NAME,
  CONTACT_EMAIL,
  LEGAL_LAST_UPDATED,
  LEGAL_PATHS,
  shouldInterceptLinkClick
} from '../config/legal';
import '../styles/public.css';

export function LegalPage({
  kind = 'privacy',
  isSignedIn = false,
  onBack = () => {},
  onNavigate = () => {}
}) {
  const isPrivacy = kind !== 'terms';
  const siblingPath = isPrivacy ? LEGAL_PATHS.terms : LEGAL_PATHS.privacy;
  const siblingLabel = isPrivacy ? 'Terms of Service' : 'Privacy Policy';

  useEffect(() => {
    const prev = document.title;
    document.title = `${isPrivacy ? 'Privacy Policy' : 'Terms of Service'} — ${APP_NAME}`;
    return () => {
      document.title = prev || APP_NAME;
    };
  }, [isPrivacy]);

  const handleNav = (path) => (e) => {
    if (!shouldInterceptLinkClick(e)) return;
    e.preventDefault();
    if (path === '/') onBack();
    else onNavigate(path);
  };

  return (
    <div className="pub-root">
      <header className="pub-header">
        <div className="pub-header-inner">
          <a href="/" className="pub-back" onClick={handleNav('/')}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
            <span>{isSignedIn ? 'Back to app' : 'Back to Vocapp'}</span>
          </a>
          <a href={siblingPath} className="pub-btn pub-btn-ghost pub-btn-compact" onClick={handleNav(siblingPath)}>
            {siblingLabel}
          </a>
        </div>
      </header>

      <main className="pub-legal">
        {isPrivacy ? (
          <>
            <h1>Privacy Policy</h1>
            <p className="pub-legal-meta">Last updated: {LEGAL_LAST_UPDATED}</p>

            <p>
              {APP_NAME} helps you learn English vocabulary through active recall, spaced repetition,
              and writing practice. This policy explains what data we store, how AI processing works,
              and how you can export or delete your account anytime.
            </p>

            <h2>1. Information We Collect</h2>
            <ul>
              <li>
                <strong>Google account info (Firebase Auth):</strong> Your user ID, display name,
                email address, and profile photo URL. We do not request Google Drive, Contacts, or Calendar access.
              </li>
              <li>
                <strong>Your private learning data (Cloud Firestore under <code>users/{'{uid}'}/</code>):</strong>
                <ul>
                  <li><code>vocabulary</code> — saved and learned words, definitions, optional context sentences you enter, practice sentences, and spaced-repetition schedule.</li>
                  <li><code>profile</code> — difficulty level, auto-adjust setting, reminder timing, timezone, streak stats, aggregate habit counts, Craft XP, and an optional device push token (<code>fcmToken</code>).</li>
                  <li><code>mistakes</code> — original and revised sentences from coaching and your Mistake Vault.</li>
                  <li><code>anthology</code> — sentences you choose to save.</li>
                  <li><code>questionBank</code> — review questions, answers, explanations, and outcomes.</li>
                  <li><code>cacheState/seen</code> — a bounded list of recently seen drill IDs so exercises don&apos;t repeat immediately.</li>
                </ul>
              </li>
              <li>
                <strong>Quality reports (<code>cache_reports</code>):</strong> When you report a flawed definition or exercise, we store the target item reference, reason, optional note (up to 200 characters), timestamp, and your reporter ID to prevent duplicate flags.
              </li>
            </ul>

            <h2>2. How AI Processing &amp; Shared Caching Work</h2>
            <p>
              {APP_NAME} uses Google&apos;s Gemini API (<code>gemini-3.5-flash-lite</code>) via Firebase Cloud Functions
              to generate definitions, practice prompts, exercises, and sentence coaching.
            </p>
            <ul>
              <li>
                <strong>Your private text stays private:</strong> Custom context sentences, Mistake Vault sentences,
                your personal dictionary list, and writing submissions are <strong>never</strong> written to global shared caches
                or shown to other users.
              </li>
              <li>
                <strong>Anonymous shared caches:</strong> Generic, non-personal language content (word breakdowns,
                UK/US spelling aliases, flashcards, cloze templates, starter hints, and generic Craft exercises) may be
                cached globally with zero personal identifiers to keep the app fast and affordable.
              </li>
            </ul>

            <h2>3. On-Device Storage &amp; Push Notifications</h2>
            <ul>
              <li>
                We store an offline copy of your learning data in your browser&apos;s IndexedDB (Firestore offline cache),
                interface preferences in <code>localStorage</code>, chunk-reload state in <code>sessionStorage</code>, and app
                assets in the PWA service worker cache. Signing out wipes the IndexedDB copy.
              </li>
              <li>
                Daily practice reminders are optional. If enabled, we store your device&apos;s Firebase Cloud Messaging token
                and timezone to send scheduled notifications. You can disable them anytime in Settings or your browser settings.
              </li>
            </ul>

            <h2>4. Error Diagnostics</h2>
            <p>
              To keep {APP_NAME} reliable, unexpected client errors may be recorded with basic technical details
              (error type, scrubbed message/stack trace, pathname, and online status). Emails, tokens, query parameters,
              your sentences, and account identity are scrubbed before reporting.
            </p>

            <h2>5. Exporting &amp; Deleting Your Data</h2>
            <ul>
              <li>
                <strong>Export:</strong> In <strong>Settings → Privacy &amp; Data</strong>, you can download all of your
                personal Firestore data as a JSON file. Device push tokens are redacted from exports, and internal
                Admin-only report logs are excluded.
              </li>
              <li>
                <strong>Delete account:</strong> In <strong>Settings → Privacy &amp; Data</strong>, you can permanently
                delete your account after confirming your Google sign-in and typing <code>DELETE</code>. This removes your{' '}
                <code>users/{'{uid}'}</code> data and Firebase Auth account, and anonymizes any quality reports you submitted
                (clearing your reporter ID and optional note). Global zero-PII language caches are unaffected.
              </li>
            </ul>

            <h2>6. Contact</h2>
            <p>
              For privacy questions or data requests, email{' '}
              <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            </p>
          </>
        ) : (
          <>
            <h1>Terms of Service</h1>
            <p className="pub-legal-meta">Last updated: {LEGAL_LAST_UPDATED}</p>

            <p>
              By accessing or using {APP_NAME}, you agree to these terms. If you do not agree, please do not use the service.
            </p>

            <h2>1. The Service</h2>
            <p>
              {APP_NAME} is a web-based vocabulary learning and writing practice application. We may update, improve,
              or change features over time as the product evolves.
            </p>

            <h2>2. Your Account</h2>
            <p>
              You sign in with Google and are responsible for keeping access to your Google account secure. You must
              provide accurate account information and may delete your {APP_NAME} account anytime in Settings.
            </p>

            <h2>3. AI-Generated Content</h2>
            <p>
              Definitions, example sentences, practice prompts, exercises, and writing feedback are generated with AI
              assistance and may occasionally contain inaccuracies or awkward phrasing. {APP_NAME} is an educational study
              aid — not a certified language exam, legal, medical, or professional authority. Please use the &ldquo;Report an issue&rdquo;
              option when you spot a mistake.
            </p>

            <h2>4. Your Content</h2>
            <p>
              You retain ownership of the sentences, notes, and personal examples you write in {APP_NAME}. You grant us a
              limited license to store and process that content with our infrastructure and AI providers solely to deliver
              and maintain the app for you.
            </p>

            <h2>5. Acceptable Use</h2>
            <p>You agree not to:</p>
            <ul>
              <li>Abuse, overload, scrape, or automate requests against {APP_NAME}&apos;s AI endpoints or global caches.</li>
              <li>Attempt to access other users&apos; data or bypass authentication and security controls.</li>
              <li>Submit unlawful, abusive, or harmful content through quality reports or inputs.</li>
            </ul>

            <h2>6. Availability &amp; Disclaimers</h2>
            <p>
              {APP_NAME} is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo; without warranties of any kind,
              including uninterrupted availability, accuracy of AI responses, or fitness for a particular purpose. To the
              maximum extent permitted by law, we are not liable for indirect, incidental, or consequential damages arising
              from your use of the service.
            </p>

            <h2>7. Changes &amp; Contact</h2>
            <p>
              We may revise these terms from time to time and update the date above. Continued use after updates means you
              accept the revised terms. Questions? Reach us at{' '}
              <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            </p>
          </>
        )}

        <footer className="pub-footer">
          <span>© {new Date().getFullYear()} {APP_NAME}</span>
          <div className="pub-footer-links">
            <a href={LEGAL_PATHS.privacy} onClick={handleNav(LEGAL_PATHS.privacy)}>Privacy Policy</a>
            <a href={LEGAL_PATHS.terms} onClick={handleNav(LEGAL_PATHS.terms)}>Terms of Service</a>
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </div>
        </footer>
      </main>
    </div>
  );
}

export default LegalPage;
