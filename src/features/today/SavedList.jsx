import React, { useState, useRef, useEffect } from 'react';
import { m, AnimatePresence, useMotionValue, useTransform, animate } from 'framer-motion';
import { springs } from '../../motion/springs';
import Button from '../../ui/Button';
import { showToast } from '../../ui/Toast';
import { triggerHaptic } from '../../motion/haptics';
import { deletePendingWord, restorePendingWord, restoreArchivedWord } from '../../services/db';
import { useData } from '../../data/DataProvider';
import { formatWhen, archivePhrase } from './when';
import { pickSmartCombo } from '../session/comboPairing';

const REVEAL = 96; // px the row rests open at to show the Remove button

function SavedRow({ item, onPractice, onOpenDetails, onRemove, isArchived = false, onRestore = null }) {
  // Motion value, not state: tracking the drag must not re-render the row
  const x = useMotionValue(0);
  // The red action layer only exists visually while the row is pulled, so it
  // can't bleed around the row's rounded corners at rest.
  const actionOpacity = useTransform(x, [-24, 0], [1, 0]);
  const draggedRef = useRef(false);
  const isArchivingSoon = !isArchived && typeof item.daysUntilArchive === 'number' && item.daysUntilArchive <= 2;

  const savedWhen = formatWhen(item.createdAt);
  const dueLabel = isArchived
    ? (savedWhen ? `Archived · saved ${savedWhen}` : 'Archived')
    : isArchivingSoon
    ? archivePhrase(item.daysUntilArchive).replace(/^a/, 'A')
    : savedWhen ? `Saved ${savedWhen}` : 'Saved for later';

  const settle = (to, velocity = 0) => animate(x, to, { ...springs.springBack, velocity });

  return (
    <div
      style={{
        position: 'relative',
        borderRadius: '16px',
        overflow: 'hidden',
        isolation: 'isolate'
      }}
      className="srow"
    >
      {/* Background Red Delete Action */}
      <m.button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        style={{
          opacity: actionOpacity,
          position: 'absolute',
          inset: 0,
          width: '100%',
          background: '#E5484D',
          display: 'flex',
          justifyContent: 'flex-end',
          alignItems: 'center',
          paddingRight: '20px',
          color: '#fff',
          fontWeight: 600,
          fontSize: '14.5px',
          cursor: 'pointer'
        }}
        onClick={() => onRemove(item)}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ marginRight: '6px' }}
        >
          <path d="M3 6h18m-2 0v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6m3 0V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
        </svg>
        <span>Remove</span>
      </m.button>

      {/* Foreground Draggable Surface */}
      <m.div
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: -REVEAL - 40, right: 0 }}
        dragElastic={{ left: 0.35, right: 0.04 }}
        dragMomentum={false}
        onDragStart={() => { draggedRef.current = true; }}
        onDragEnd={(_, info) => {
          // Reset after this gesture's click has been dispatched
          setTimeout(() => { draggedRef.current = false; }, 0);
          const offset = x.get();
          const vx = info.velocity.x;
          if (offset < -REVEAL - 30 || vx < -900) {
            triggerHaptic('medium');
            onRemove(item);
          } else if (offset < -REVEAL / 2 || vx < -300) {
            triggerHaptic('light');
            settle(-REVEAL, vx);
          } else {
            settle(0, vx);
          }
        }}
        style={{
          x,
          position: 'relative',
          background: '#1B1B1E',
          borderRadius: '16px',
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          cursor: 'pointer',
          userSelect: 'none',
          WebkitUserSelect: 'none'
        }}
        className="srow-fg"
        onClick={() => {
          if (draggedRef.current) return;
          // A tap on an open row closes it instead of navigating
          if (x.get() < -4) {
            settle(0);
            return;
          }
          onOpenDetails(item);
        }}
      >
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <span
            className="serif"
            style={{
              fontSize: '20px',
              fontStyle: 'italic',
              fontWeight: 400,
              color: 'var(--fg)',
              letterSpacing: '-0.01em',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap'
            }}
          >
            {item.word}
          </span>
          <span
            style={{
              fontSize: '13px',
              color: isArchivingSoon ? 'var(--org2)' : 'var(--mute)',
              fontWeight: isArchivingSoon ? 500 : 400
            }}
          >
            {dueLabel}
          </span>
        </div>

        {isArchived && onRestore && (
          <Button
            variant="ghost"
            size="xs"
            onClick={(e) => {
              e.stopPropagation();
              onRestore(item);
            }}
            style={{ flex: 'none', height: '32px', padding: '0 10px', fontSize: '12.5px', color: 'var(--acc2)', border: '1px solid rgba(124,136,255,0.35)' }}
          >
            Restore
          </Button>
        )}
        <Button
          variant="grey"
          size="xs"
          onClick={(e) => {
            e.stopPropagation();
            onPractice(item);
          }}
          style={{ flex: 'none', height: '32px', padding: '0 12px', fontSize: '13px' }}
        >
          Practice
        </Button>
        <button
          type="button"
          className="press"
          onClick={(e) => {
            e.stopPropagation();
            onRemove(item);
          }}
          aria-label={`Remove ${item.word} from saved for later`}
          style={{
            width: '32px',
            height: '32px',
            borderRadius: '16px',
            background: 'transparent',
            border: '1px solid var(--line)',
            color: 'var(--mute)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flex: 'none'
          }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </m.div>
    </div>
  );
}

