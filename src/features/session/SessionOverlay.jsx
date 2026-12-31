import React, { useState, useEffect, useMemo, useRef } from 'react';
import { m, AnimatePresence, PresenceContext, useIsPresent } from 'framer-motion';
import { useWords, useData } from '../../data/DataProvider';
import {
  getDueWords,
  updateWordSRS,
  saveLearnedWord,
  saveWordSentenceAddon,
  stripDerivedWordFields,
  recordReviewResult,
  getUserEnglishLevel,
  getWordBankQuestions,
  updateQuestionBankResult,
  recordTodayProgress
} from '../../services/db';
import Recall from './steps/Recall';
import Write from './steps/Write';
import ComboWrite from './steps/ComboWrite';
import Done from './steps/Done';
import WordDetailPage from '../words/WordDetailPage';
import { getDueAddonForReview } from '../words/wordStatus';
import { pickSmartCombo } from './comboPairing';
import { useLayout } from '../../motion/useLayout';
import { buildLocalQuestion, shuffleArray, nextReviewLabel } from './reviewQuestion';
import { registerOpenSheet } from '../../ui/sheetState';
import { EASE, springs } from '../../motion/springs';

export function SessionOverlay({
  isOpen = false,
  mode = 'full', // 'full' | 'reviews' | 'practice-word' | 'weak' | 'combo-write' | 'stage-addon'
  targetWordData = null,
  weakWords = [],
  preselectedWords = [],
  targetSlot = null,
  writeMode = null, // optional override: 'activate' | 'full' | 'stage-addon'
  onClose = () => {},
  onGoToWords = () => {}
}) {
  const { currentUser, settings } = useData();
  const { allWords = [], dueWords = [], activeSavedWords, savedWords = [], loaded } = useWords() || {};
  const { isLaptop, isTablet } = useLayout();

  const [stepIdx, setStepIdx] = useState(0);
  const [results, setResults] = useState([]);
  const [activeWordDetail, setActiveWordDetail] = useState(null);
  // The review queue is snapshotted when the session opens so live Firestore
  // updates can't reshuffle it mid-session.
  const [queue, setQueue] = useState([]);
  const [queueLoading, setQueueLoading] = useState(true);
  const [question, setQuestion] = useState(null);
  const [writeDone, setWriteDone] = useState(0);
  const [writeFinished, setWriteFinished] = useState(false);
  const [inWeakRetry, setInWeakRetry] = useState(false);
  const [correctRecallWords, setCorrectRecallWords] = useState([]);

  // Seamless in-overlay continuations (Write 2 more now, Add next word, Combo next, Day 3/7 addon)
  const [activeModeOverride, setActiveModeOverride] = useState(null);
  const [activeTargetWordData, setActiveTargetWordData] = useState(null);
  const [activePreselectedWords, setActivePreselectedWords] = useState(null);
  const [activeStageAddon, setActiveStageAddon] = useState(null); // { wordData, slot }
  const [inWriteMoreNow, setInWriteMoreNow] = useState(false);
  const [runCounter, setRunCounter] = useState(0);
  const hasActivatedWordRef = useRef(false);
  const graduatedIdsRef = useRef(new Set());

  const bankIdRef = useRef(null);
  const [userLevel, setUserLevel] = useState(settings?.englishLevel || null);
  const userLevelRef = useRef(settings?.englishLevel || 1);

  const dueWordsRef = useRef(dueWords);
  dueWordsRef.current = dueWords;
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;

  const effectiveMode = activeModeOverride ?? mode;
  const effectiveTargetWordData = activeTargetWordData ?? targetWordData;
  const effectivePreselectedWords = activePreselectedWords ?? preselectedWords;
  const effectiveTargetSlot = activeStageAddon?.slot ?? targetSlot;
  const effectiveWriteMode = effectiveMode === 'stage-addon' || activeStageAddon
    ? 'stage-addon'
    : inWriteMoreNow
    ? 'full'
    : activeModeOverride
    ? 'activate'
    : (writeMode || 'activate');
  const effectiveInitialStep = inWriteMoreNow ? 2 : 1;
  const targetWord = effectiveTargetWordData?.word || '';

  const activeQueuePool = activeSavedWords ?? savedWords ?? [];
  const remainingQueueWords = useMemo(() => {
    const graduated = graduatedIdsRef.current;
    return activeQueuePool.filter(w => {
      const key = String(w?.word || '').toLowerCase().trim();
      return !graduated.has(w?.id) && !graduated.has(key);
    });
  }, [activeQueuePool, runCounter, results]);

  const resetForNextRun = ({
    nextMode,
    nextWordData = null,
    nextPreselected = [],
    nextStageAddon = null,
    nextWriteMoreNow = false
  }) => {
    setActiveModeOverride(nextMode);
    setActiveTargetWordData(nextWordData);
    setActivePreselectedWords(nextPreselected);
    setActiveStageAddon(nextStageAddon);
    setInWriteMoreNow(nextWriteMoreNow);
    hasActivatedWordRef.current = Boolean(nextStageAddon || nextWriteMoreNow);
    setQueue([]);
    setQueueLoading(false);
    setResults([]);
    setStepIdx(0);
    setWriteDone(0);
    setWriteFinished(false);
    setInWeakRetry(false);
    setCorrectRecallWords([]);
    setRunCounter(c => c + 1);
  };

  // AppShell remounts the overlay for every open, so each session starts
  // from fresh state and a closing one keeps its content while it animates out.
  useEffect(() => {
    if (!isOpen) return;

    const uid = currentUser?.uid;
    if (!uid) {
      setQueueLoading(false);
      return;
    }
    let cancelled = false;

    getUserEnglishLevel(uid).then(res => {
      if (res?.level) {
        userLevelRef.current = res.level;
        setUserLevel(res.level);
      }
    }).catch(() => {});

    if (mode === 'reviews' || mode === 'full') {
      if (loadedRef.current && Array.isArray(dueWordsRef.current)) {
        setQueue(shuffleArray(dueWordsRef.current));
        setQueueLoading(false);
      } else {
        setQueueLoading(true);
        getDueWords(uid)
          .then(due => { if (!cancelled) setQueue(shuffleArray(due)); })
          .catch(err => console.error(err))
          .finally(() => { if (!cancelled) setQueueLoading(false); });
      }
    } else if (mode === 'weak') {
      const wanted = new Set(weakWords.map(w => String(w?.word || w).toLowerCase()));
      setQueue(shuffleArray(allWords.filter(w => wanted.has((w.word || '').toLowerCase()))));
      setQueueLoading(false);
    } else {
      setQueueLoading(false);
    }

    return () => { cancelled = true; };
  }, [isOpen, mode, currentUser?.uid]);

  const steps = useMemo(() => {
    const list = queue.map(w => ({ kind: 'recall', wordData: w }));
    if (effectiveMode === 'combo-write' && !writeFinished) {
      list.push({ kind: 'combo-write' });
    } else if (
      (effectiveMode === 'practice-word' || effectiveMode === 'full' || effectiveMode === 'stage-addon') &&
      targetWord &&
      !writeFinished
    ) {
      list.push({ kind: 'write', wordData: effectiveTargetWordData });
    }
    list.push({ kind: 'done' });
    return list;
  }, [queue, effectiveMode, targetWord, effectiveTargetWordData, writeFinished]);

  const currentStep = steps[stepIdx] || { kind: 'done' };
  const currentRecallWord = currentStep.kind === 'recall' ? currentStep.wordData : null;

  // Build the flashcard exactly like the classic Review page: instant local
  // question, upgraded to the user's question-bank flashcard when one exists.
  useEffect(() => {
    bankIdRef.current = null;
    if (!currentRecallWord) {
      setQuestion(null);
      return;
    }
    const local = buildLocalQuestion(currentRecallWord);
    setQuestion(local);
    if (!currentUser?.uid) return;
    let cancelled = false;
    getWordBankQuestions(currentUser.uid, currentRecallWord.word)
      .then(existing => {
        const bank = (existing || []).find(q => q.type === 'flashcard');
        if (bank && !cancelled) {
          bankIdRef.current = bank.id || null;
          setQuestion({ ...local, ...bank, type: 'flashcard' });
        }
      })
      .catch(err => console.warn('Question bank lookup failed:', err));
    return () => { cancelled = true; };
  }, [currentRecallWord?.id, currentRecallWord?.word, currentUser?.uid]);

  // While open, the session owns Escape (and hides app chrome below it)
  useEffect(() => {
    if (!isOpen) return;
    return registerOpenSheet();
  }, [isOpen]);

  // Escape closes the word detail opened from Write first, then the session
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (activeWordDetail) setActiveWordDetail(null);
      else onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, activeWordDetail]);

  const writeStepWeight = useMemo(() => {
    if (effectiveWriteMode === 'stage-addon' || effectiveWriteMode === 'activate') return 1;
    return effectiveInitialStep === 2 ? 2 : 3;
  }, [effectiveWriteMode, effectiveInitialStep]);

  // Calculate session weights
  const totalWeight = useMemo(() => {
    return steps.reduce((acc, s) => {
      if (s.kind === 'recall') return acc + 1;
      if (s.kind === 'combo-write') return acc + 1;
      if (s.kind === 'write') return acc + writeStepWeight;
      return acc;
    }, 0);
  }, [steps, writeStepWeight]);

  const completedWeight = useMemo(() => {
    const base = steps.slice(0, stepIdx).reduce((acc, s) => {
      if (s.kind === 'recall') return acc + 1;
      if (s.kind === 'combo-write') return acc + 1;
      if (s.kind === 'write') return acc + writeStepWeight;
      return acc;
    }, 0);
    return base + (currentStep.kind === 'write' || currentStep.kind === 'combo-write' ? writeDone : 0);
  }, [steps, stepIdx, currentStep.kind, writeDone, writeStepWeight]);

  // Grading persists in the background, exactly like the classic Review page.
  const handleRecallGrade = (isCorrect, meta = {}) => {
    const wordItem = currentRecallWord;
    if (!wordItem) return;
    setResults(prev => [...prev, {
      kind: 'recall',
      id: wordItem.id,
      word: wordItem.word,
      definition: wordItem.definition || '',
      interval: wordItem.interval || 1,
      ok: isCorrect
    }]);

    if (isCorrect) {
      setCorrectRecallWords(prev => [...prev, wordItem]);
    }

    const uid = currentUser?.uid;
    if (!uid || !wordItem.id || inWeakRetry) return;
    updateWordSRS(uid, wordItem.id, isCorrect, wordItem.interval, { usedHint: Boolean(meta?.usedHint) }).catch(err => {
      console.warn('Background updateWordSRS deferred:', err);
    });
    recordReviewResult(uid, isCorrect, userLevelRef.current).catch(err => {
      console.warn('Background recordReviewResult deferred:', err);
    });
    recordTodayProgress(uid, 'review');
    if (bankIdRef.current) {
      updateQuestionBankResult(uid, bankIdRef.current, isCorrect).catch(err => {
        console.warn('updateQuestionBankResult error:', err);
      });
    }
  };

  const handleRecallNext = () => setStepIdx(prev => prev + 1);

  const handleWriteComplete = async (sentencePatch = {}) => {
    const isAddonFlow = Boolean(
      activeStageAddon ||
      inWriteMoreNow ||
      effectiveMode === 'stage-addon' ||
      hasActivatedWordRef.current
    );
    let savedOk = true;

    if (currentUser?.uid && effectiveTargetWordData?.word) {
      if (isAddonFlow) {
        try {
          await saveWordSentenceAddon(
            currentUser.uid,
            effectiveTargetWordData.id || effectiveTargetWordData.word,
            sentencePatch
          );
          setActiveTargetWordData(prev => ({ ...(prev || effectiveTargetWordData), ...sentencePatch }));
        } catch (err) {
          savedOk = false;
          console.error('Failed to save sentence addon', err);
        }
      } else {
        const wordToSave = { ...stripDerivedWordFields(effectiveTargetWordData), ...sentencePatch };
        try {
          await saveLearnedWord(currentUser.uid, wordToSave);
          recordTodayProgress(currentUser.uid, 'word', 1);
          hasActivatedWordRef.current = true;
          if (effectiveTargetWordData.id) graduatedIdsRef.current.add(effectiveTargetWordData.id);
          graduatedIdsRef.current.add(String(effectiveTargetWordData.word).toLowerCase().trim());
          setActiveTargetWordData(prev => ({ ...(prev || effectiveTargetWordData), ...sentencePatch, status: 'learned' }));
        } catch (err) {
          savedOk = false;
          console.error('Failed to save learned word', err);
        }
      }
    }

    setResults(prev => [
      ...prev,
      isAddonFlow
        ? {
            kind: 'addon',
            word: targetWord,
            slot: activeStageAddon?.slot || effectiveTargetSlot || null,
            sentencesWritten: Object.keys(sentencePatch || {}).length,
            ok: savedOk
          }
        : {
            kind: 'write',
            word: targetWord,
            sentencesWritten: Object.keys(sentencePatch || {}).length,
            ok: savedOk
          }
    ]);
    setWriteDone(0);
    setStepIdx(prev => prev + 1);
  };

  const handleComboComplete = ({ addedWords = [], addedIds = [], keptInQueueCount = 0, ok = true }) => {
    if (ok) {
      for (const id of addedIds) {
        if (id) graduatedIdsRef.current.add(id);
      }
      for (const w of addedWords) {
        const key = String(w || '').toLowerCase().trim();
        if (key) graduatedIdsRef.current.add(key);
      }
    }
    setResults(prev => [...prev, { kind: 'combo', addedWords, keptInQueueCount, ok }]);
    setWriteDone(0);
    setStepIdx(prev => prev + 1);
  };

  const handleReviewWeak = () => {
    const missedIds = new Set(results.filter(r => r.kind === 'recall' && !r.ok).map(r => r.id || r.word));
    const pool = allWords.length > 0 ? allWords : queue;
    const weak = pool.filter(w => missedIds.has(w.id) || missedIds.has(w.word));
    if (weak.length === 0) return;
    setInWeakRetry(true);
    setWriteFinished(true);
    setWriteDone(0);
    setQueue(shuffleArray(weak));
    setResults([]);
    setStepIdx(0);
  };

  const nextAddonOffer = useMemo(() => {
    if (effectiveMode !== 'reviews' && effectiveMode !== 'full') return null;
    for (const w of correctRecallWords) {
      const slot = getDueAddonForReview(w);
      if (slot) return { wordData: w, slot };
    }
    return null;
  }, [effectiveMode, correctRecallWords]);

  const comboResult = results.find(r => r.kind === 'combo');
  const isAddonResult = results.some(r => r.kind === 'addon');
  const isActivateWriteOnly = !isAddonResult && !inWriteMoreNow && effectiveWriteMode === 'activate' && results.some(r => r.kind === 'write' && r.ok !== false);

  const modeTitle = effectiveMode === 'reviews'
    ? 'Reviews only'
    : effectiveMode === 'practice-word'
    ? (inWriteMoreNow ? 'Write 2 more' : 'Practice word')
    : effectiveMode === 'combo-write'
    ? 'Combo write'
    : effectiveMode === 'stage-addon'
    ? 'Add sentence'
    : effectiveMode === 'weak'
    ? 'Weak words'
    : 'Today’s session';

  const renderSessionContent = () => (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Top Header Chrome */}
      <header
        style={{
          padding: isLaptop ? '16px 20px 12px' : 'calc(var(--sb, 0px) + 12px) 16px 12px',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          background: 'rgba(6, 6, 7, 0.97)',
          borderBottom: '0.5px solid var(--line)',
          zIndex: 10
        }}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="End session"
          style={{
            width: '36px',
            height: '36px',
            borderRadius: '18px',
            background: 'var(--card2)',
            border: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--fg)',
            cursor: 'pointer',
            flex: 'none'
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>

        {/* Segmented Progress Track (falls back to continuous bar for large queues) */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            gap: '4px',
            height: '4px'
          }}
          role="progressbar"
          aria-valuemax={totalWeight}
          aria-valuenow={completedWeight}
        >
          {totalWeight > 24 ? (
            <div
              style={{
                flex: 1,
                borderRadius: '2px',
                background: 'rgba(255, 255, 255, 0.12)',
                overflow: 'hidden'
              }}
            >
              <div
                style={{
                  height: '100%',
                  width: `${Math.min(100, (completedWeight / Math.max(1, totalWeight)) * 100)}%`,
                  borderRadius: '2px',
                  background: 'var(--acc2)',
                  transition: 'width 0.3s ease'
                }}
              />
            </div>
          ) : (
            Array.from({ length: totalWeight }).map((_, idx) => (
              <div
                key={idx}
                style={{
                  flex: 1,
                  borderRadius: '2px',
                  background: idx < completedWeight
                    ? 'var(--acc2)'
                    : idx === completedWeight
                    ? 'var(--acc)'
                    : 'rgba(255, 255, 255, 0.12)',
                  transition: 'background 0.3s'
                }}
              />
            ))
          )}
        </div>

        {/* Counter */}
        <span
          className="num"
          style={{
            fontSize: '13.5px',
            color: 'var(--fg3)',
            fontWeight: 600,
            minWidth: '38px',
            textAlign: 'right'
          }}
        >
          {completedWeight}/{totalWeight}
        </span>
      </header>

      {/* Mode Sub-header */}
      <div
        style={{
          padding: '8px 20px',
          fontSize: '12px',
          fontWeight: 600,
          color: 'var(--acc2)',
          textTransform: 'uppercase',
          letterSpacing: '0.04em'
        }}
      >
        {modeTitle}
      </div>

      {/* Active Stage Body */}
      <main
        style={{
          flex: 1,
          minHeight: 0,
          overscrollBehavior: 'contain',
          overflowY: 'auto',
          WebkitOverflowScrolling: 'touch',
          display: 'flex',
          flexDirection: 'column'
        }}
      >
        {queueLoading ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <span className="spin" aria-label="Loading reviews" />
          </div>
        ) : (
        <>
          {currentStep.kind === 'recall' && (
            <div
              key={`recall-${runCounter}-${stepIdx}`}
              className="step-enter"
              style={{ flex: '1 0 auto', display: 'flex', flexDirection: 'column' }}
            >
              <Recall
                key={currentStep.wordData?.id || stepIdx}
                wordData={currentStep.wordData}
                question={(question?.word || '').toLowerCase() === (currentStep.wordData?.word || '').toLowerCase()
                  ? question
                  : buildLocalQuestion(currentStep.wordData)}
                reviewIndex={steps.slice(0, stepIdx + 1).filter(s => s.kind === 'recall').length}
                totalReviews={steps.filter(s => s.kind === 'recall').length}
                onGrade={handleRecallGrade}
                onNext={handleRecallNext}
              />
            </div>
          )}

          {currentStep.kind === 'write' && (
            <div
              key={`write-${runCounter}-${stepIdx}`}
              className="step-enter"
              style={{ flex: '1 0 auto', display: 'flex', flexDirection: 'column' }}
            >
              <Write
                wordData={currentStep.wordData}
                userLevel={userLevel}
                writeMode={effectiveWriteMode}
                initialStep={effectiveInitialStep}
                targetSlot={effectiveTargetSlot}
                onComplete={handleWriteComplete}
                onProgress={setWriteDone}
                onOpenDetails={() => setActiveWordDetail(allWords.find(item => item.word === targetWord.toLowerCase()) || effectiveTargetWordData)}
              />
            </div>
          )}

          {currentStep.kind === 'combo-write' && (
            <div
              key={`combo-${runCounter}-${stepIdx}`}
              className="step-enter"
              style={{ flex: '1 0 auto', display: 'flex', flexDirection: 'column' }}
            >
              <ComboWrite
                availableWords={remainingQueueWords}
                preselectedWords={effectivePreselectedWords}
                userLevel={userLevel || 1}
                graduatedIdsRef={graduatedIdsRef}
                onComplete={handleComboComplete}
                onProgress={setWriteDone}
              />
            </div>
          )}

          {currentStep.kind === 'done' && (
            <div
              key={`done-${runCounter}`}
              className="step-enter"
              style={{ flex: '1 0 auto', display: 'flex', flexDirection: 'column' }}
            >
              <Done
                results={results}
                mode={effectiveMode}
                targetWord={targetWord}
                nextReview={nextReviewLabel(allWords)}
                addedWords={comboResult?.addedWords || []}
                keptInQueueCount={comboResult?.keptInQueueCount || 0}
                isStageAddon={isAddonResult}
                canWriteMoreNow={isActivateWriteOnly && Boolean(effectiveTargetWordData)}
                nextAddonOffer={nextAddonOffer}
                remainingQueueWords={remainingQueueWords}
                onClose={onClose}
                onReviewWeak={handleReviewWeak}
                onWriteMoreNow={() => {
                  if (!effectiveTargetWordData) return;
                  resetForNextRun({
                    nextMode: 'practice-word',
                    nextWordData: effectiveTargetWordData,
                    nextWriteMoreNow: true
                  });
                }}
                onAddAddonSentence={(offer) => {
                  if (!offer?.wordData || !offer?.slot) return;
                  resetForNextRun({
                    nextMode: 'stage-addon',
                    nextWordData: offer.wordData,
                    nextStageAddon: offer
                  });
                }}
                onAddNextWord={() => {
                  const next = remainingQueueWords[0];
                  if (!next) return;
                  resetForNextRun({
                    nextMode: 'practice-word',
                    nextWordData: next
                  });
                }}
                onComboNext={() => {
                  const picks = pickSmartCombo(remainingQueueWords, 3);
                  if (picks.length < 2) return;
                  resetForNextRun({
                    nextMode: 'combo-write',
                    nextPreselected: picks
                  });
                }}
                onGoToWords={() => {
                  onClose();
                  onGoToWords();
                }}
              />
            </div>
          )}
        </>
        )}
      </main>

      {/* Embedded Word Detail Sub-Sheet if opened from Write */}
      <AnimatePresence>
        {activeWordDetail && (
          <m.div
            key="word-detail"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={springs.content}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 90,
              background: 'var(--bg)',
              overflowY: 'auto',
              overscrollBehavior: 'contain',
              WebkitOverflowScrolling: 'touch'
            }}
          >
            <WordDetailPage
              word={activeWordDetail}
              backLabel="Writing"
              onBack={() => setActiveWordDetail(null)}
            />
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <SessionDialogFrame
          key="session"
          isLaptop={isLaptop}
          isTablet={isTablet}
          showRecallShortcuts={currentStep.kind === 'recall'}
        >
          {renderSessionContent()}
        </SessionDialogFrame>
      )}
    </AnimatePresence>
  );
}

