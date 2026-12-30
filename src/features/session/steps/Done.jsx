import React, { useEffect, useRef } from 'react';
import Button from '../../../ui/Button';
import { triggerHaptic } from '../../../motion/haptics';
import { exportQuestionBankToExcel } from '../../../services/db';
import { showToast } from '../../../ui/Toast';
import { useData } from '../../../data/DataProvider';

const SLOT_LABEL = {
  personalSentence: 'personal',
  questionSentence: 'question',
  factualSentence: 'factual'
};

export function Done({
  results = [],
  mode = 'full',
  targetWord = '',
  nextReview = '',
  addedWords = [],
  keptInQueueCount = 0,
  isStageAddon = false,
  canWriteMoreNow = false,
  nextAddonOffer = null,
  remainingQueueWords = [],
  onClose = () => {},
  onReviewWeak = () => {},
  onWriteMoreNow = () => {},
  onAddAddonSentence = () => {},
  onAddNextWord = () => {},
  onComboNext = () => {},
  onGoToWords = () => {}
}) {
  const { currentUser } = useData();
  const canvasRef = useRef(null);

  // Only flashcard reviews are graded; writing/combo/addon steps aren't part of accuracy.
  const recalls = results.filter(r => r.kind === 'recall');
  const testedCount = recalls.length;
  const correctCount = recalls.filter(r => r.ok).length;
  const misses = recalls.filter(r => !r.ok);
  const accuracy = testedCount > 0 ? Math.round((correctCount / testedCount) * 100) : null;

  const isCombo = mode === 'combo-write' || results.some(r => r.kind === 'combo');
  const comboResult = results.find(r => r.kind === 'combo');
  const effectiveAddedWords = addedWords.length > 0 ? addedWords : (comboResult?.addedWords || []);
  const effectiveKeptCount = keptInQueueCount || comboResult?.keptInQueueCount || 0;
  const comboSaveFailed = isCombo && comboResult?.ok === false && effectiveAddedWords.length === 0;
  const comboAddedCount = effectiveAddedWords.length;

  const addonResult = results.find(r => r.kind === 'addon');
  const addonSaveFailed = (isStageAddon || Boolean(addonResult)) && addonResult?.ok === false;
  const addonSavedOk = (isStageAddon || Boolean(addonResult)) && addonResult?.ok !== false;

  const writeResult = results.find(r => r.kind === 'write');
  const wordAdded = Boolean(writeResult && writeResult.ok !== false);
  const wordSaveFailed = Boolean(writeResult && writeResult.ok === false);
  const isWordOnly = (wordAdded || wordSaveFailed) && testedCount === 0 && !isCombo && !addonSavedOk && !addonSaveFailed;
  const sentencesWritten = writeResult?.sentencesWritten || (canWriteMoreNow ? 1 : 3);

  // Celebrate only when something actually succeeded (not on "All caught up" or failures)
  const shouldCelebrate = testedCount > 0 || wordAdded || addonSavedOk || comboAddedCount > 0;

  // Canvas Confetti Burst (respects prefers-reduced-motion)
  useEffect(() => {
    if (!shouldCelebrate) return;
    triggerHaptic('success');

    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const colors = ['#7C88FF', '#B9C0FF', '#5BD69B', '#FFB054', '#F4F3F0'];
    const originX = rect.width / 2;
    const originY = 120;

    const particles = Array.from({ length: 70 }, () => {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.4;
      const speed = 260 + Math.random() * 420;
      return {
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        rot: Math.random() * 6.28,
        vRot: (Math.random() - 0.5) * 14,
        w: 4 + Math.random() * 5,
        h: 7 + Math.random() * 7,
        color: colors[Math.floor(Math.random() * colors.length)]
      };
    });

    let animationId;
    let startTime = performance.now();
    let lastTime = startTime;

    const render = (now) => {
      const dt = Math.min(0.033, (now - lastTime) / 1000);
      lastTime = now;
      const age = (now - startTime) / 1000;

      ctx.clearRect(0, 0, rect.width, rect.height);

      particles.forEach((p) => {
        p.vy += 900 * dt;
        p.vx *= 0.985;
        p.vy *= 0.985;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vRot * dt;

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, 1.6 - age));
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.rot * 1.3)));
        ctx.restore();
      });

      if (age < 1.8) {
        animationId = requestAnimationFrame(render);
      } else {
        ctx.clearRect(0, 0, rect.width, rect.height);
      }
    };

    animationId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animationId);
  }, [shouldCelebrate]);

  const handleExport = async () => {
    if (!currentUser?.uid) return;
    try {
      const res = await exportQuestionBankToExcel(currentUser.uid, 'xls');
      showToast(res?.count ? `Exported ${res.count} question${res.count === 1 ? '' : 's'} (.xls)` : 'Question bank exported (.xls)');
    } catch (e) {
      console.error(e);
      showToast(e?.message || 'Export failed. Try again.');
    }
  };

  let title = 'All caught up';
  let subtitle = 'No words are due for review right now.';
  let midStatValue = testedCount;
  let midStatLabel = 'reviewed';
  let bannerText = nextReview || 'Nothing is scheduled yet.';

  if (addonSaveFailed) {
    title = `Couldn't save ${targetWord}`;
    subtitle = `Your extra sentence for "${targetWord}" couldn’t be saved. Check your connection and try again.`;
    midStatValue = '0';
    midStatLabel = 'saved';
    bannerText = 'Your dictionary entry was left unchanged.';
  } else if (addonSavedOk) {
    title = `${targetWord} updated`;
    const addedCount = addonResult?.sentencesWritten || 1;
    subtitle = addedCount >= 2 ? `${addedCount} sentences saved to ${targetWord}` : 'Sentence saved';
    midStatValue = `${addedCount}`;
    midStatLabel = addedCount === 1 ? 'sentence' : 'sentences';
    bannerText = '✓ Added without resetting your review schedule.';
  } else if (comboSaveFailed) {
    title = 'Couldn’t save combo words';
    subtitle = 'No words were moved from your queue. Check your connection and try again.';
    midStatValue = '0';
    midStatLabel = 'words added';
    bannerText = 'Your queued words are still safe.';
  } else if (isCombo) {
    title = comboAddedCount === 1 ? `${effectiveAddedWords[0]} added` : `${comboAddedCount} words added`;
    subtitle = effectiveKeptCount > 0
      ? `${effectiveAddedWords.join(', ')} saved · ${effectiveKeptCount} kept in queue`
      : `${effectiveAddedWords.join(', ')} activated together`;
    midStatValue = `${comboAddedCount}`;
    midStatLabel = comboAddedCount === 1 ? 'word added' : 'words added';
    bannerText = '✓ First review scheduled for tomorrow.';
  } else if (wordSaveFailed && testedCount === 0) {
    title = `Couldn't save ${targetWord}`;
    subtitle = `Your sentences for "${targetWord}" couldn’t be saved. Check your connection and try again.`;
    midStatValue = '0';
    midStatLabel = 'word added';
    bannerText = 'Your word stayed in the queue.';
  } else if (isWordOnly) {
    title = `${targetWord} added`;
    subtitle = canWriteMoreNow || sentencesWritten === 1
      ? '1 sentence recorded · 2 more unlock on Day 3 & Day 7'
      : '3 practice sentences recorded';
    midStatValue = '1';
    midStatLabel = 'word added';
    bannerText = '✓ First review scheduled for tomorrow.';
  } else if (testedCount > 0) {
    title = 'Session complete';
    subtitle = `${correctCount} of ${testedCount} recalled (${accuracy}%)`;
    midStatValue = testedCount;
    midStatLabel = 'reviewed';
    bannerText = '✓ Every reviewed word moved up an SRS interval!';
  }

  const remainingCount = Array.isArray(remainingQueueWords) ? remainingQueueWords.length : 0;
  const showAddNext = remainingCount >= 1 && (isWordOnly || isCombo);
  const showComboNext = remainingCount >= 2 && (isWordOnly || isCombo);

  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        flex: '1 0 auto',
        maxWidth: '480px',
        margin: '0 auto',
        padding: '20px 20px calc(32px + env(safe-area-inset-bottom, 0px))',
        color: 'var(--fg)'
      }}
    >
      {/* Particle Confetti Canvas */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 20,
          width: '100%',
          height: '100%'
        }}
      />

      {/* Completion Circle & Title */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: '14px',
          marginTop: '10px'
        }}
        className="dn-top"
      >
        <svg className="ring-pop" width="72" height="72" viewBox="0 0 132 132" role="img" aria-label="Complete">
          <circle
            cx="66"
            cy="66"
            r="58"
            fill="none"
            stroke="#7C88FF"
            strokeWidth="10"
            transform="rotate(-90 66 66)"
          />
          <path
            d="M44 67l14 14 30-31"
            fill="none"
            stroke="#F4F3F0"
            strokeWidth="9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>

        <div>
          <h2
            style={{
              margin: 0,
              fontSize: '28px',
              fontWeight: 700,
              letterSpacing: '-0.02em',
              lineHeight: 1.15
            }}
            className="rise"
          >
            {title}
          </h2>
          <span
            style={{
              fontSize: '15px',
              color: 'var(--fg3)',
              marginTop: '4px',
              display: 'block'
            }}
            className="rise"
          >
            {subtitle}
          </span>
        </div>
      </div>

      {/* Stats Summary Tiles */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: '10px',
          margin: '24px 0 16px'
        }}
        className="dstats"
      >
        <div
          style={{
            background: 'var(--card2)',
            border: '1px solid var(--line)',
            borderRadius: '16px',
            padding: '14px 10px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px'
          }}
          className="rise"
        >
          <b className="num" style={{ fontSize: '24px', fontWeight: 700, color: 'var(--acc2)' }}>
            {accuracy === null ? '–' : `${accuracy}%`}
          </b>
          <span style={{ fontSize: '12px', color: 'var(--mute)' }}>accuracy</span>
        </div>

        <div
          style={{
            background: 'var(--card2)',
            border: '1px solid var(--line)',
            borderRadius: '16px',
            padding: '14px 10px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px'
          }}
          className="rise"
        >
          <b className="num" style={{ fontSize: '24px', fontWeight: 700 }}>
            {midStatValue}
          </b>
          <span style={{ fontSize: '12px', color: 'var(--mute)' }}>
            {midStatLabel}
          </span>
        </div>

        <div
          style={{
            background: 'var(--card2)',
            border: '1px solid var(--line)',
            borderRadius: '16px',
            padding: '14px 10px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px'
          }}
          className="rise"
        >
          <b className="num" style={{ fontSize: '24px', fontWeight: 700, color: 'var(--ok)' }}>
            {nextReview ? nextReview.replace('Next review in ', '') : '–'}
          </b>
          <span style={{ fontSize: '12px', color: 'var(--mute)' }}>next review</span>
        </div>
      </div>

      {/* Needs Focus Section (if any misses) */}
      {misses.length > 0 ? (
        <section
          style={{
            background: 'var(--card2)',
            borderRadius: '16px',
            border: '1px solid var(--line)',
            padding: '14px',
            marginBottom: '16px'
          }}
          className="rise"
          aria-label="Needs focus"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 600, color: 'var(--org2)', marginBottom: '8px' }}>
            <span>Needs focus · {misses.length}</span>
            <span style={{ color: 'var(--mute)', fontWeight: 400 }}>back to day 1</span>
          </div>
          {misses.map((m, idx) => (
            <div
              key={idx}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '6px 0',
                borderTop: idx > 0 ? '1px solid var(--line)' : 'none',
                fontSize: '14px'
              }}
            >
              <b className="serif" style={{ fontStyle: 'italic', fontWeight: 500 }}>
                {m.word || m.id}
              </b>
              <span style={{ color: 'var(--fg3)', fontSize: '13px' }}>due tomorrow</span>
            </div>
          ))}
        </section>
      ) : (
        <div
          style={{
            padding: '14px',
            borderRadius: '14px',
            background: (wordSaveFailed || addonSaveFailed || comboSaveFailed) ? 'var(--orgbg)' : 'var(--okbg)',
            color: (wordSaveFailed || addonSaveFailed || comboSaveFailed) ? 'var(--org2)' : 'var(--ok)',
            fontSize: '14px',
            textAlign: 'center',
            marginBottom: '16px'
          }}
          className="rise"
        >
          {bannerText}
        </div>
      )}

      {/* Optional spaced-production follow-up after reviews */}
      {nextAddonOffer?.wordData?.word && nextAddonOffer?.slot && (
        <button
          type="button"
          onClick={() => onAddAddonSentence(nextAddonOffer)}
          style={{
            width: '100%',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '12px 14px',
            marginBottom: '14px',
            borderRadius: '14px',
            background: 'var(--accbg)',
            border: '1px solid rgba(124, 136, 255, 0.3)',
            color: 'var(--fg)',
            fontSize: '14px',
            cursor: 'pointer',
            fontFamily: 'inherit',
            textAlign: 'left'
          }}
        >
          <span>
            Optional: add a <strong>{SLOT_LABEL[nextAddonOffer.slot] || 'bonus'}</strong> sentence for{' '}
            <strong className="serif" style={{ fontStyle: 'italic' }}>{nextAddonOffer.wordData.word}</strong>
          </span>
          <span style={{ color: 'var(--acc2)', fontWeight: 600, marginLeft: '10px', flex: 'none' }}>+1 →</span>
        </button>
      )}

      <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {misses.length > 0 && (
          <Button
            variant="light"
            size="default"
            onClick={onReviewWeak}
          >
            Practice the {misses.length} weak word{misses.length > 1 ? 's' : ''}
          </Button>
        )}

        {canWriteMoreNow && !addonSavedOk && (
          <Button
            variant="light"
            size="default"
            onClick={onWriteMoreNow}
          >
            Write 2 more now
          </Button>
        )}

        {(showComboNext || showAddNext) && (
          <div style={{ display: 'grid', gridTemplateColumns: showComboNext && showAddNext ? '1fr 1fr' : '1fr', gap: '10px' }}>
            {showComboNext && (
              <Button variant="off" size="default" onClick={onComboNext}>
                Combo next {Math.min(3, remainingCount)}
              </Button>
            )}
            {showAddNext && (
              <Button variant="off" size="default" onClick={onAddNextWord}>
                Add next word
              </Button>
            )}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <Button
            variant="grey"
            size="default"
            onClick={onClose}
          >
            Done
          </Button>
          <Button
            variant="grey"
            size="default"
            onClick={onGoToWords}
          >
            See my words
          </Button>
        </div>

        <button
          type="button"
          onClick={handleExport}
          style={{
            alignSelf: 'center',
            fontSize: '13.5px',
            color: 'var(--acc2)',
            background: 'none',
            border: 'none',
            padding: '8px 12px',
            cursor: 'pointer'
          }}
        >
          Export my question bank (.xls)
        </button>
      </div>
    </div>
  );
}

export default Done;
