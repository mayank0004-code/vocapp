import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { m, AnimatePresence } from 'framer-motion';
import { springs, EASE } from '../../motion/springs';
import { haptics } from '../../motion/haptics';
import { registerOpenSheet } from '../../ui/sheetState';

const STORY_MS = 5000;
const HOLD_MS = 220; // a press longer than this pauses instead of tapping

export function StoriesViewer({
  stories = [],
  initialIndex = 0,
  isOpen = false,
  onClose = () => {},
  onAction = () => {}
}) {
  // Rendered at the document root so the viewer covers all app chrome.
  return createPortal(
    <AnimatePresence>
      {isOpen && stories.length > 0 && (
        <ViewerBody
          key="stories"
          stories={stories}
          initialIndex={initialIndex}
          onClose={onClose}
          onAction={onAction}
        />
      )}
    </AnimatePresence>,
    document.body
  );
}

function ViewerBody({ stories, initialIndex, onClose, onAction }) {
  const [currentIndex, setCurrentIndex] = useState(() => Math.min(initialIndex, stories.length - 1));
  const [isPaused, setIsPaused] = useState(false);
  const pressRef = useRef(null); // { timer, held }
  const draggedRef = useRef(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  const index = Math.min(currentIndex, stories.length - 1);
  const currentStory = stories[index];

  // Tab bar and page shortcuts stand down while the viewer is up
  useEffect(() => registerOpenSheet(), []);

  const goNext = () => {
    if (index < stories.length - 1) setCurrentIndex(index + 1);
    else onCloseRef.current();
  };
  const goPrev = () => {
    // On the first story a back-tap restarts it, like Instagram
    setCurrentIndex(index > 0 ? index - 1 : 0);
  };

  const goNextRef = useRef(goNext);
  goNextRef.current = goNext;
  const goPrevRef = useRef(goPrev);
  goPrevRef.current = goPrev;

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); onCloseRef.current(); }
      else if (e.key === 'ArrowRight') goNextRef.current();
      else if (e.key === 'ArrowLeft') goPrevRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => () => clearTimeout(pressRef.current?.timer), []);

  const handlePointerDown = () => {
    clearTimeout(pressRef.current?.timer);
    const press = { held: false, timer: null };
    press.timer = setTimeout(() => {
      press.held = true;
      setIsPaused(true);
    }, HOLD_MS);
    pressRef.current = press;
  };

  const endPress = () => {
    const press = pressRef.current;
    if (press) clearTimeout(press.timer);
    setIsPaused(false);
    return press;
  };

  // Tap left third = back, elsewhere = forward. A hold only pauses; a drag
  // only dismisses. Neither counts as a tap.
  const handleTap = (e) => {
    const press = pressRef.current;
    pressRef.current = null;
    if (draggedRef.current || press?.held) return;
    const rect = e.currentTarget.getBoundingClientRect();
    haptics.tap();
    if (e.clientX - rect.left < rect.width * 0.35) goPrev();
    else goNext();
  };

  return (
    <m.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.2, ease: EASE } }}
      transition={{ duration: 0.2 }}
      style={{
        position: 'fixed',
        inset: 0,
        background: '#000000',
        zIndex: 210,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        userSelect: 'none',
        WebkitUserSelect: 'none'
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Stories"
    >
      <m.div
        initial={{ scale: 0.92, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0, transition: { duration: 0.2, ease: EASE } }}
        transition={springs.sheet}
        drag="y"
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.7 }}
        dragDirectionLock
        onDragStart={() => {
          draggedRef.current = true;
          endPress();
        }}
        onDragEnd={(_, info) => {
          setTimeout(() => { draggedRef.current = false; }, 0);
          if (info.offset.y > 110 || info.velocity.y > 600) onCloseRef.current();
        }}
        onPointerDown={handlePointerDown}
        onPointerUp={endPress}
        onPointerCancel={endPress}
        onClick={handleTap}
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: '430px',
          height: '100%',
          maxHeight: '844px',
          background: 'linear-gradient(180deg, #1A1A1E 0%, #101012 100%)',
          display: 'flex',
          flexDirection: 'column',
          padding: '16px',
          touchAction: 'none',
          cursor: 'pointer'
        }}
      >
        {/* Top Segmented Progress Bars (the active one is a CSS animation,
            so the viewer doesn't re-render while it fills) */}
        <div style={{ display: 'flex', gap: '4px', height: '3px', marginTop: 'calc(var(--sb) + 8px)' }}>
          {stories.map((story, idx) => (
            <div
              key={story.id || idx}
              style={{
                flex: 1,
                height: '100%',
                background: 'rgba(255, 255, 255, 0.25)',
                borderRadius: '2px',
                overflow: 'hidden'
              }}
            >
              {idx < index && <div style={{ height: '100%', background: '#FFFFFF' }} />}
              {idx === index && (
                <div
                  key={`fill-${index}`}
                  className="story-progress"
                  onAnimationEnd={goNext}
                  style={{
                    height: '100%',
                    background: '#FFFFFF',
                    transformOrigin: 'left',
                    animationDuration: `${STORY_MS}ms`,
                    animationPlayState: isPaused ? 'paused' : 'running'
                  }}
                />
              )}
            </div>
          ))}
        </div>

        {/* Header Row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: '12px',
            padding: '0 4px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '18px',
                background: 'var(--card3)',
                display: 'grid',
                placeItems: 'center',
                fontFamily: 'var(--serif)',
                fontSize: '18px',
                fontStyle: 'italic',
                fontWeight: 600,
                flex: 'none'
              }}
            >
              {currentStory.avatar || (currentStory.label || '?')[0]}
            </div>
            <div style={{ minWidth: 0 }}>
              <b style={{ fontSize: '15px', color: '#FFFFFF', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{currentStory.label}</b>
              {currentStory.when && (
                <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.6)' }}>{currentStory.when}</span>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 'none' }}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsPaused((p) => !p);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="press"
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '18px',
                background: 'rgba(255, 255, 255, 0.15)',
                display: 'grid',
                placeItems: 'center',
                color: '#FFFFFF',
                cursor: 'pointer',
                flex: 'none'
              }}
              aria-label={isPaused ? 'Resume story' : 'Pause story'}
              aria-pressed={isPaused}
            >
              {isPaused ? (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <polygon points="6 4 20 12 6 20 6 4" />
                </svg>
              ) : (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <rect x="6" y="4" width="4" height="16" rx="1" />
                  <rect x="14" y="4" width="4" height="16" rx="1" />
                </svg>
              )}
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onCloseRef.current();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="press"
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '18px',
                background: 'rgba(255, 255, 255, 0.15)',
                display: 'grid',
                placeItems: 'center',
                color: '#FFFFFF',
                cursor: 'pointer',
                flex: 'none'
              }}
              aria-label="Close story"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Story Body Content */}
        <div
          key={currentStory.id || index}
          className="step-enter"
          style={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            padding: '20px 8px',
            overflow: 'hidden'
          }}
        >
          <span
            style={{
              fontSize: '12.5px',
              fontWeight: 600,
              color: 'var(--acc2)',
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              marginBottom: '8px'
            }}
          >
            {currentStory.kind}
          </span>
          <h2
            className="serif"
            style={{
              fontSize: '44px',
              fontWeight: 400,
              margin: '0 0 12px',
              lineHeight: 1.05,
              color: '#FFFFFF',
              overflowWrap: 'anywhere'
            }}
          >
            {currentStory.title || currentStory.label}
          </h2>
          {currentStory.definition && (
            <p style={{ fontSize: '18px', lineHeight: 1.45, color: 'var(--fg2)', margin: '0 0 16px' }}>
              {currentStory.definition}
            </p>
          )}
          {currentStory.example && (
            <blockquote
              className="serif"
              style={{
                margin: '0',
                padding: '12px 14px',
                borderRadius: '14px',
                background: 'rgba(255, 255, 255, 0.08)',
                fontSize: '17px',
                fontStyle: 'italic',
                lineHeight: 1.45,
                color: '#FFFFFF'
              }}
            >
              “{currentStory.example}”
            </blockquote>
          )}
          {currentStory.slip && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {currentStory.slip.orig && (
                <>
                  <p style={{ margin: 0, fontSize: '14px', color: 'rgba(255,255,255,0.7)' }}>You wrote:</p>
                  <div style={{ color: 'var(--org2)', fontFamily: 'var(--serif)', fontSize: '18px' }}>
                    ✗ {currentStory.slip.orig}
                  </div>
                </>
              )}
              {currentStory.slip.better && (
                <>
                  <p style={{ margin: '8px 0 0', fontSize: '14px', color: 'rgba(255,255,255,0.7)' }}>Better version:</p>
                  <div style={{ color: 'var(--acc3)', fontFamily: 'var(--serif)', fontSize: '18px' }}>
                    ✓ {currentStory.slip.better}
                  </div>
                </>
              )}
              {currentStory.slip.rule && (
                <p style={{ margin: '12px 0 0', fontSize: '14.5px', lineHeight: 1.45, color: 'var(--fg2)' }}>
                  {currentStory.slip.rule}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Bottom Call to Action Button */}
        <div style={{ paddingBottom: 'calc(12px + env(safe-area-inset-bottom, 0px))' }}>
          <button
            className="press"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onAction(currentStory.actionType, currentStory.data);
              onCloseRef.current();
            }}
            style={{
              height: '52px',
              width: '100%',
              borderRadius: '14px',
              background: '#FFFFFF',
              color: '#0B0B0D',
              fontWeight: 600,
              fontSize: '17px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer'
            }}
          >
            {currentStory.cta || 'Practice now'}
          </button>
        </div>
      </m.div>
    </m.div>
  );
}

export default StoriesViewer;
