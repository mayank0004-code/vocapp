import React, { useState, useEffect, useRef } from 'react';
import { m, AnimatePresence } from 'framer-motion';

let toastSeq = 0;

// Global toast trigger event. `text` may be a string or a React node; it is
// rendered as content, never as HTML, so user words can't inject markup.
export function showToast(text, action, onAction) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('vocapp:toast', {
      detail: { text, action, onAction, id: `${Date.now()}-${++toastSeq}` }
    }));
  }
}

export function ToastContainer() {
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    const handleToast = (e) => {
      const { text, action, onAction, id } = e.detail;
      setToasts(prev => [...prev.slice(-1), { id, text, action, onAction }]); // keep max 2 toasts
    };

    window.addEventListener('vocapp:toast', handleToast);
    return () => window.removeEventListener('vocapp:toast', handleToast);
  }, []);

  const removeToast = (id) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        bottom: 'calc(96px + env(safe-area-inset-bottom, 0px))',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 300,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '8px',
        pointerEvents: 'none',
        width: 'calc(100% - 32px)',
        maxWidth: '380px'
      }}
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <ToastItem
            key={t.id}
            toast={t}
            onDismiss={removeToast}
          />
        ))}
      </AnimatePresence>
    </div>
  );
}

function ToastItem({ toast, onDismiss }) {
  const onDismissRef = useRef(onDismiss);
  useEffect(() => { onDismissRef.current = onDismiss; }, [onDismiss]);

  // One timer per toast: a newer toast arriving must not restart this one.
  useEffect(() => {
    const timeout = setTimeout(() => onDismissRef.current(toast.id), toast.action ? 4500 : 2600);
    return () => clearTimeout(timeout);
  }, [toast.id, toast.action]);

  return (
    <m.div
      layout
      initial={{ opacity: 0, y: 20, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 12, scale: 0.96, transition: { duration: 0.18 } }}
      transition={{ type: 'spring', stiffness: 350, damping: 28 }}
      style={{
        background: 'rgba(30, 30, 34, 0.92)',
        backdropFilter: 'blur(20px) saturate(180%)',
        WebkitBackdropFilter: 'blur(20px) saturate(180%)',
        border: '1px solid var(--line)',
        borderRadius: '16px',
        boxShadow: '0 12px 36px rgba(0,0,0,0.5)',
        padding: '12px 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        width: '100%',
        pointerEvents: 'auto',
        fontSize: '14.5px',
        color: 'var(--fg)',
        fontWeight: 500
      }}
    >
      <span style={{ minWidth: 0, flex: 1 }}>{toast.text}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
        {toast.action && (
          <button
            type="button"
            onClick={() => {
              if (toast.onAction) toast.onAction();
              onDismiss(toast.id);
            }}
            className="press"
            style={{
              background: 'var(--card3)',
              color: 'var(--acc2)',
              padding: '6px 12px',
              borderRadius: '10px',
              fontSize: '13.5px',
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            {toast.action}
          </button>
        )}
        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          aria-label="Dismiss notification"
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--fg3)',
            fontSize: '16px',
            lineHeight: 1,
            padding: '4px 6px',
            cursor: 'pointer',
            borderRadius: '8px'
          }}
        >
          ×
        </button>
      </div>
    </m.div>
  );
}

export default ToastContainer;
