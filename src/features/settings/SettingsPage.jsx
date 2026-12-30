import React, { useState, useEffect } from 'react';
import { reauthenticateWithPopup } from 'firebase/auth';
import { auth, provider } from '../../firebase';
import { useEdgeBack } from '../../motion/useEdgeBack';
import { useData, useSettings, useStats } from '../../data/DataProvider';
import { deleteMyAccount } from '../../services/ai';
import {
  enablePushNotifications,
  getUserSettings,
  resetCraftStats,
  resetMistakeInsights,
  getQuestionBank,
  exportQuestionBankToExcel,
  exportAllUserData
} from '../../services/db';
import { LEGAL_PATHS, shouldInterceptLinkClick } from '../../config/legal';
import { showToast } from '../../ui/Toast';
import { triggerHaptic } from '../../motion/haptics';
import Button from '../../ui/Button';
import NavBar from '../../ui/NavBar';

// Mirrors the level profiles the sentence generator uses (functions/index.js).
const LEVELS = [
  { n: 1, name: 'Apprentice', words: '7–12 words', syntax: 'Direct subject–verb–object sentences without nested clauses.' },
  { n: 2, name: 'Craftsman', words: '10–16 words', syntax: 'Compound sentences with one common connector (and, but, so, because).' },
  { n: 3, name: 'Wordsmith', words: '13–20 words', syntax: 'Multi-clause sentences with varied transitions and moderate nuance.' },
  { n: 4, name: 'Stylist', words: '16–24 words', syntax: 'Complex rhetorical structure, varied cadence, subtle tone.' },
  { n: 5, name: 'Master', words: '18–30 words', syntax: 'Periodic clauses, rhythmic elegance, literary prose.' }
];

// Same targets as classic Settings → Studio Progress.
const RESET_OPTIONS = [
  { label: 'Grammar XP', target: 'grammar' },
  { label: 'Flow XP', target: 'flow' },
  { label: 'Context XP', target: 'context' },
  { label: 'Punctuation XP', target: 'punctuation' },
  { label: 'All Practice XP', target: 'all' },
  { label: 'Habits and mistake counts', target: 'insights' }
];

const QUESTION_BANK_LIMIT = 500;

const clampLevel = (lvl) => Math.min(5, Math.max(1, parseInt(lvl, 10) || 1));