export function SavedList({
  savedWords = [],
  archivedWords = [],
  onPractice = () => {},
  onComboWrite = null,
  onOpenWord = () => {}
}) {
  const { currentUser } = useData();
  const [removedIds, setRemovedIds] = useState(new Set());
  const [showArchived, setShowArchived] = useState(false);

  const handleRestoreArchived = (item) => {
    if (!currentUser?.uid) return;
    const wordKey = item.id || item.word;
    triggerHaptic('success');
    restoreArchivedWord(currentUser.uid, wordKey)
      .then(() => showToast(<span>Restored <em className="serif">{item.word}</em> to your queue</span>))
      .catch((err) => {
        console.error('Failed to restore archived word:', err);
        showToast(<span>Couldn’t restore <em className="serif">{item.word}</em>. Try again.</span>);
      });
  };

  // Optimistic: hide the row, delete in the background (the local cache drops
  // it at once) and offer Undo straight away rather than after the server ack.
  const handleRemove = (item) => {
    if (!currentUser?.uid) return;
    const wordKey = item.id || item.word;
    if (removedIds.has(wordKey)) return;

    setRemovedIds(prev => new Set(prev).add(wordKey));
    triggerHaptic('success');

    deletePendingWord(currentUser.uid, wordKey).catch((err) => {
      console.error('Failed to remove saved word:', err);
      setRemovedIds(prev => {
        const next = new Set(prev);
        next.delete(wordKey);
        return next;
      });
      showToast(<span>Couldn’t remove <em className="serif">{item.word}</em>. Try again.</span>);
    });

    showToast(
      <span>Removed <em className="serif">{item.word}</em> from saved</span>,
      'Undo',
      () => {
        setRemovedIds(prev => {
          const next = new Set(prev);
          next.delete(wordKey);
          return next;
        });
        restorePendingWord(currentUser.uid, item)
          .then(() => triggerHaptic('light'))
          .catch((err) => {
            console.error('Failed to restore saved word:', err);
            showToast(<span>Couldn’t restore <em className="serif">{item.word}</em></span>);
          });
      }
    );
  };

  // Once the listener confirms a row is gone, forget it was hidden, so the
  // same word saved again later shows up instead of staying invisible.
  // Check BOTH active and archived lists so deleting an archived word stays hidden.
  useEffect(() => {
    if (removedIds.size === 0) return;
    const present = new Set([...savedWords, ...archivedWords].map(w => w.id || w.word));
    const stale = [...removedIds].filter(k => !present.has(k));
    if (stale.length === 0) return;
    setRemovedIds(prev => {
      const next = new Set(prev);
      stale.forEach(k => next.delete(k));
      return next;
    });
  }, [savedWords, archivedWords, removedIds]);

  const visibleList = savedWords.filter(w => !removedIds.has(w.id || w.word));
  const visibleArchived = archivedWords.filter(w => !removedIds.has(w.id || w.word));

  return (
    <section
      style={{
        margin: '12px 16px 0',
        borderRadius: '20px',
        padding: '6px 6px 12px',
        background: 'var(--card)',
        border: '1px solid var(--line)'
      }}
      className="card savedc"
      aria-label="Saved for later"
    >
      {/* Mobile-safe stacked header */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
          padding: '12px 14px 8px'
        }}
        className="hd"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <b style={{ fontSize: '15px', fontWeight: 600 }}>
            Saved for later · {visibleList.length}
          </b>
          {onComboWrite && visibleList.length >= 2 && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => onComboWrite(pickSmartCombo(visibleList, 3))}
              style={{
                width: 'auto',
                flex: 'none',
                height: '30px',
                padding: '0 12px',
                fontSize: '12.5px',
                fontWeight: 600,
                background: 'var(--accbg)',
                color: 'var(--acc2)',
                border: '1px solid rgba(124,136,255,0.3)'
              }}
            >
              Combo write
            </Button>
          )}
        </div>
        <span style={{ fontSize: '12.5px', color: 'var(--mute)' }}>
          Moves to archive after 14 days untouched
        </span>
      </div>

      {/* List items */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '6px'
        }}
        className="slist"
      >
        {visibleList.length === 0 ? (
          <div
            style={{
              padding: '20px 16px',
              textAlign: 'center',
              color: 'var(--mute)',
              fontSize: '14px',
              lineHeight: 1.5
            }}
          >
            {visibleArchived.length > 0
              ? 'Active queue is clear — older words are in Archive below.'
              : 'No saved words. Use “Save for later” after looking up a word.'}
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {visibleList.map((item) => (
              <m.div
                key={item.id || item.word}
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0, marginBottom: -6 }}
                transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
              >
                <SavedRow
                  item={item}
                  onPractice={() => onPractice(item)}
                  onOpenDetails={() => onOpenWord(item)}
                  onRemove={handleRemove}
                />
              </m.div>
            ))}
          </AnimatePresence>
        )}
      </div>

      {/* Collapsed Archived section (>14 days untouched, never deleted) */}
      {visibleArchived.length > 0 && (
        <div style={{ marginTop: '10px', borderTop: '0.5px solid var(--line)', paddingTop: '8px' }}>
          <button
            type="button"
            onClick={() => setShowArchived(prev => !prev)}
            aria-expanded={showArchived}
            style={{
              width: '100%',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '8px 14px',
              background: 'transparent',
              border: 'none',
              color: 'var(--fg3)',
              fontSize: '13.5px',
              fontWeight: 600,
              cursor: 'pointer',
              fontFamily: 'inherit'
            }}
          >
            <span>Archived · {visibleArchived.length}</span>
            <span style={{ fontSize: '12px', color: 'var(--mute)' }}>{showArchived ? 'Hide' : 'Show'}</span>
          </button>
          {showArchived && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
              {visibleArchived.map((item) => (
                <SavedRow
                  key={item.id || item.word}
                  item={item}
                  isArchived={true}
                  onRestore={handleRestoreArchived}
                  onPractice={() => onPractice(item)}
                  onOpenDetails={() => onOpenWord(item)}
                  onRemove={handleRemove}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Swipe Hint */}
      {visibleList.length > 0 && (
        <div
          style={{
            fontSize: '12.5px',
            color: 'var(--mute)',
            padding: '10px 14px 2px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px'
          }}
          className="hint"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M19 12H5m6-6-6 6 6 6" />
          </svg>
          Swipe a word left to remove it
        </div>
      )}
    </section>
  );
}

export default SavedList;
