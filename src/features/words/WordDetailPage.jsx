import React, { useState, useMemo } from 'react';
import { useEdgeBack } from '../../motion/useEdgeBack';
import StrengthBars from '../../ui/StrengthBars';
import Button from '../../ui/Button';
import NavBar from '../../ui/NavBar';
import ReportIssueButton from '../../ui/ReportIssueButton';
import { showToast } from '../../ui/Toast';
import { deleteLearnedWord, deletePendingWord, restorePendingWord, restoreArchivedWord } from '../../services/db';
import { useData } from '../../data/DataProvider';
import { safeStr, toCollocations, toCommonMistakes, renderMistake } from './wordFormat';
import { getWordStrength, nextReviewLabel, savedLabel, restoreLearnedWord, deriveSentenceProgress, ARCHIVE_MS, STRENGTH_LABELS } from './wordStatus';

export function WordDetailPage({ word: wordProp, onBack = () => {}, isInline = false, backLabel = 'Words', onPractice = null, onAddStage = null }) {
  const { currentUser, craft, words, pendingWords } = useData();
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const containerRef = useEdgeBack({ onPop: onBack, enabled: !isInline });

  // Follow the live document (a review or a saved word being practised updates
  // it while this page is open); fall back to the snapshot once it's gone.
  const word = useMemo(() => {
    const key = wordProp?.id || (wordProp?.word || '').toLowerCase();
    const pool = wordProp?.status === 'pending' ? pendingWords : words;
    const live = (pool || []).find(w => (w.id || (w.word || '').toLowerCase()) === key)
      || (words || []).find(w => (w.id || (w.word || '').toLowerCase()) === key);
    return live ? { ...wordProp, ...live } : wordProp;
  }, [wordProp, words, pendingWords]);

  const isSaved = word.status === 'pending';
  const isArchived = isSaved && (Date.now() - (Math.max(word.restoredAt || 0, word.createdAt || 0) || Date.now()) >= ARCHIVE_MS);
  const sentenceProgress = deriveSentenceProgress(word);
  const comboSiblings = Array.isArray(word.comboWords) ? word.comboWords.filter(Boolean) : [];
  const slotLabels = { factualSentence: 'factual', personalSentence: 'personal', questionSentence: 'question' };
  const headword = word.word || '';
  const definition = safeStr(word.definition);
  const pos = safeStr(word.partOfSpeech || word.pos);
  const example = safeStr(word.example);
  const pairs = toCollocations(word.collocations);
  const origin = safeStr(word.origin);
  const vibe = safeStr(word.contextMeaning);
  const traps = toCommonMistakes(word.commonMistakes);
  const contextSentence = safeStr(word.contextSentence);
  const register = safeStr(word.vibeCheck);
  // Keep each sentence paired with its own label even when one is missing.
  const sentences = [
    { label: 'A fact', text: safeStr(word.factualSentence) },
    { label: 'About you', text: safeStr(word.personalSentence) },
    { label: 'A question', text: safeStr(word.questionSentence) }
  ].filter(sn => sn.text);

  const strength = getWordStrength(word);
  const isCrafted = useMemo(
    () => (craft?.craftedWords || []).some(w => String(w).toLowerCase() === headword.toLowerCase()),
    [craft, headword]
  );

  const [speaking, setSpeaking] = useState(false);
  const handleSpeak = () => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(headword);
      u.lang = 'en-GB';
      u.rate = 0.95;
      u.onend = () => setSpeaking(false);
      u.onerror = () => setSpeaking(false);
      setSpeaking(true);
      window.speechSynthesis.speak(u);
    }
  };

  // Optimistic like the Saved list: the local cache drops the word at once,
  // while the server ack (which never comes offline) settles in the background.
  const handleRemove = () => {
    if (!currentUser?.uid || isRemoving) return;
    setIsRemoving(true);
    const id = word.id || headword.toLowerCase();
    const removal = isSaved ? deletePendingWord(currentUser.uid, id) : deleteLearnedWord(currentUser.uid, id);
    removal.catch((err) => {
      console.error('Error removing word:', err);
      showToast(`Couldn’t remove “${headword}”. Try again.`);
    });
    onBack();
    showToast(
      `“${headword}” removed`,
      'Undo',
      () => {
        const restore = isSaved ? restorePendingWord(currentUser.uid, word) : restoreLearnedWord(currentUser.uid, word);
        restore.catch((err) => {
          console.error('Error restoring word:', err);
          showToast(`Couldn’t restore “${headword}”`);
        });
      }
    );
  };

  return (
    <div
      ref={containerRef}
      style={{
        minHeight: '100%',
        background: 'var(--bg)',
        color: 'var(--fg)',
        fontFamily: 'var(--sans)',
        paddingBottom: '60px'
      }}
    >
      {/* Top Header Bar with Back Button */}
      <NavBar
        backLabel={backLabel}
        onBack={isInline ? null : onBack}
        title=""
        right={(
          <button
            type="button"
            onClick={handleSpeak}
            className={`press speak ${speaking ? 'on' : ''}`}
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '18px',
              background: 'var(--card2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2.5px',
              cursor: 'pointer'
            }}
            aria-label={`Pronounce ${headword}`}
          >
            <i style={{ width: '3px', height: '6px', borderRadius: '2px', background: 'var(--acc2)' }} />
            <i style={{ width: '3px', height: '12px', borderRadius: '2px', background: 'var(--acc2)' }} />
            <i style={{ width: '3px', height: '16px', borderRadius: '2px', background: 'var(--acc2)' }} />
            <i style={{ width: '3px', height: '8px', borderRadius: '2px', background: 'var(--acc2)' }} />
          </button>
        )}
      />

      {/* Hero Title & Pronunciation */}
      <div style={{ padding: '16px 20px 4px' }}>
        <small style={{ fontSize: '13px', color: 'var(--mute)', fontWeight: 500 }}>
          {typeof word.createdAt === 'number' ? `Added ${new Date(word.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: new Date(word.createdAt).getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined })}` : (isSaved ? 'Saved for later' : 'In your words')}
        </small>
        <h1
          className="serif"
          style={{
            fontSize: '44px',
            fontWeight: 400,
            margin: '2px 0 4px',
            letterSpacing: '-0.01em',
            lineHeight: 1.05
          }}
        >
          {headword}
        </h1>
        {pos && (
          <span style={{ fontSize: '14.5px', color: 'var(--fg3)', display: 'block' }}>
            {pos}
          </span>
        )}
      </div>

      {/* Badges */}
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', margin: '10px 20px 0' }}>
        {isCrafted && (
          <span style={{ fontSize: '12.5px', fontWeight: 600, padding: '5px 10px', borderRadius: '9px', background: 'var(--accbg)', color: 'var(--acc2)' }}>
            Crafted · used in your writing
          </span>
        )}
        {isSaved && (
          <span style={{ fontSize: '12.5px', fontWeight: 600, padding: '5px 10px', borderRadius: '9px', background: 'var(--orgbg)', color: 'var(--org2)' }}>
            Saved for later · {savedLabel(word).toLowerCase()}
          </span>
        )}
        {register && (
          <span style={{ fontSize: '12.5px', fontWeight: 600, padding: '5px 10px', borderRadius: '9px', background: 'var(--card2)', color: 'var(--fg2)' }}>
            {register}
          </span>
        )}
      </div>

      {/* Main Definition */}
      <p style={{ fontSize: '20px', lineHeight: 1.45, margin: '16px 20px 0', color: 'var(--fg)' }}>
        {definition}
      </p>

      {isSaved && (onPractice || isArchived) && (
        <div style={{ margin: '18px 20px 0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {onPractice && (
            <Button variant="pri" onClick={() => onPractice(word)}>
              Practice now · 1 sentence
            </Button>
          )}
          {isArchived && (
            <Button
              variant="ghost"
              onClick={() => {
                if (!currentUser?.uid) return;
                const docId = word.id || String(headword).toLowerCase();
                restoreArchivedWord(currentUser.uid, docId)
                  .then(() => showToast(<span>Restored <em className="serif">{headword}</em> to your queue</span>))
                  .catch(() => showToast(<span>Couldn’t restore <em className="serif">{headword}</em>.</span>));
              }}
            >
              Restore to queue
            </Button>
          )}
        </div>
      )}

      {/* Memory Strength Block */}
      {!isSaved && (
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '14px', margin: '18px 20px 0' }}>
          <StrengthBars strength={strength} big={true} />
          <div>
            <b style={{ fontSize: '15px', display: 'block' }}>
              {STRENGTH_LABELS[strength]}
              {typeof word.interval === 'number' && (
                <span style={{ fontWeight: 400, color: 'var(--mute)' }}> · {word.interval}-day interval</span>
              )}
            </b>
            <span style={{ fontSize: '13px', color: 'var(--mute)' }}>
              {nextReviewLabel(word.nextReviewDate)}
            </span>
          </div>
        </div>
      )}

      {/* Detailed Lexical Sections */}
      <div style={{ padding: '0 16px', display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '16px' }}>
        {contextSentence && (
          <div style={{ padding: '16px', borderRadius: '18px', background: 'var(--card)' }}>
            <span style={{ fontSize: '12px', color: 'var(--mute)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Where you saw it
            </span>
            <p className="serif" style={{ fontSize: '18px', fontStyle: 'italic', margin: '6px 0 0', lineHeight: 1.45 }}>
              “{contextSentence}”
            </p>
          </div>
        )}

        {vibe && (
          <div style={{ padding: '16px', borderRadius: '18px', background: 'var(--card)' }}>
            <span style={{ fontSize: '12px', color: 'var(--mute)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              In your context
            </span>
            <p style={{ fontSize: '15.5px', lineHeight: 1.5, margin: '6px 0 0', color: 'var(--fg2)' }}>
              {vibe}
            </p>
          </div>
        )}

        {example && (
          <div style={{ padding: '16px', borderRadius: '18px', background: 'var(--card)' }}>
            <span style={{ fontSize: '12px', color: 'var(--mute)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Example
            </span>
            <p className="serif" style={{ fontSize: '18px', fontStyle: 'italic', margin: '6px 0 0', lineHeight: 1.45 }}>
              “{example}”
            </p>
          </div>
        )}

        {pairs.length > 0 && (
          <div style={{ padding: '16px', borderRadius: '18px', background: 'var(--card)' }}>
            <span style={{ fontSize: '12px', color: 'var(--mute)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Often paired with
            </span>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' }}>
              {pairs.map((p, i) => (
                <span
                  key={i}
                  style={{
                    padding: '6px 11px',
                    borderRadius: '10px',
                    background: 'var(--card2)',
                    fontSize: '14px',
                    color: 'var(--fg2)'
                  }}
                >
                  {p}
                </span>
              ))}
            </div>
          </div>
        )}

        {origin && (
          <div style={{ padding: '16px', borderRadius: '18px', background: 'var(--card)' }}>
            <span style={{ fontSize: '12px', color: 'var(--mute)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Origin
            </span>
            <p style={{ fontSize: '15px', lineHeight: 1.5, margin: '6px 0 0', color: 'var(--fg2)' }}>
              {origin}
            </p>
          </div>
        )}

        {traps.length > 0 && (
          <div style={{ padding: '16px', borderRadius: '18px', background: 'var(--card)' }}>
            <span style={{ fontSize: '12px', color: 'var(--mute)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {traps.length === 1 ? 'Common trap' : 'Common traps'}
            </span>
            {traps.map((t, i) => (
              <p key={i} style={{ fontSize: '15px', lineHeight: 1.5, margin: '6px 0 0', color: 'var(--fg2)' }}>
                {renderMistake(t)}
              </p>
            ))}
          </div>
        )}

        {(sentences.length > 0 || (!isSaved && onAddStage && sentenceProgress.nextMissingSlot)) && (
          <div style={{ padding: '16px', borderRadius: '18px', background: 'var(--card)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '12px', color: 'var(--mute)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Your sentences
              </span>
              {!isSaved && (
                <span style={{ fontSize: '12px', color: 'var(--fg3)' }}>
                  {sentenceProgress.count} of 3 written
                </span>
              )}
            </div>
            {sentences.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
                {sentences.map((sent, i) => (
                  <div key={sent.label} style={{ borderTop: i > 0 ? '0.5px solid var(--line)' : 'none', paddingTop: i > 0 ? '8px' : 0 }}>
                    <span style={{ fontSize: '12px', color: 'var(--mute)', fontWeight: 600, textTransform: 'uppercase' }}>
                      {sent.label}
                    </span>
                    <p className="serif" style={{ fontSize: '17px', margin: '2px 0 0', color: 'var(--fg)' }}>
                      “{sent.text}”
                    </p>
                    {i === 0 && sent.label === 'A fact' && comboSiblings.length > 0 && (
                      <span style={{ fontSize: '12px', color: 'var(--acc2)', display: 'inline-block', marginTop: '4px' }}>
                        Combo with {comboSiblings.join(', ')}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
            {!isSaved && onAddStage && sentenceProgress.nextMissingSlot && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onAddStage(word, sentenceProgress.nextMissingSlot)}
                style={{ marginTop: '12px', background: 'var(--accbg)', color: 'var(--acc2)', border: '1px solid rgba(124,136,255,0.3)' }}
              >
                + Add {slotLabels[sentenceProgress.nextMissingSlot]} sentence
              </Button>
            )}
          </div>
        )}

        {/* Delete / Remove Action */}
        <div style={{ marginTop: '14px' }}>
          {!isDeleting ? (
            <Button
              variant="ghost"
              onClick={() => setIsDeleting(true)}
              style={{ color: 'var(--bad)', borderColor: 'rgba(255,107,107,0.2)' }}
            >
              {isSaved ? 'Remove from saved' : 'Remove from my words'}
            </Button>
          ) : (
            <div
              style={{
                padding: '14px',
                borderRadius: '16px',
                background: 'var(--badbg)',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px'
              }}
            >
              <p style={{ margin: 0, fontSize: '15px', lineHeight: 1.45, color: 'var(--bad)' }}>
                {isSaved
                  ? `Remove “${headword}” from saved words?`
                  : `Remove “${headword}”? Its review history and your sentences will be cleared.`}
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <Button variant="grey" size="sm" onClick={() => setIsDeleting(false)}>
                  Keep it
                </Button>
                <Button variant="danger" size="sm" onClick={handleRemove} disabled={isRemoving}>
                  {isRemoving ? 'Removing…' : 'Remove'}
                </Button>
              </div>
            </div>
          )}
          <ReportIssueButton
            cacheRef={word?.cacheRef}
            label="Spot an issue with this definition?"
            style={{ marginTop: '8px' }}
          />
        </div>
      </div>
    </div>
  );
}

export default WordDetailPage;
