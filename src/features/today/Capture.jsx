import React, { useState, useRef } from 'react';
import Sheet from '../../ui/Sheet';
import Button from '../../ui/Button';
import ReportIssueButton from '../../ui/ReportIssueButton';
import { showToast } from '../../ui/Toast';
import { triggerHaptic } from '../../motion/haptics';
import { fetchWordBreakdown, prefetchPracticeHints } from '../../services/ai';
import { savePendingWord, restoreArchivedWord, checkWordExists, getUserEnglishLevel } from '../../services/db';
import { useData, useWords } from '../../data/DataProvider';
import { safeStr, toCollocations, toCommonMistakes, renderMistake } from '../words/wordFormat';
import { findExactWord, findRelatedWord, sampleDictionaryPool } from '../words/wordFamily';

const sectionLabel = {
  fontSize: '12px',
  fontWeight: 600,
  color: 'var(--fg3)',
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
  display: 'block',
  marginBottom: '6px'
};

export function Capture({
  onPractice = () => {},
  onOpenInWords = () => {}
}) {
  const { currentUser, settings } = useData();
  const { allWords = [], savedWords = [], archivedWords = [], allPendingWords = [], loaded } = useWords() || {};
  const pendingPool = allPendingWords.length > 0 ? allPendingWords : [...savedWords, ...archivedWords];

  const [inputWord, setInputWord] = useState('');
  const [contextInput, setContextInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [searchMsg, setSearchMsg] = useState(null); // { type: 'error' | 'info', text }
  const [relatedMatch, setRelatedMatch] = useState(null);
  const [archivedMatch, setArchivedMatch] = useState(null);
  const [overriddenWord, setOverriddenWord] = useState('');
  const [sheetRelatedMatch, setSheetRelatedMatch] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [wordData, setWordData] = useState(null);
  const [speaking, setSpeaking] = useState(false);
  const lookupSeqRef = useRef(0);

  const isWordKnown = async (w) => {
    if (!w) return false;
    const key = w.trim().toLowerCase();
    if (loaded) {
      return !!findExactWord(key, [...allWords, ...pendingPool]);
    }
    return checkWordExists(currentUser.uid, key);
  };

  const handleSpeak = (text) => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
      setSpeaking(true);
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-GB';
      u.rate = 0.95;
      u.onend = () => setSpeaking(false);
      u.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(u);
    }
  };

  // Same flow as the classic Today page lookup.
  const handleLookup = async (bypassRelatedCheck = false) => {
    if (!inputWord.trim() || loading || !currentUser?.uid) return;
    const seq = ++lookupSeqRef.current;
    setLoading(true);
    setWordData(null);
    setSearchMsg(null);
    setSheetRelatedMatch(null);
    triggerHaptic('light');
    try {
      const typed = inputWord.trim();
      const existingPool = [...allWords, ...pendingPool];
      // Check learned words first, then archived words (1-tap Restore), then active queue.
      if (loaded) {
        if (findExactWord(typed, allWords)) {
          setArchivedMatch(null);
          setRelatedMatch(null);
          triggerHaptic('error');
          setSearchMsg({ type: 'error', text: `"${typed}" is already in your words.` });
          return;
        }
        const archivedExact = findExactWord(typed, archivedWords);
        if (archivedExact) {
          setRelatedMatch(null);
          setArchivedMatch(archivedExact);
          setSearchMsg(null);
          return;
        }
      }
      setArchivedMatch(null);
      const exists = await isWordKnown(typed);
      if (seq !== lookupSeqRef.current) return;
      if (exists) {
        setRelatedMatch(null);
        triggerHaptic('error');
        setSearchMsg({ type: 'error', text: `"${typed}" is already in your words.` });
        return;
      }

      const isOverridden = bypassRelatedCheck === true || overriddenWord === typed.toLowerCase();
      if (loaded && !isOverridden) {
        const related = findRelatedWord(typed, existingPool);
        if (related) {
          setRelatedMatch(related.match);
          return;
        }
      }
      setRelatedMatch(null);

      setSheetOpen(true);
      const ctx = contextInput.trim();
      const data = await fetchWordBreakdown(typed, ctx);
      if (seq !== lookupSeqRef.current) return;
      if (!data?.isValid) {
        setSheetOpen(false);
        setSearchMsg({ type: 'error', text: `"${typed}" doesn't seem to be a valid English word or phrase.` });
        return;
      }
      if (data.word.toLowerCase() !== typed.toLowerCase()) {
        const correctedExists = await isWordKnown(data.word);
        if (seq !== lookupSeqRef.current) return;
        if (correctedExists) {
          setSheetOpen(false);
          setSearchMsg({ type: 'error', text: `Corrected to "${data.word}", which is already in your words.` });
          return;
        }
        setSearchMsg({ type: 'info', text: `Spelling corrected to "${data.word}".` });
        setInputWord(data.word);
      }
      if (!isOverridden) {
        const postRelated = findRelatedWord(data.word, existingPool, data.wordFamily);
        if (postRelated) {
          setSheetRelatedMatch(postRelated.match);
        }
      }
      const enriched = ctx ? { ...data, contextSentence: ctx } : data;
      setWordData(enriched);

      // Only prefetch practice hints if fetchWordBreakdown didn't already include all 3 slots
      const ph = enriched.practiceHints || {};
      const hasAllHints = Boolean(ph.factual?.trim() && ph.personal?.trim() && ph.question?.trim());
      if (!hasAllHints && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        const resolveLevel = settings?.englishLevel
          ? Promise.resolve(settings.englishLevel)
          : getUserEnglishLevel(currentUser.uid).then(cfg => cfg?.level || 1).catch(() => 1);
        resolveLevel.then((userLevel) => {
          prefetchPracticeHints(currentUser.uid, enriched.word, {
            definition: enriched.definition || '',
            contextSentence: ctx,
            wordFamily: enriched.wordFamily || [],
            dictionaryWords: sampleDictionaryPool(allWords, enriched.word, enriched.wordFamily, 20),
            userLevel
          });
        }).catch(() => {});
      }
    } catch {
      if (seq !== lookupSeqRef.current) return;
      setSheetOpen(false);
      setSearchMsg({ type: 'error', text: 'Failed to look up word. Please try again.' });
    } finally {
      if (seq === lookupSeqRef.current) setLoading(false);
    }
  };

  const resetCapture = () => {
    // Invalidate any in-flight lookup so it cannot repopulate a closed sheet.
    lookupSeqRef.current++;
    setLoading(false);
    // wordData is left in place so the sheet keeps its content while it
    // animates out; the next lookup clears it.
    setSheetOpen(false);
    setInputWord('');
    setContextInput('');
    setRelatedMatch(null);
    setArchivedMatch(null);
    setOverriddenWord('');
    setSheetRelatedMatch(null);
  };

  // Optimistic: Firestore applies the write to the local cache at once (the
  // Saved list updates immediately), but its promise only settles when the
  // server acknowledges it, which never happens while offline.
  const handleSaveForLater = () => {
    // The sheet closes on the first tap, so a double-tap can't save twice.
    if (!wordData || !currentUser?.uid || !sheetOpen) return;
    const saved = wordData.word;
    savePendingWord(currentUser.uid, wordData)
      .catch(() => {
        triggerHaptic('error');
        showToast(<span>Couldn’t save <em className="serif">{saved}</em>. Try again.</span>);
      });
    resetCapture();
    setSearchMsg(null);
    triggerHaptic('success');
    showToast(<span>Saved <em className="serif">{saved}</em> to your queue</span>);
  };

  const handlePracticeNow = () => {
    if (!sheetOpen) return;
    const data = wordData;
    resetCapture();
    onPractice(data);
  };

  const collocations = toCollocations(wordData?.collocations);
  const commonMistakes = toCommonMistakes(wordData?.commonMistakes);
  const contextMeaning = safeStr(wordData?.contextMeaning);
  const vibeCheck = safeStr(wordData?.vibeCheck);
  const origin = safeStr(wordData?.origin);
  const example = safeStr(wordData?.example);

  return (
    <>
      <section
        style={{
          margin: '12px 16px 0',
          padding: '16px',
          borderRadius: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          background: 'var(--card)',
          border: '1px solid var(--line)'
        }}
        className="card capt"
        aria-label="Capture a word"
      >
        <label
          htmlFor="capIn"
          style={{ fontSize: '15px', fontWeight: 600, color: 'var(--fg)' }}
        >
          Found a new word?
        </label>

        {/* Word Input */}
        <input
          id="capIn"
          className="inp"
          placeholder="Type or paste a word or phrase"
          value={inputWord}
          onChange={(e) => {
            setInputWord(e.target.value);
            if (searchMsg) setSearchMsg(null);
            if (relatedMatch) setRelatedMatch(null);
            if (overriddenWord) setOverriddenWord('');
          }}
          onKeyDown={(e) => e.key === 'Enter' && handleLookup()}
          autoComplete="off"
          spellCheck="false"
          style={{
            height: '46px',
            borderRadius: '12px',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            background: 'var(--well)',
            padding: '0 14px',
            fontSize: '17px',
            color: 'var(--fg)',
            outline: 'none',
            width: '100%'
          }}
        />

        {/* Context Input */}
        <input
          id="capCtx"
          className="inp sm"
          placeholder="Sentence where you saw it (optional)"
          aria-label="Sentence where you found it (optional)"
          value={contextInput}
          onChange={(e) => setContextInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleLookup()}
          autoComplete="off"
          style={{
            height: '40px',
            borderRadius: '10px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            background: 'var(--well)',
            padding: '0 14px',
            fontSize: '14.5px',
            color: 'var(--fg2)',
            outline: 'none',
            width: '100%'
          }}
        />

        {/* Look it up Button */}
        <Button
          variant="secondary"
          onClick={() => handleLookup(false)}
          disabled={loading || !inputWord.trim()}
          style={{
            height: '44px',
            fontSize: '15px',
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px'
          }}
        >
          {loading && <span className="spin" />}
          {loading ? 'Looking it up' : 'Look it up'}
        </Button>

        {searchMsg && (
          <div
            role="status"
            aria-live="polite"
            style={{
              padding: '10px 14px',
              borderRadius: '12px',
              fontSize: '14px',
              lineHeight: 1.4,
              background: searchMsg.type === 'error' ? 'var(--badbg)' : 'var(--accbg)',
              color: searchMsg.type === 'error' ? 'var(--bad)' : 'var(--acc2)'
            }}
          >
            {searchMsg.text}
          </div>
        )}

        {archivedMatch && (
          <div
            role="status"
            style={{
              marginTop: '10px',
              padding: '12px 14px',
              borderRadius: '14px',
              fontSize: '13.5px',
              lineHeight: 1.45,
              background: 'var(--orgbg)',
              color: 'var(--fg)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap'
            }}
          >
            <span>
              <strong style={{ color: 'var(--org2)' }}>{archivedMatch.word}</strong> is in your Archive — restore it to your queue?
            </span>
            <button
              type="button"
              className="press"
              onClick={() => {
                const target = archivedMatch;
                const docId = target.id || String(target.word || '').toLowerCase();
                restoreArchivedWord(currentUser.uid, docId)
                  .then(() => {
                    triggerHaptic('success');
                    showToast(<span>Restored <em className="serif">{target.word}</em> to your queue</span>);
                  })
                  .catch(() => showToast(<span>Couldn’t restore <em className="serif">{target.word}</em>.</span>));
                resetCapture();
              }}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 600,
                background: 'var(--acc)',
                color: '#fff',
                border: 'none',
                cursor: 'pointer'
              }}
            >
              Restore
            </button>
          </div>
        )}

        {relatedMatch && (
          <div
            role="status"
            aria-live="polite"
            style={{
              padding: '12px 14px',
              borderRadius: '12px',
              fontSize: '14px',
              lineHeight: 1.45,
              background: 'var(--accbg)',
              color: 'var(--fg)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px'
            }}
          >
            <div>
              You already have <strong style={{ color: 'var(--acc2)' }}>{relatedMatch.word}</strong> in your words, which shares the same core meaning.
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="press"
                onClick={() => {
                  const target = relatedMatch;
                  resetCapture();
                  onOpenInWords(target);
                }}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  fontSize: '13px',
                  fontWeight: 600,
                  background: 'var(--acc)',
                  color: '#fff',
                  border: 'none',
                  cursor: 'pointer'
                }}
              >
                Open {relatedMatch.word}
              </button>
              <button
                type="button"
                className="press"
                onClick={() => {
                  const typedKey = inputWord.trim().toLowerCase();
                  setOverriddenWord(typedKey);
                  setRelatedMatch(null);
                  handleLookup(true);
                }}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  fontSize: '13px',
                  fontWeight: 600,
                  background: 'var(--well)',
                  color: 'var(--fg2)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  cursor: 'pointer'
                }}
              >
                Look up anyway
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Breakdown Sheet */}
      <Sheet isOpen={sheetOpen} onClose={() => setSheetOpen(false)}>
        {loading || !wordData ? (
          /* Shimmer Skeleton */
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              padding: '8px 4px 0'
            }}
            className="skel"
          >
            <i style={{ width: '40%', height: '14px' }} />
            <i style={{ width: '65%', height: '42px', borderRadius: '12px' }} />
            <i style={{ width: '35%', height: '14px' }} />
            <i style={{ width: '92%', height: '22px' }} />
            <i style={{ width: '75%', height: '22px' }} />
            <i style={{ width: '100%', height: '80px', borderRadius: '16px', marginTop: '8px' }} />
          </div>
        ) : (
          <div className="sh-body sh fadein">
            <span
              className="slabel"
              style={{ fontSize: '13px', fontWeight: 600, marginBottom: '6px', display: 'block', color: 'var(--acc)' }}
            >
              New word
            </span>

            {sheetRelatedMatch && (
              <div
                role="status"
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  fontSize: '13.5px',
                  lineHeight: 1.4,
                  background: 'var(--accbg)',
                  color: 'var(--fg)',
                  marginBottom: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px'
                }}
              >
                <span>
                  Related to <strong style={{ color: 'var(--acc2)' }}>{sheetRelatedMatch.word}</strong> already in your words.
                </span>
                <button
                  type="button"
                  className="press"
                  onClick={() => {
                    const target = sheetRelatedMatch;
                    resetCapture();
                    onOpenInWords(target);
                  }}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '8px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    background: 'var(--acc)',
                    color: '#fff',
                    border: 'none',
                    cursor: 'pointer',
                    flex: 'none'
                  }}
                >
                  Open {sheetRelatedMatch.word}
                </button>
              </div>
            )}

            {/* Headword & Audio Button */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                marginBottom: '4px'
              }}
              className="wt"
            >
              <h2
                className="serif"
                style={{
                  margin: 0,
                  fontSize: '40px',
                  fontWeight: 400,
                  letterSpacing: '-0.01em',
                  lineHeight: 1.05,
                  color: 'var(--fg)'
                }}
              >
                {wordData.word}
              </h2>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 'none' }}>
                <button
                  type="button"
                  className={`speak press ${speaking ? 'on' : ''}`}
                  onClick={() => handleSpeak(wordData.word)}
                  aria-label={`Pronounce ${wordData.word}`}
                  style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '22px',
                    background: 'var(--card2)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '2.5px',
                    flex: 'none'
                  }}
                >
                  <i style={{ width: '3px', height: '6px', borderRadius: '2px', background: 'var(--acc2)' }} />
                  <i style={{ width: '3px', height: '12px', borderRadius: '2px', background: 'var(--acc2)' }} />
                  <i style={{ width: '3px', height: '16px', borderRadius: '2px', background: 'var(--acc2)' }} />
                  <i style={{ width: '3px', height: '8px', borderRadius: '2px', background: 'var(--acc2)' }} />
                </button>
                <button
                  type="button"
                  className="press"
                  onClick={() => setSheetOpen(false)}
                  aria-label="Close word breakdown"
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '18px',
                    background: 'var(--card2)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--fg2)',
                    cursor: 'pointer',
                    flex: 'none'
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {/* In your context (shown first, as in classic) */}
            {contextMeaning && (
              <div
                style={{
                  margin: '10px 0 14px',
                  padding: '12px 14px',
                  borderRadius: '0 14px 14px 0',
                  borderLeft: '3px solid var(--acc)',
                  background: 'var(--accbg)'
                }}
              >
                <span style={{ ...sectionLabel, color: 'var(--acc2)' }}>In your context</span>
                <p style={{ margin: 0, fontSize: '15px', color: 'var(--fg2)', lineHeight: 1.45 }}>{contextMeaning}</p>
              </div>
            )}

            {/* Definition */}
            <p
              style={{ fontSize: '19px', lineHeight: 1.45, margin: '8px 0 18px', color: 'var(--fg)' }}
              className="bigdef"
            >
              {safeStr(wordData.definition)}
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {vibeCheck && (
                <div>
                  <span style={sectionLabel}>Register</span>
                  <p style={{ margin: 0, fontSize: '15px', color: 'var(--fg2)', lineHeight: 1.45 }}>{vibeCheck}</p>
                </div>
              )}

              {origin && (
                <div>
                  <span style={sectionLabel}>Origin</span>
                  <p style={{ margin: 0, fontSize: '15px', color: 'var(--fg2)', fontStyle: 'italic', lineHeight: 1.45 }}>{origin}</p>
                </div>
              )}

              {collocations.length > 0 && (
                <div>
                  <span style={sectionLabel}>Collocations</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {collocations.map((pair, idx) => (
                      <span
                        key={idx}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '10px',
                          background: 'var(--card2)',
                          border: '1px solid var(--line)',
                          fontSize: '13.5px',
                          color: 'var(--fg2)'
                        }}
                      >
                        {pair}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {example && (
                <div>
                  <span style={sectionLabel}>Example</span>
                  <p style={{ margin: 0, fontSize: '15px', color: 'var(--fg2)', fontStyle: 'italic', paddingLeft: '10px', borderLeft: '2px solid var(--line)', lineHeight: 1.45 }}>
                    “{example}”
                  </p>
                </div>
              )}

              {commonMistakes.length > 0 && (
                <div>
                  <span style={sectionLabel}>Common traps</span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {commonMistakes.map((m, i) => (
                      <p
                        key={i}
                        style={{ margin: 0, fontSize: '14px', color: 'var(--fg2)', paddingLeft: '10px', borderLeft: '2px solid var(--warn)', lineHeight: 1.5 }}
                      >
                        {renderMistake(m)}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div
              style={{
                marginTop: '24px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <Button variant="pri" onClick={handlePracticeNow}>
                Practice now · 1 sentence
              </Button>
              <Button variant="grey" onClick={handleSaveForLater}>
                Save for later
              </Button>
              <ReportIssueButton
                cacheRef={wordData.cacheRef}
                label="Spot an issue with this definition?"
              />
            </div>
          </div>
        )}
      </Sheet>
    </>
  );
}

export default Capture;
