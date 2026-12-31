import React, { useState, useEffect, useRef, useMemo } from 'react';
import Button from '../../../ui/Button';
import { triggerHaptic } from '../../../motion/haptics';
import { evaluateComboSentence, generateComboPrompt } from '../../../services/ai';
import {
  getUserMistakePatterns,
  savePracticeResult,
  saveComboLearnedWords,
  recordTodayProgress
} from '../../../services/db';
import { useData } from '../../../data/DataProvider';
import { matchesTargetWord } from '../../practice/craft';
import { pickSmartCombo, suggestComboGroups, DOMAIN_LABELS } from '../comboPairing';
import { showToast } from '../../../ui/Toast';

const panel = (bg, border) => ({
  padding: '12px 14px',
  borderRadius: '14px',
  background: bg,
  border: `1px solid ${border}`,
  display: 'flex',
  flexDirection: 'column',
  gap: '6px'
});
const label = (color) => ({
  fontSize: '11.5px',
  fontWeight: 600,
  color,
  textTransform: 'uppercase',
  letterSpacing: '0.04em'
});
const body = { margin: 0, fontSize: '14.5px', color: 'var(--fg2)', lineHeight: 1.45 };

const getWordKey = (w) => String(w?.word || '').toLowerCase().trim();

export function ComboWrite({
  availableWords = [],
  preselectedWords = [],
  userLevel = 1,
  graduatedIdsRef = null,
  onComplete = () => {},
  onProgress = () => {}
}) {
  const { currentUser } = useData();

  // Snapshot the candidate pool once on mount so Firestore updates can't
  // reshuffle choices mid-sentence.
  const [pool] = useState(() => {
    const graduatedSnapshot = graduatedIdsRef?.current;
    const seen = new Set();
    const list = [];
    const source = [...(preselectedWords || []), ...(availableWords || [])];
    for (const item of source) {
      const key = getWordKey(item);
      if (!key || seen.has(key)) continue;
      if (graduatedSnapshot && (graduatedSnapshot.has(item.id) || graduatedSnapshot.has(key))) continue;
      seen.add(key);
      list.push(item);
    }
    return list;
  });

  const hasValidPreselect = Array.isArray(preselectedWords) && preselectedWords.length >= 2;
  const initialSelectedKeys = useMemo(() => {
    const seed = hasValidPreselect ? preselectedWords.slice(0, 3) : pickSmartCombo(pool, 3);
    return seed.map(getWordKey).filter(Boolean);
  }, [hasValidPreselect, pool, preselectedWords]);

  const suggestedGroups = useMemo(() => suggestComboGroups(pool, 3), [pool]);

  const [phase, setPhase] = useState(hasValidPreselect ? 'compose' : 'picker'); // 'picker' | 'compose'
  const [selectedKeys, setSelectedKeys] = useState(initialSelectedKeys);
  const [input, setInput] = useState('');
  const [grading, setGrading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [inlineError, setInlineError] = useState('');
  const [evalResult, setEvalResult] = useState(null);
  const [evalSentence, setEvalSentence] = useState('');
  const [isRevision, setIsRevision] = useState(false);
  const [showModel, setShowModel] = useState(false);
  const [mistakePatterns, setMistakePatterns] = useState('');
  const [comboPromptState, setComboPromptState] = useState({ key: '', data: null, loading: false });
  const promptCacheRef = useRef(new Map());
  const activeSlipPromiseRef = useRef(null);

  useEffect(() => {
    if (currentUser?.uid) {
      getUserMistakePatterns(currentUser.uid).then(setMistakePatterns).catch(() => {});
    }
  }, [currentUser?.uid]);

  const selectedWords = useMemo(() => {
    const byKey = new Map(pool.map(w => [getWordKey(w), w]));
    return selectedKeys.map(k => byKey.get(k)).filter(Boolean);
  }, [pool, selectedKeys]);

  const comboKey = useMemo(
    () => selectedWords.map(getWordKey).sort().join('||'),
    [selectedWords]
  );

  // Fetch a plain-English rewrite prompt whenever entering compose for a combo.
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  useEffect(() => {
    if (phase !== 'compose' || selectedWords.length < 2 || !comboKey || isOffline || !currentUser?.uid) {
      return;
    }
    const cached = promptCacheRef.current.get(comboKey);
    if (cached) {
      setComboPromptState({ key: comboKey, data: cached, loading: false });
      return;
    }
    let cancelled = false;
    setComboPromptState({ key: comboKey, data: null, loading: true });
    const payload = selectedWords.map(w => ({ word: w.word, definition: w.definition || '' }));
    generateComboPrompt(payload, userLevel)
      .then((res) => {
        if (cancelled) return;
        const clean = {
          promptSentence: typeof res?.promptSentence === 'string' ? res.promptSentence.trim() : '',
          setting: typeof res?.setting === 'string' ? res.setting.trim() : '',
          canCombineNaturally: res?.canCombineNaturally !== false
        };
        if (clean.promptSentence) {
          promptCacheRef.current.set(comboKey, clean);
        }
        setComboPromptState({ key: comboKey, data: clean, loading: false });
      })
      .catch(() => {
        if (!cancelled) {
          setComboPromptState({ key: comboKey, data: null, loading: false });
        }
      });
    return () => { cancelled = true; };
  }, [phase, comboKey, selectedWords, userLevel, isOffline, currentUser?.uid]);

  const activePrompt = comboPromptState.key === comboKey ? comboPromptState.data : null;
  const promptLoading = phase === 'compose' && !isOffline && comboPromptState.key === comboKey && comboPromptState.loading;

  const toggleKey = (key) => {
    setSelectedKeys(prev => {
      if (prev.includes(key)) {
        return prev.filter(k => k !== key);
      }
      if (prev.length >= 3) return prev;
      return [...prev, key];
    });
  };

  const matchedStatus = useMemo(
    () => selectedWords.map(w => ({ word: w, matched: matchesTargetWord(w.word, input) })),
    [selectedWords, input]
  );
  const matchedCount = matchedStatus.filter(x => x.matched).length;
  const wordCount = input.trim() ? input.trim().split(/\s+/).filter(Boolean).length : 0;

  const commitWordsAndFinish = async (entries, sentenceText) => {
    if (!currentUser?.uid || !entries.length) return;
    setSaving(true);
    try {
      await saveComboLearnedWords(currentUser.uid, entries, sentenceText);
      recordTodayProgress(currentUser.uid, 'word', entries.length);
      if (graduatedIdsRef?.current) {
        for (const e of entries) {
          if (e.id) graduatedIdsRef.current.add(e.id);
          const key = getWordKey(e);
          if (key) graduatedIdsRef.current.add(key);
        }
      }
      triggerHaptic('success');
      onProgress(1);
      onComplete({
        addedWords: entries.map(e => e.word),
        addedIds: entries.map(e => e.id || getWordKey(e)),
        keptInQueueCount: Math.max(0, selectedWords.length - entries.length),
        ok: true
      });
    } catch (err) {
      console.error('Failed to save combo words:', err);
      showToast('Couldn’t save your words. Check your connection and try again.');
      onComplete({
        addedWords: [],
        addedIds: [],
        keptInQueueCount: selectedWords.length,
        ok: false
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async () => {
    const trimmed = input.trim();
    if (!trimmed || grading || saving) return;
    setInlineError('');

    if (wordCount < 5) {
      triggerHaptic('error');
      setInlineError('Write a complete sentence (at least 5 words) that connects your words naturally.');
      return;
    }
    if (matchedCount < 2) {
      triggerHaptic('error');
      setInlineError('Include at least 2 of your selected words in your sentence.');
      return;
    }

    setGrading(true);
    const diagnosedHabit = isRevision ? (evalResult?.habitKey || '') : '';
    try {
      const payload = selectedWords.map(w => ({ word: w.word, definition: w.definition || '' }));
      const ev = await evaluateComboSentence(
        payload,
        trimmed,
        mistakePatterns,
        userLevel,
        isRevision,
        diagnosedHabit
      );

      const wordEvals = Array.isArray(ev?.wordEvaluations) ? ev.wordEvaluations : [];
      const failedPresent = wordEvals.filter(we => we.present && !we.isValid);
      const isIncomplete = Array.isArray(ev?.errorTags) && ev.errorTags.some(t => String(t || '').toLowerCase() === 'incomplete');
      const hasRealSlip = !ev?.sentenceIsNatural || failedPresent.length > 0;

      // Log writing slip ONCE per combo attempt when there's a real grammatical or usage flaw.
      if (hasRealSlip && !isIncomplete && !activeSlipPromiseRef.current && currentUser?.uid) {
        const attributedWord = failedPresent[0]?.word || selectedWords[0]?.word || '';
        activeSlipPromiseRef.current = savePracticeResult(currentUser.uid, false, ev?.errorTags || [], {
          word: attributedWord,
          originalSentence: trimmed,
          reframedSentence: ev?.reframedSentence || '',
          structuralDiagnosis: ev?.structuralDiagnosis || '',
          habitAlert: ev?.habitAlert || '',
          ruleOfThumb: ev?.ruleOfThumb || '',
          coachHint: ev?.coachHint || '',
          habitKey: ev?.habitKey || 'other',
          isRevisionAttempt: false,
          isRevisionSuccess: false
        }).catch(err => {
          console.warn('Could not log combo practice result:', err);
          return null;
        });
      } else if (isRevision && ev?.isClean && activeSlipPromiseRef.current && currentUser?.uid) {
        const pendingSlipPromise = activeSlipPromiseRef.current;
        (async () => {
          const resolvedMistakeId = await pendingSlipPromise;
          await savePracticeResult(currentUser.uid, true, [], {
            word: selectedWords[0]?.word || '',
            originalSentence: trimmed,
            reframedSentence: ev?.reframedSentence || '',
            habitKey: diagnosedHabit || 'other',
            isRevisionAttempt: true,
            isRevisionSuccess: Boolean(ev?.isRevisionSuccess),
            resolvedMistakeId
          });
        })().catch(err => console.warn('Could not log combo revision result:', err));
      }

      if (ev?.isClean && ev?.allWordsValid) {
        setEvalResult(ev);
        setEvalSentence(trimmed);
        await commitWordsAndFinish(selectedWords, trimmed);
        return;
      }

      triggerHaptic('error');
      setEvalResult(ev);
      setEvalSentence(trimmed);
      setShowModel(false);
    } catch (err) {
      console.error('Combo evaluation failed:', err);
      setInlineError(err?.message || 'Could not evaluate your sentence right now. Please try again.');
    } finally {
      setGrading(false);
    }
  };

  if (pool.length < 2) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          maxWidth: '480px',
          width: '100%',
          margin: '0 auto',
          padding: '24px 20px',
          color: 'var(--fg)',
          textAlign: 'center'
        }}
      >
        <h2 className="serif" style={{ margin: 0, fontSize: '26px', fontWeight: 400 }}>
          Need at least 2 queued words
        </h2>
        <p style={{ ...body, color: 'var(--fg3)' }}>
          Combo write weaves 2–3 saved words into one sentence. Save another word or practice one at a time.
        </p>
        <Button
          variant="grey"
          onClick={() => onComplete({ addedWords: [], addedIds: [], keptInQueueCount: 0, ok: false })}
        >
          Back
        </Button>
      </div>
    );
  }

  if (phase === 'picker') {
    const validCount = selectedKeys.length >= 2 && selectedKeys.length <= 3;
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          maxWidth: '480px',
          width: '100%',
          margin: '0 auto',
          padding: '16px 16px 24px',
          color: 'var(--fg)',
          flex: 1
        }}
      >
        <div>
          <span style={label('var(--acc2)')}>Combo write</span>
          <h2 className="serif" style={{ margin: '4px 0 6px', fontSize: '28px', fontWeight: 400, lineHeight: 1.15 }}>
            Pick 2 or 3 words that fit together
          </h2>
          <p style={{ ...body, color: 'var(--fg3)' }}>
            We’ll suggest a natural pair and give you a plain-English sentence to rewrite.
          </p>
        </div>

        {/* Smart Pair Suggestions */}
        {suggestedGroups.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <span style={label('var(--mute)')}>Smart pairings</span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {suggestedGroups.map((group, idx) => {
                const keys = group.words.map(getWordKey);
                const isSelected = keys.length === selectedKeys.length && keys.every(k => selectedKeys.includes(k));
                const domainText = group.sharedDomain ? DOMAIN_LABELS[group.sharedDomain] : 'Compatible mix';
                return (
                  <button
                    key={keys.join('|') || idx}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setSelectedKeys(keys);
                    }}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '12px',
                      background: isSelected ? 'var(--accbg)' : 'var(--card)',
                      border: isSelected ? '1px solid rgba(124, 136, 255, 0.5)' : '1px solid var(--line)',
                      color: 'var(--fg)',
                      fontSize: '13.5px',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                      textAlign: 'left'
                    }}
                  >
                    <span className="serif" style={{ fontStyle: 'italic', fontSize: '15.5px' }}>
                      {group.words.map(w => w.word).join(' · ')}
                    </span>
                    <span style={{ fontSize: '11.5px', color: isSelected ? 'var(--acc2)' : 'var(--mute)', fontWeight: 600, flex: 'none' }}>
                      {domainText}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto' }}>
          {pool.map((w) => {
            const key = getWordKey(w);
            const active = selectedKeys.includes(key);
            const disabled = !active && selectedKeys.length >= 3;
            return (
              <button
                key={key}
                type="button"
                disabled={disabled}
                onClick={() => toggleKey(key)}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '12px',
                  width: '100%',
                  textAlign: 'left',
                  padding: '12px 14px',
                  borderRadius: '14px',
                  background: active ? 'var(--accbg)' : 'var(--card2)',
                  border: active ? '1.5px solid var(--acc2)' : '1px solid var(--line)',
                  opacity: disabled ? 0.45 : 1,
                  cursor: disabled ? 'default' : 'pointer',
                  fontFamily: 'inherit',
                  color: 'var(--fg)'
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: '20px',
                    height: '20px',
                    borderRadius: '10px',
                    marginTop: '2px',
                    flex: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '12px',
                    fontWeight: 700,
                    background: active ? 'var(--acc)' : 'transparent',
                    border: active ? 'none' : '1.5px solid var(--mute)',
                    color: active ? '#060607' : 'transparent'
                  }}
                >
                  ✓
                </span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="serif" style={{ fontSize: '18px', fontWeight: 500, color: 'var(--fg)' }}>
                    {w.word}
                  </div>
                  {w.definition && (
                    <div style={{ fontSize: '13px', color: 'var(--fg3)', lineHeight: 1.35, marginTop: '2px' }}>
                      {w.definition}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <div style={{ marginTop: 'auto', paddingTop: '8px' }}>
          <Button
            variant={validCount ? 'pri' : 'off'}
            disabled={!validCount}
            onClick={() => {
              triggerHaptic('light');
              setPhase('compose');
            }}
          >
            {validCount ? `Start Combo Write (${selectedKeys.length} words)` : 'Select 2–3 words'}
          </Button>
        </div>
      </div>
    );
  }

  const evalByKey = new Map(
    (Array.isArray(evalResult?.wordEvaluations) ? evalResult.wordEvaluations : []).map(we => [getWordKey(we), we])
  );
  const passingEntries = evalResult?.sentenceIsNatural
    ? selectedWords.filter(w => {
        const we = evalByKey.get(getWordKey(w));
        return Boolean(we?.present && we?.isValid);
      })
    : [];
  const canSavePassing = Boolean(evalResult && evalResult.sentenceIsNatural && passingEntries.length >= 1);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        width: '100%',
        maxWidth: '480px',
        margin: '0 auto',
        padding: '12px 16px 24px',
        color: 'var(--fg)'
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: '13px',
          color: 'var(--mute)',
          fontWeight: 500
        }}
      >
        <span>Combo write · {selectedWords.length} words</span>
        {!evalResult && !grading && !saving && pool.length >= 2 && (
          <button
            type="button"
            onClick={() => setPhase('picker')}
            style={{
              color: 'var(--acc2)',
              fontSize: '13px',
              fontWeight: 500,
              textDecoration: 'underline',
              cursor: 'pointer'
            }}
          >
            Change words
          </button>
        )}
      </div>

      <div>
        <h2 className="serif" style={{ margin: 0, fontSize: '28px', fontWeight: 400, lineHeight: 1.15 }}>
          Combine them in one sentence
        </h2>
        <p style={{ margin: '6px 0 0', fontSize: '14px', color: 'var(--fg3)', lineHeight: 1.4 }}>
          Rewrite the prompt below using your target words — or write your own natural sentence.
        </p>
      </div>

      {/* Live Target Word Chips */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {matchedStatus.map(({ word: w, matched }) => {
          const we = evalResult ? evalByKey.get(getWordKey(w)) : null;
          const passed = Boolean(we?.present && we?.isValid);
          const failed = Boolean(we && !passed);
          const bg = passed ? 'var(--okbg)' : failed ? 'var(--orgbg)' : matched ? 'var(--accbg)' : 'var(--card2)';
          const border = passed
            ? '1px solid rgba(91, 214, 155, 0.45)'
            : failed
            ? '1px solid rgba(255, 159, 46, 0.4)'
            : matched
            ? '1px solid rgba(124, 136, 255, 0.45)'
            : '1px solid var(--line)';
          const color = passed ? 'var(--ok)' : failed ? 'var(--org2)' : matched ? 'var(--acc2)' : 'var(--fg2)';
          return (
            <span
              key={getWordKey(w)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '999px',
                background: bg,
                border,
                color,
                fontSize: '13.5px',
                fontWeight: 600
              }}
            >
              {passed ? '✓' : failed ? '!' : matched ? '✓' : '○'} {w.word}
            </span>
          );
        })}
      </div>

      {/* Plain-English Rewrite Prompt Card */}
      {promptLoading ? (
        <div style={panel('var(--accbg)', 'rgba(124, 136, 255, 0.25)')} aria-busy="true" aria-label="Preparing combo rewrite prompt">
          <span style={label('var(--acc2)')}>Preparing rewrite prompt…</span>
          <div className="skel" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <i style={{ width: '92%', height: '16px' }} />
            <i style={{ width: '68%', height: '16px' }} />
          </div>
        </div>
      ) : activePrompt?.promptSentence ? (
        <div style={panel('var(--accbg)', 'rgba(124, 136, 255, 0.25)')}>
          <span style={label('var(--acc2)')}>
            Rewrite this sentence{activePrompt.setting ? ` · ${activePrompt.setting}` : ''}
          </span>
          <p style={{ ...body, fontStyle: 'italic', color: 'var(--fg)' }}>“{activePrompt.promptSentence}”</p>
          <span style={{ fontSize: '12px', color: 'var(--fg3)' }}>
            Swap in your target words — or write any original sentence.
          </span>
          {activePrompt.canCombineNaturally === false && (
            <span style={{ fontSize: '12px', color: 'var(--org2)' }}>
              These words are a stretch together — tap “Change words” for a closer match, or weave in at least 2.
            </span>
          )}
        </div>
      ) : null}

      {/* Short word meanings reference */}
      <div style={panel('var(--card)', 'var(--line)')}>
        {selectedWords.map((w, idx) => (
          <div
            key={getWordKey(w)}
            style={{
              fontSize: '13.5px',
              lineHeight: 1.4,
              color: 'var(--fg3)',
              borderTop: idx > 0 ? '1px solid var(--line)' : 'none',
              paddingTop: idx > 0 ? '6px' : 0
            }}
          >
            <strong style={{ color: 'var(--fg)', fontWeight: 600 }}>{w.word}</strong>
            {w.definition ? ` — ${w.definition}` : ''}
          </div>
        ))}
      </div>

      {/* Per-word & Structural Evaluation Feedback */}
      {evalResult && (
        <div style={panel(evalResult.sentenceIsNatural ? 'var(--accbg)' : 'var(--orgbg)', evalResult.sentenceIsNatural ? 'rgba(124, 136, 255, 0.3)' : 'rgba(255, 159, 46, 0.3)')}>
          {evalResult.habitAlert && !evalResult.sentenceIsNatural && (
            <span style={{ alignSelf: 'flex-start', padding: '3px 10px', borderRadius: '999px', background: 'rgba(255, 159, 46, 0.15)', color: 'var(--org2)', fontSize: '12px', fontWeight: 600 }}>
              ⚡ {evalResult.habitAlert}
            </span>
          )}
          <span style={label(evalResult.sentenceIsNatural ? 'var(--acc2)' : 'var(--org2)')}>
            {evalResult.sentenceIsNatural ? 'Word-by-word check' : 'What feels off'}
          </span>
          {(evalResult.structuralDiagnosis || evalResult.feedback) && (
            <p style={body}>{evalResult.structuralDiagnosis || evalResult.feedback}</p>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px' }}>
            {selectedWords.map((w) => {
              const we = evalByKey.get(getWordKey(w));
              const ok = Boolean(we?.present && we?.isValid);
              return (
                <div key={getWordKey(w)} style={{ fontSize: '13.5px', lineHeight: 1.4, color: ok ? 'var(--ok)' : 'var(--org2)' }}>
                  <strong>{ok ? '✓' : '•'} {w.word}:</strong>{' '}
                  <span style={{ color: 'var(--fg2)' }}>{we?.note || (ok ? 'Used naturally.' : 'Needs adjustment.')}</span>
                </div>
              );
            })}
          </div>

          {evalResult.ruleOfThumb && evalResult.ruleOfThumb.trim().toLowerCase() !== (evalResult.coachHint || '').trim().toLowerCase() && (
            <>
              <span style={{ ...label('var(--acc2)'), marginTop: '4px' }}>Quick tip</span>
              <p style={body}>{evalResult.ruleOfThumb}</p>
            </>
          )}
          {evalResult.coachHint && (
            <>
              <span style={{ ...label('var(--acc2)'), marginTop: '4px' }}>How to make it natural</span>
              <p style={body}>{evalResult.coachHint}</p>
            </>
          )}

          {evalResult.reframedSentence && !showModel && (
            <button
              type="button"
              onClick={() => setShowModel(true)}
              style={{ alignSelf: 'center', marginTop: '4px', fontSize: '13px', color: 'var(--mute)', textDecoration: 'underline', cursor: 'pointer' }}
            >
              Show coach’s example
            </button>
          )}
          {evalResult.reframedSentence && showModel && (
            <div style={{ ...panel('var(--okbg)', 'rgba(91, 214, 155, 0.3)'), marginTop: '4px' }}>
              <span style={label('var(--ok)')}>✨ Coach’s example</span>
              <p style={{ ...body, fontStyle: 'italic', color: 'var(--fg)' }}>“{evalResult.reframedSentence}”</p>
              <Button
                variant="off"
                size="sm"
                onClick={() => {
                  setInput(evalResult.reframedSentence);
                  setShowModel(false);
                }}
              >
                Copy &amp; adapt
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Textarea */}
      <div style={{ position: 'relative' }}>
        <textarea
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (inlineError) setInlineError('');
          }}
          disabled={grading || saving}
          autoFocus
          placeholder={activePrompt?.promptSentence
            ? `Type your rewrite using ${selectedWords.map(w => w.word).join(', ')}…`
            : `Write one sentence using ${selectedWords.map(w => w.word).join(', ')}…`}
          rows={3}
          style={{
            width: '100%',
            borderRadius: '16px',
            border: inlineError
              ? '1px solid var(--bad)'
              : evalResult
              ? '1px solid var(--acc)'
              : '1px solid rgba(255, 255, 255, 0.12)',
            background: 'var(--well)',
            padding: '14px 16px',
            fontSize: '16.5px',
            color: 'var(--fg)',
            lineHeight: 1.45,
            resize: 'none',
            outline: 'none',
            fontFamily: 'inherit'
          }}
        />
        <span
          style={{
            position: 'absolute',
            bottom: '10px',
            right: '12px',
            fontSize: '12px',
            color: 'var(--mute)',
            background: 'rgba(0, 0, 0, 0.4)',
            padding: '2px 6px',
            borderRadius: '6px'
          }}
        >
          {matchedCount}/{selectedWords.length} used · {wordCount} {wordCount === 1 ? 'word' : 'words'}
        </span>
      </div>

      {inlineError && (
        <div style={{ padding: '10px 14px', borderRadius: '12px', background: 'var(--badbg)', color: 'var(--bad)', fontSize: '13.5px', lineHeight: 1.4 }}>
          {inlineError}
        </div>
      )}

      <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <Button
          variant="pri"
          size="default"
          onClick={() => {
            if (evalResult && !isRevision) setIsRevision(true);
            handleSubmit();
          }}
          disabled={grading || saving || !input.trim()}
          style={{ opacity: grading || saving || !input.trim() ? 0.45 : 1 }}
        >
          {grading || saving ? <span className="spin" /> : null}
          {saving
            ? 'Saving words…'
            : grading
            ? 'Evaluating combo…'
            : evalResult
            ? 'Revise sentence →'
            : 'Check combo sentence'}
        </Button>

        {canSavePassing && (
          <Button
            variant="grey"
            size="default"
            disabled={grading || saving}
            onClick={() => commitWordsAndFinish(passingEntries, evalSentence || input.trim())}
          >
            Save {passingEntries.length} passing &amp; finish
          </Button>
        )}
      </div>
    </div>
  );
}

export default ComboWrite;