/**
 * Outer animated dialog shell for SessionOverlay.
 * Reads `useIsPresent()` (without registering) to drop pointer-events on the
 * first frame of exit, and resets `PresenceContext` for inner step content so
 * Recall's dynamic `drag` never leaks orphaned IDs into the outer AnimatePresence.
 */
function SessionDialogFrame({ isLaptop, isTablet, showRecallShortcuts = true, children }) {
  const isPresent = useIsPresent();
  const pointerEvents = isPresent ? 'auto' : 'none';

  if (isLaptop) {
    return (
      <m.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.24, ease: EASE }}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 80,
          pointerEvents,
          background: 'rgba(0, 0, 0, 0.72)',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '32px',
          padding: '24px'
        }}
        role="dialog"
        aria-label="Session"
      >
        {/* Centered Session Panel 640px wide */}
        <m.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.97 }}
          transition={{ duration: 0.28, ease: EASE }}
          style={{
            width: '640px',
            height: 'min(760px, 90vh)',
            background: 'var(--stage)',
            borderRadius: '24px',
            border: '1px solid var(--line)',
            boxShadow: '0 24px 60px rgba(0, 0, 0, 0.7)',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column'
          }}
        >
          <PresenceContext.Provider value={null}>
            {children}
          </PresenceContext.Provider>
        </m.div>

        {/* Laptop Keyboard Shortcuts Card Beside (flashcard recall only) */}
        {showRecallShortcuts && (
        <aside
          style={{
            width: '200px',
            background: 'rgba(22, 22, 24, 0.8)',
            border: '1px solid var(--line)',
            borderRadius: '16px',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            color: 'var(--fg2)',
            fontSize: '13px'
          }}
        >
          <div style={{ fontWeight: 600, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--mute)' }}>
            Shortcuts
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Flip card</span>
            <span style={{ padding: '2px 6px', background: 'var(--card2)', border: '1px solid var(--line)', borderRadius: '4px', fontSize: '11px' }}>Space</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Didn't know</span>
            <span style={{ padding: '2px 6px', background: 'var(--card2)', border: '1px solid var(--line)', borderRadius: '4px', fontSize: '11px' }}>1</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Knew it</span>
            <span style={{ padding: '2px 6px', background: 'var(--card2)', border: '1px solid var(--line)', borderRadius: '4px', fontSize: '11px' }}>2</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>End session</span>
            <span style={{ padding: '2px 6px', background: 'var(--card2)', border: '1px solid var(--line)', borderRadius: '4px', fontSize: '11px' }}>Esc</span>
          </div>
        </aside>
        )}
      </m.div>
    );
  }

  return (
    <m.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 24, transition: { duration: 0.22, ease: EASE } }}
      transition={{ duration: 0.32, ease: EASE }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        pointerEvents,
        background: 'var(--stage)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden'
      }}
      role="dialog"
      aria-label="Session"
    >
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          width: '100%',
          maxWidth: isTablet ? '560px' : '100%',
          margin: '0 auto'
        }}
      >
        <PresenceContext.Provider value={null}>
          {children}
        </PresenceContext.Provider>
      </div>
    </m.div>
  );
}

export default SessionOverlay;