const formatHour = (h) => {
  const hour = ((h % 24) + 24) % 24;
  const suffix = hour < 12 ? 'am' : 'pm';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12} ${suffix}`;
};

// Same peak-hour pick as the reminder scheduler (functions/index.js).
const peakActivityHour = (activityHours) => {
  if (!activityHours || typeof activityHours !== 'object') return null;
  let best = null;
  let bestCount = 0;
  for (const [hour, count] of Object.entries(activityHours)) {
    if (typeof count === 'number' && count > bestCount) {
      bestCount = count;
      best = parseInt(hour, 10);
    }
  }
  return Number.isFinite(best) ? best : null;
};

const QUESTION_TYPE_LABELS = {
  flashcard: 'Flashcard',
  'fill-in-the-blank': 'Fill in the blank'
};

export function SettingsPage({
  onBack = () => {},
  onSignOut = () => {},
  onOpenLegal = () => {},
  onAccountDeleted = () => {},
  backLabel = 'Back'
}) {
  const containerRef = useEdgeBack({ onPop: onBack, enabled: true });
  const { currentUser } = useData();
  const { settings, updateSettings } = useSettings();
  const { stats } = useStats();

  const [pushReminders, setPushReminders] = useState(!!settings?.notificationsEnabled);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState('');
  const [timingMode, setTimingMode] = useState(settings?.timingMode || 'smart');
  const [customTime, setCustomTime] = useState(settings?.customTime || '18:00');
  const [autoAdjust, setAutoAdjust] = useState(settings?.autoAdjustLevel !== false);
  const [level, setLevel] = useState(clampLevel(settings?.englishLevel));
  const [dailyNewWordGoal, setDailyNewWordGoal] = useState([1, 2, 3, 5].includes(settings?.dailyNewWordGoal) ? settings.dailyNewWordGoal : 3);

  const [questions, setQuestions] = useState([]);
  const [questionsLoading, setQuestionsLoading] = useState(!!currentUser?.uid);
  const [exporting, setExporting] = useState(false);
  const [downloadMsg, setDownloadMsg] = useState(null);
  const [activeResetDrawer, setActiveResetDrawer] = useState(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetsDone, setResetsDone] = useState(new Set());
  const [isSignOutArmed, setIsSignOutArmed] = useState(false);
  const [exportingAll, setExportingAll] = useState(false);
  const [exportAllMsg, setExportAllMsg] = useState('');
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const uid = currentUser?.uid;
  const displayName = currentUser?.displayName || currentUser?.email?.split('@')[0] || 'Your account';
  const initial = (displayName[0] || '?').toUpperCase();

  // Re-read settings from Firestore on open: auto-adjust can change
  // englishLevel during reviews after the app loaded them.
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    getUserSettings(uid).then((data) => {
      if (cancelled || !data) return;
      setPushReminders(!!data.notificationsEnabled);
      setTimingMode(data.timingMode || 'smart');
      setCustomTime(data.customTime || '18:00');
      setAutoAdjust(data.autoAdjustLevel !== false);
      setLevel(clampLevel(data.englishLevel));
      setDailyNewWordGoal([1, 2, 3, 5].includes(data.dailyNewWordGoal) ? data.dailyNewWordGoal : 3);
    }).catch(console.error);
    return () => { cancelled = true; };
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    getQuestionBank(uid, QUESTION_BANK_LIMIT).then((list) => {
      if (!cancelled) setQuestions(list || []);
    }).catch((err) => {
      console.warn('Could not load question bank:', err);
    }).finally(() => {
      if (!cancelled) setQuestionsLoading(false);
    });
    return () => { cancelled = true; };
  }, [uid]);

  const notifySettingsChanged = () => {
    window.dispatchEvent(new CustomEvent('vocapp:settings-updated'));
  };

  const peakHour = peakActivityHour(stats?.activityHours);

  const handleTogglePush = async () => {
    if (pushBusy || !uid) return;
    triggerHaptic('light');
    setPushError('');
    if (pushReminders) {
      setPushReminders(false);
      showToast('Reminders turned off');
      updateSettings({ notificationsEnabled: false }).catch((err) => {
        console.error('Could not save reminder setting:', err);
        setPushReminders(true);
        showToast('Couldn’t turn reminders off. Try again.');
      });
      return;
    }
    // Same flow as classic: ask for permission and register the FCM token.
    setPushBusy(true);
    let token = null;
    try {
      token = await enablePushNotifications(uid);
    } catch (err) {
      console.error('Enabling reminders failed:', err);
    } finally {
      setPushBusy(false);
    }
    if (token) {
      setPushReminders(true);
      showToast('Daily practice reminders on');
      updateSettings({ notificationsEnabled: true }).catch((err) => console.error('Could not save reminder setting:', err));
    } else {
      setPushError('Permission denied or notifications aren’t supported in this browser. On iOS, add Vocapp to your Home Screen first.');
    }
  };

  const handleTimingChange = (mode) => {
    if (mode === timingMode) return;
    const prev = timingMode;
    setTimingMode(mode);
    triggerHaptic('light');
    Promise.resolve(updateSettings({ timingMode: mode })).catch(() => {
      setTimingMode(prev);
      showToast('Couldn’t save reminder timing. Try again.');
    });
  };

  // The time picker fires on every wheel tick / keystroke: save once the
  // user settles, with a single confirmation.
  const timeSaveRef = React.useRef(null);
  useEffect(() => () => clearTimeout(timeSaveRef.current), []);
  const handleTimeInput = (val) => {
    if (!val) return;
    setCustomTime(val);
    clearTimeout(timeSaveRef.current);
    timeSaveRef.current = setTimeout(() => {
      Promise.resolve(updateSettings({ customTime: val }))
        .then(() => showToast(`Reminder set for ${val}`))
        .catch(() => showToast('Couldn’t save the reminder time. Try again.'));
    }, 700);
  };

  const handleToggleAuto = () => {
    const prev = autoAdjust;
    const next = !autoAdjust;
    setAutoAdjust(next);
    triggerHaptic('light');
    Promise.resolve(updateSettings({ autoAdjustLevel: next }))
      .then(notifySettingsChanged)
      .catch(() => {
        setAutoAdjust(prev);
        showToast('Couldn’t save auto-adjust setting. Try again.');
      });
    showToast(next ? 'Auto-adjust on' : `Locked to L${level}`);
  };

  const handleSelectLevel = (n) => {
    const prev = level;
    setLevel(n);
    triggerHaptic('light');
    Promise.resolve(updateSettings({ englishLevel: n }))
      .then(notifySettingsChanged)
      .catch(() => {
        setLevel(prev);
        showToast('Couldn’t save difficulty level. Try again.');
      });
    showToast(`Level set to L${n} · ${LEVELS.find(l => l.n === n)?.name}`);
  };

  const handleSelectDailyGoal = (n) => {
    if (n === dailyNewWordGoal) return;
    const prev = dailyNewWordGoal;
    setDailyNewWordGoal(n);
    triggerHaptic('light');
    Promise.resolve(updateSettings({ dailyNewWordGoal: n }))
      .then(() => showToast(`Daily new-word goal set to ${n}`))
      .catch(() => {
        setDailyNewWordGoal(prev);
        showToast('Couldn’t save daily goal. Try again.');
      });
  };

  const handleExport = async (format) => {
    if (!uid || exporting) return;
    triggerHaptic('medium');
    setExporting(true);
    try {
      const res = await exportQuestionBankToExcel(uid, format);
      setDownloadMsg(`${res.count} questions saved as ${res.filename}`);
      setTimeout(() => setDownloadMsg(null), 4000);
    } catch (err) {
      showToast(err?.message || 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const handleConfirmReset = async (option) => {
    if (!uid || resetBusy) return;
    setResetBusy(true);
    try {
      if (option.target === 'insights') {
        await resetMistakeInsights(uid);
      } else {
        await resetCraftStats(uid, option.target);
      }
      setResetsDone(prev => new Set(prev).add(option.label));
      setActiveResetDrawer(null);
      triggerHaptic('error');
      showToast(`${option.label} reset`);
    } catch (err) {
      console.error('Reset failed:', err);
      showToast('Couldn’t reset. Please try again.');
    } finally {
      setResetBusy(false);
    }
  };

  const handleExportAllData = async () => {
    if (!uid || exportingAll) return;
    triggerHaptic('medium');
    setExportingAll(true);
    setExportAllMsg('');
    try {
      const res = await exportAllUserData(uid);
      if (res?.cancelled) return;
      const msg = res?.shared
        ? `Ready to share (${res.wordCount} words)`
        : `Saved ${res.filename} (${res.wordCount} words)`;
      setExportAllMsg(msg);
      showToast(msg);
    } catch (err) {
      console.error('Export all data failed:', err);
      showToast('Couldn’t export your data. Please try again.');
    } finally {
      setExportingAll(false);
    }
  };

  const handleOpenLegalLink = (path) => (e) => {
    if (!shouldInterceptLinkClick(e)) return;
    e.preventDefault();
    onOpenLegal(path);
  };

  const handleDeleteAccount = async () => {
    if (deleteBusy || deleteConfirmText.trim().toUpperCase() !== 'DELETE') return;
    if (!auth?.currentUser) {
      setDeleteError('Please sign in again before deleting your account.');
      return;
    }
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await reauthenticateWithPopup(auth.currentUser, provider);
      // Force ID token refresh so server callable sees the fresh auth_time.
      await auth.currentUser.getIdToken(true);
      await deleteMyAccount();
      triggerHaptic('error');
      await onAccountDeleted();
    } catch (err) {
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setDeleteError('Verification cancelled. Your account was not deleted.');
      } else if (code === 'auth/popup-blocked') {
        setDeleteError('Pop-up blocked. Allow pop-ups for Vocapp, or sign out and sign back in and try again within 5 minutes.');
      } else if (code === 'auth/user-mismatch') {
        setDeleteError('Please verify using the same Google account you are currently signed in with.');
      } else {
        setDeleteError(String(err?.message || 'Could not delete account. Please try again.').replace(/^Firebase:\s*/i, ''));
      }
      setDeleteBusy(false);
    }
  };

  const questionCount = questions.length >= QUESTION_BANK_LIMIT ? `${QUESTION_BANK_LIMIT}+` : String(questions.length);

  return (
    <div
      ref={containerRef}
      style={{
        minHeight: '100%',
        background: 'var(--bg)',
        color: 'var(--fg)',
        fontFamily: 'var(--sans)',
        paddingBottom: '80px',
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch'
      }}
    >
      <NavBar backLabel={backLabel} onBack={onBack} title="Settings" />

      <div style={{ maxWidth: '480px', margin: '0 auto' }}>
        {/* Large Title */}
        <div style={{ padding: '20px 20px 8px' }}>
          <h1 style={{ margin: 0, fontSize: '34px', fontWeight: 700, letterSpacing: '-0.025em' }}>
            Settings
          </h1>
        </div>

        {/* User Account Profile Group */}
        <div className="sgroup">
          <div className="set">
            <div style={{ justifyContent: 'flex-start', gap: '14px' }}>
              <span
                style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '24px',
                  background: 'var(--accbg)',
                  color: 'var(--acc2)',
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: '20px',
                  fontWeight: 600,
                  flex: 'none'
                }}
              >
                {initial}
              </span>
              <div className="tx">
                <b style={{ fontSize: '17px' }}>{displayName}</b>
                {currentUser?.email && <small>{currentUser.email}</small>}
              </div>
            </div>
          </div>
        </div>

        {/* Reminders Group */}
        <div className="sgroup">
          <span className="lab">Reminders</span>
          <div className="set">
            <div>
              <div className="tx">
                <span>Daily practice reminders</span>
                <small>Push notifications on this device</small>
              </div>
              <button
                className="sw"
                role="switch"
                aria-checked={pushReminders}
                aria-label="Daily practice reminders"
                aria-busy={pushBusy}
                disabled={pushBusy}
                onClick={handleTogglePush}
              />
            </div>
            {pushError && (
              <p className="note fadein" style={{ margin: '4px 0 0', color: 'var(--bad)' }}>
                {pushError}
              </p>
            )}

            <div
              className="col"
              aria-hidden={!pushReminders}
              style={{
                gap: '12px',
                opacity: pushReminders ? 1 : 0.4,
                pointerEvents: pushReminders ? 'auto' : 'none',
                transition: 'opacity 0.3s'
              }}
            >
              <span>When to remind me</span>
              <div className={`segc ${timingMode === 'custom' ? 'r' : ''}`}>
                <span className="th" />
                <button
                  disabled={!pushReminders}
                  tabIndex={pushReminders ? undefined : -1}
                  aria-pressed={timingMode === 'smart'}
                  onClick={() => handleTimingChange('smart')}
                >
                  Smart timing
                </button>
                <button
                  disabled={!pushReminders}
                  tabIndex={pushReminders ? undefined : -1}
                  aria-pressed={timingMode === 'custom'}
                  onClick={() => handleTimingChange('custom')}
                >
                  Set a time
                </button>
              </div>

              {timingMode === 'smart' ? (
                <p className="note fadein" style={{ margin: '4px 0 0' }}>
                  We remind you at the hour you usually practice.{' '}
                  {peakHour !== null
                    ? `Right now that's around ${formatHour(peakHour)}.`
                    : 'Until we learn your rhythm, that’s around 6 pm.'}
                </p>
              ) : (
                <label
                  className="fadein"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '15.5px',
                    marginTop: '4px'
                  }}
                >
                  <span>Time</span>
                  <input
                    type="time"
                    value={customTime}
                    disabled={!pushReminders}
                    tabIndex={pushReminders ? undefined : -1}
                    onChange={(e) => handleTimeInput(e.target.value)}
                    style={{
                      width: '130px',
                      height: '38px',
                      borderRadius: '10px',
                      background: 'var(--card2)',
                      border: '1px solid var(--line)',
                      color: 'var(--fg)',
                      padding: '0 10px',
                      fontSize: '15px'
                    }}
                    aria-label="Reminder time"
                  />
                </label>
              )}
            </div>
          </div>
        </div>

        {/* Sentence Difficulty Group */}
        <div className="sgroup">
          <span className="lab">Sentence difficulty</span>
          <div className="set">
            <div>
              <div className="tx">
                <span>Adjust automatically</span>
                <small>Steps up after 85%+ accuracy over 15 reviews; eases off below 55%.</small>
              </div>
              <button
                className="sw"
                role="switch"
                aria-checked={autoAdjust}
                aria-label="Adjust automatically"
                onClick={handleToggleAuto}
              />
            </div>
          </div>

          <div className="set" style={{ marginTop: '10px' }}>
            <ul className="lvls" role="radiogroup" aria-label="Sentence level">
              {LEVELS.map((l) => (
                <li key={l.n}>
                  <button
                    role="radio"
                    aria-checked={level === l.n}
                    onClick={() => handleSelectLevel(l.n)}
                  >
                    <span className="radio">
                      <i />
                    </span>
                    <div className="tx">
                      <b>
                        L{l.n} · {l.name} <span style={{ color: 'var(--fg3)', fontWeight: 500 }}>· {l.words}</span>
                      </b>
                      <small>{l.syntax}</small>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <p className="note">
            Sets the sentence length and complexity of your Practice drills.
          </p>
        </div>

        {/* Daily Queue Pace Group */}
        <div className="sgroup">
          <span className="lab">Daily new words</span>
          <div className="set">
            <div className="col" style={{ gap: '10px' }}>
              <span>New words per day from your queue</span>
              <div
                role="radiogroup"
                aria-label="Daily new words goal"
                style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}
              >
                {[1, 2, 3, 5].map((n) => {
                  const active = dailyNewWordGoal === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => handleSelectDailyGoal(n)}
                      style={{
                        height: '40px',
                        borderRadius: '12px',
                        background: active ? 'var(--accbg)' : 'var(--card2)',
                        border: active ? '1.5px solid var(--acc2)' : '1px solid var(--line)',
                        color: active ? 'var(--acc2)' : 'var(--fg2)',
                        fontSize: '15px',
                        fontWeight: active ? 700 : 500,
                        cursor: 'pointer',
                        fontFamily: 'inherit'
                      }}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <p className="note">
            Keeps your Today plan calm even when dozens of words are waiting in your queue.
          </p>
        </div>

        {/* Question Bank Group */}
        <div className="sgroup">
          <span className="lab">Your question bank</span>
          <div className="set">
            <div>
              <span>Questions stored</span>
              <b className="num">{questionsLoading ? '…' : questionCount}</b>
            </div>
            <div className="col" style={{ gap: '10px' }}>
              <div style={{ display: 'flex', gap: '8px' }}>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleExport('xls')}
                  disabled={exporting || questionsLoading || questions.length === 0}
                  style={{
                    flex: 1,
                    background: 'var(--card2)',
                    border: '1px solid var(--line)'
                  }}
                >
                  Export .xls
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleExport('csv')}
                  disabled={exporting || questionsLoading || questions.length === 0}
                  style={{
                    flex: 1,
                    background: 'var(--card2)',
                    border: '1px solid var(--line)'
                  }}
                >
                  Export .csv
                </Button>
              </div>

              {downloadMsg && (
                <span className="msg fadein">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  {downloadMsg}
                </span>
              )}
            </div>
          </div>

          {questions.length > 0 ? (
            <div className="set rq" style={{ marginTop: '10px' }}>
              {questions.slice(0, 3).map((q, i) => (
                <div key={q.id || i}>
                  <em>{q.word}</em>
                  <span>
                    {QUESTION_TYPE_LABELS[q.type] || q.domainName || q.type || 'Question'}
                    {q.result ? ` · ${q.result === 'correct' ? 'Correct' : 'Missed'}` : ''}
                  </span>
                </div>
              ))}
            </div>
          ) : (!questionsLoading && (
            <p className="note">Questions appear here as you complete reviews.</p>
          ))}
        </div>

        {/* Reset Progress Group */}
        <div className="sgroup">
          <span className="lab">Reset progress</span>
          <div className="set rs">
            {RESET_OPTIONS.map((option) => {
              const item = option.label;
              const isDone = resetsDone.has(item);
              const isOpen = activeResetDrawer === item;

              return (
                <div key={item} className="col">
                  <div className="rr">
                    <span>{item}</span>
                    <button
                      className={isDone ? 'dn' : ''}
                      onClick={() => {
                        if (isDone) return;
                        setActiveResetDrawer(isOpen ? null : item);
                        triggerHaptic('light');
                      }}
                    >
                      {isDone ? 'Reset done' : 'Reset'}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="fadein" style={{ paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg2)' }}>
                        Permanently reset {item}? This can't be undone.
                      </p>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setActiveResetDrawer(null)}
                          style={{ flex: 1, background: 'var(--card2)' }}
                        >
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => handleConfirmReset(option)}
                          disabled={resetBusy}
                          style={{ flex: 1 }}
                        >
                          {resetBusy ? 'Resetting…' : 'Reset'}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <p className="note">
            Your words and review schedule are never touched by these.
          </p>
        </div>

        {/* Privacy & Data Group */}
        <div className="sgroup">
          <span className="lab">Privacy &amp; data</span>
          <div className="set">
            <div className="col" style={{ gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', width: '100%' }}>
                <div className="tx">
                  <span>Download all my data</span>
                  <small>Words, profile, mistakes, anthology &amp; question bank (JSON)</small>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleExportAllData}
                  disabled={exportingAll || !uid}
                  style={{
                    width: 'auto',
                    flexShrink: 0,
                    background: 'var(--card2)',
                    border: '1px solid var(--line)'
                  }}
                >
                  {exportingAll ? 'Preparing…' : 'Export'}
                </Button>
              </div>
              {exportAllMsg && (
                <span className="msg fadein" style={{ fontSize: '12.5px', color: 'var(--ok)' }}>
                  {exportAllMsg}
                </span>
              )}
            </div>
            <a
              href={LEGAL_PATHS.privacy}
              onClick={handleOpenLegalLink(LEGAL_PATHS.privacy)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                minHeight: '44px',
                color: 'var(--fg)',
                textDecoration: 'none',
                fontSize: '15.5px'
              }}
            >
              <span>Privacy Policy</span>
              <span style={{ color: 'var(--mute)' }} aria-hidden="true">›</span>
            </a>
            <a
              href={LEGAL_PATHS.terms}
              onClick={handleOpenLegalLink(LEGAL_PATHS.terms)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                minHeight: '44px',
                color: 'var(--fg)',
                textDecoration: 'none',
                fontSize: '15.5px'
              }}
            >
              <span>Terms of Service</span>
              <span style={{ color: 'var(--mute)' }} aria-hidden="true">›</span>
            </a>
          </div>
          <p className="note">
            Device push tokens are redacted from exports. Admin-only report logs are excluded.
          </p>
        </div>

        {/* Sign Out Group */}
        <div className="sgroup" style={{ marginBottom: '16px' }}>
          {!isSignOutArmed ? (
            <Button
              variant="ghost"
              onClick={() => {
                triggerHaptic('medium');
                setIsSignOutArmed(true);
              }}
              style={{
                width: '100%',
                color: 'var(--bad)',
                background: 'var(--card)',
                border: '1px solid var(--line)'
              }}
            >
              Sign out
            </Button>
          ) : (
            <div
              className="fadein"
              style={{
                padding: '16px',
                borderRadius: '16px',
                background: 'var(--badbg)',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px'
              }}
            >
              <p style={{ margin: 0, fontSize: '15px', color: 'var(--bad)', fontWeight: 500 }}>
                Sign out of Vocapp on this device?
              </p>
              <div style={{ display: 'flex', gap: '8px' }}>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setIsSignOutArmed(false)}
                  style={{ flex: 1, background: 'var(--card)' }}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={onSignOut}
                  style={{ flex: 1 }}
                >
                  Sign out
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Danger Zone: Delete Account */}
        <div className="sgroup" style={{ marginBottom: '24px' }}>
          {!isDeleteOpen ? (
            <Button
              variant="ghost"
              onClick={() => {
                triggerHaptic('medium');
                setDeleteError('');
                setDeleteConfirmText('');
                setIsDeleteOpen(true);
              }}
              style={{
                width: '100%',
                color: 'var(--bad)',
                background: 'transparent',
                border: '1px solid rgba(255, 107, 107, 0.28)'
              }}
            >
              Delete account
            </Button>
          ) : (
            <div
              className="fadein"
              style={{
                padding: '16px',
                borderRadius: '16px',
                background: 'var(--badbg)',
                border: '1px solid rgba(255, 107, 107, 0.28)',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px'
              }}
            >
              <p style={{ margin: 0, fontSize: '14.5px', lineHeight: 1.45, color: 'var(--bad)', fontWeight: 500 }}>
                Permanently delete your account, all saved words, sentences, mistakes, anthology, question bank, and stats? This cannot be undone.
              </p>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px', color: 'var(--fg2)' }}>
                <span>Type <strong>DELETE</strong> to confirm</span>
                <input
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  disabled={deleteBusy}
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="DELETE"
                  aria-label="Type DELETE to confirm account deletion"
                  style={{
                    width: '100%',
                    height: '42px',
                    borderRadius: '10px',
                    background: 'var(--card)',
                    border: '1px solid var(--line)',
                    color: 'var(--fg)',
                    padding: '0 12px',
                    fontSize: '15px'
                  }}
                />
              </label>
              {deleteError && (
                <p role="alert" style={{ margin: 0, fontSize: '13px', color: 'var(--bad)' }}>
                  {deleteError}
                </p>
              )}
              <div style={{ display: 'flex', gap: '8px' }}>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={deleteBusy}
                  onClick={() => {
                    setIsDeleteOpen(false);
                    setDeleteConfirmText('');
                    setDeleteError('');
                  }}
                  style={{ flex: 1, background: 'var(--card)' }}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={deleteBusy || deleteConfirmText.trim().toUpperCase() !== 'DELETE'}
                  onClick={handleDeleteAccount}
                  style={{ flex: 1 }}
                >
                  {deleteBusy ? 'Deleting…' : 'Delete forever'}
                </Button>
              </div>
            </div>
          )}
        </div>

        <p className="foot" style={{ marginBottom: '16px', marginTop: '24px' }}>
          Vocapp
        </p>
      </div>
    </div>
  );
}

export default SettingsPage;
