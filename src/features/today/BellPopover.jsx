import React, { useEffect, useRef } from 'react';
import { m, AnimatePresence } from 'framer-motion';
import Button from '../../ui/Button';

export function BellPopover({
  isOpen = false,
  onClose = () => {},
  expiringWord = null,
  expiringCount = 0,
  onPractice = () => {}
}) {
  const popoverRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };

    const handleClickOutside = (e) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target)) {
        // Bell button itself handles toggle
        if (e.target.closest('#bellBtn')) return;
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handleClickOutside);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handleClickOutside);
    };
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <m.div
          ref={popoverRef}
          initial={{ opacity: 0, scale: 0.6, y: -6 }}
          animate={{ opacity: 1, scale: 1, y: 0, transition: { type: 'spring', stiffness: 420, damping: 30 } }}
          exit={{ opacity: 0, scale: 0.8, y: -4, transition: { duration: 0.16, ease: [0.32, 0.72, 0, 1] } }}
          className="popover open"
          style={{
            position: 'absolute',
            right: 'calc(var(--gutter, 20px) + 44px)',
            top: 'calc(100% + 2px)',
            width: '272px',
            maxWidth: 'calc(100vw - 32px)',
            zIndex: 60,
            background: 'rgba(40, 40, 44, 0.94)',
            WebkitBackdropFilter: 'blur(24px) saturate(180%)',
            backdropFilter: 'blur(24px) saturate(180%)',
            border: '0.5px solid rgba(255, 255, 255, 0.1)',
            borderRadius: '18px',
            padding: '14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            boxShadow: '0 18px 50px rgba(0, 0, 0, 0.5)',
            transformOrigin: 'calc(100% - 18px) -6px'
          }}
          role="dialog"
          aria-label="Words archiving soon"
        >
          <p style={{ margin: 0, fontSize: '15px', lineHeight: 1.4, color: 'var(--fg)' }}>
            {expiringWord ? (
              <>
                <em className="serif" style={{ fontSize: '17px', fontStyle: 'italic', fontWeight: 500, color: 'var(--fg)' }}>
                  {expiringWord.word}
                </em>{' '}
                {expiringWord.daysUntilArchive > 0
                  ? `moves to archive in ${expiringWord.daysUntilArchive} ${expiringWord.daysUntilArchive === 1 ? 'day' : 'days'}`
                  : 'is ready to move to archive'}{' '}
                if left untouched.
                {expiringCount > 1 && (
                  <span style={{ display: 'block', marginTop: '6px', fontSize: '13px', color: 'var(--mute)' }}>
                    {expiringCount - 1} more saved {expiringCount - 1 === 1 ? 'word archives' : 'words archive'} within 2 days.
                  </span>
                )}
              </>
            ) : (
              'Nothing is archiving soon. You’re all caught up.'
            )}
          </p>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: expiringWord ? '1fr 1fr' : '1fr',
              gap: '8px'
            }}
          >
            {expiringWord ? (
              <>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onPractice(expiringWord);
                  }}
                >
                  Practice now
                </Button>
                <Button variant="ghost" size="sm" onClick={onClose}>
                  Later
                </Button>
              </>
            ) : (
              <Button variant="ghost" size="sm" onClick={onClose} style={{ gridColumn: '1/-1' }}>
                OK
              </Button>
            )}
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}

export default BellPopover;
