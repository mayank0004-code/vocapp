import React, { useEffect, useId, useRef, useState } from 'react';
import { reportCachedItem } from '../services/ai';
import { showToast } from './Toast';

const REASON_LABELS = {
  wrong_definition: 'Wrong definition or meaning',
  typo_or_grammar: 'Typo or grammar error',
  answer_leak: 'Hint gives away the answer',
  wrong_pillar: 'Wrong skill category',
  offensive: 'Inappropriate or offensive',
  other: 'Something else'
};

function defaultReasonsFor(collection) {
  if (collection === 'dictionary_cache' || collection === 'word_aliases') {
    return ['wrong_definition', 'typo_or_grammar', 'offensive', 'other'];
  }
  if (collection === 'exercise_pool' || collection === 'cloze_pool') {
    return ['typo_or_grammar', 'answer_leak', 'wrong_pillar', 'offensive', 'other'];
  }
  if (collection === 'flashcard_cache' || collection === 'practice_hints_cache') {
    return ['wrong_definition', 'answer_leak', 'typo_or_grammar', 'offensive', 'other'];
  }
  return ['wrong_definition', 'typo_or_grammar', 'answer_leak', 'wrong_pillar', 'offensive', 'other'];
}

/**
 * Inline disclosure button for flagging shared cached items.
 * Never nests a <Sheet> (avoids Sheet.jsx global Escape collisions).
 * Strictly requires explicit cacheRef.{collection, id} — returns null otherwise.
 */
export function ReportIssueButton({
  cacheRef,
  label = 'Report an issue',
  reasons = null,
  onQuarantined = null,
  useToast = true,
  style = {}
}) {
  const collection = cacheRef?.collection;
  const docId = cacheRef?.id;
  const cacheKey = collection && docId ? `${collection}:${docId}` : '';

  const [open, setOpen] = useState(false);
  const [selectedReason, setSelectedReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [reported, setReported] = useState(false);

  const triggerRef = useRef(null);
  const panelId = useId();
  const availableReasons = Array.isArray(reasons) && reasons.length > 0
    ? reasons.filter((r) => Boolean(REASON_LABELS[r]))
    : defaultReasonsFor(collection);

  useEffect(() => {
    setOpen(false);
    setSelectedReason(availableReasons[0] || 'other');
    setNote('');
    setBusy(false);
    setStatusMsg('');
    setErrorMsg('');
    setReported(false);
    // Reset only when the underlying cached item changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  if (!cacheKey) return null;

  const closeAndRefocus = () => {
    setOpen(false);
    setErrorMsg('');
    triggerRef.current?.focus?.();
  };

  const handlePanelKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeAndRefocus();
    }
  };

  const notify = (msg) => {
    if (useToast) showToast(msg);
    setStatusMsg(msg);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy || reported) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await reportCachedItem(
        collection,
        docId,
        selectedReason || availableReasons[0] || 'other',
        note.trim().slice(0, 200)
      );
      if (res?.duplicate) {
        notify('You’ve already reported this item.');
        setReported(true);
        setOpen(false);
      } else if (res?.status === 'quarantined') {
        notify('Thanks! This item has been pulled for review.');
        setReported(true);
        setOpen(false);
        onQuarantined?.();
      } else {
        notify('Thanks — we’ve flagged this for review.');
        setReported(true);
        setOpen(false);
      }
    } catch (err) {
      console.error('Report failed:', err);
      setErrorMsg('Couldn’t send your report. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ width: '100%', ...style }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={label}
          disabled={reported}
          onClick={() => {
            if (reported) return;
            setErrorMsg('');
            setOpen((prev) => {
              if (!prev && !selectedReason) setSelectedReason(availableReasons[0] || 'other');
              return !prev;
            });
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            minHeight: '44px',
            padding: '0 12px',
            borderRadius: '10px',
            border: 0,
            background: 'transparent',
            color: reported ? 'var(--ok, #4CC38A)' : 'var(--mute, var(--text-secondary, #8E8E93))',
            fontSize: '13px',
            fontWeight: 500,
            cursor: reported ? 'default' : 'pointer'
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
            <line x1="4" y1="22" x2="4" y2="15" />
          </svg>
          <span>{reported ? (statusMsg || 'Reported') : label}</span>
        </button>
      </div>

      {open && (
        <form
          id={panelId}
          onSubmit={handleSubmit}
          onKeyDown={handlePanelKeyDown}
          style={{
            marginTop: '8px',
            padding: '14px',
            borderRadius: '14px',
            background: 'var(--card2, rgba(255,255,255,0.06))',
            border: '1px solid var(--line, rgba(255,255,255,0.12))',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            textAlign: 'left'
          }}
        >
          <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--fg, var(--text-primary, #F4F3F0))' }}>
            What looks off?
          </span>

          <div role="radiogroup" aria-label="Issue reason" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {availableReasons.map((reasonKey) => {
              const checked = (selectedReason || availableReasons[0]) === reasonKey;
              return (
                <label
                  key={reasonKey}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    minHeight: '36px',
                    padding: '6px 10px',
                    borderRadius: '10px',
                    background: checked ? 'var(--accbg, rgba(75,87,232,0.18))' : 'transparent',
                    color: 'var(--fg2, var(--text-secondary, #D1D1D6))',
                    fontSize: '13.5px',
                    cursor: 'pointer'
                  }}
                >
                  <input
                    type="radio"
                    name={`report-reason-${panelId}`}
                    value={reasonKey}
                    checked={checked}
                    onChange={() => setSelectedReason(reasonKey)}
                    style={{ accentColor: 'var(--acc, #4B57E8)' }}
                  />
                  <span>{REASON_LABELS[reasonKey]}</span>
                </label>
              );
            })}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 200))}
              maxLength={200}
              rows={2}
              placeholder="Optional note (no personal info, please)"
              aria-label="Optional issue note"
              style={{
                width: '100%',
                borderRadius: '10px',
                border: '1px solid var(--line, rgba(255,255,255,0.14))',
                background: 'var(--card, rgba(0,0,0,0.2))',
                color: 'var(--fg, var(--text-primary, #F4F3F0))',
                padding: '8px 10px',
                fontSize: '13.5px',
                lineHeight: 1.4,
                resize: 'vertical',
                userSelect: 'text',
                WebkitUserSelect: 'text'
              }}
            />
            <span style={{ fontSize: '11.5px', color: 'var(--mute, var(--text-secondary, #8E8E93))', textAlign: 'right' }}>
              {note.length}/200
            </span>
          </div>

          {errorMsg && (
            <div role="alert" style={{ fontSize: '13px', color: 'var(--bad, #FF6B6B)' }}>
              {errorMsg}
            </div>
          )}

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={closeAndRefocus}
              disabled={busy}
              style={{
                flex: 1,
                minHeight: '40px',
                borderRadius: '10px',
                border: '1px solid var(--line, rgba(255,255,255,0.12))',
                background: 'transparent',
                color: 'var(--fg2, var(--text-secondary, #D1D1D6))',
                fontSize: '14px',
                fontWeight: 500,
                cursor: 'pointer'
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              style={{
                flex: 1,
                minHeight: '40px',
                borderRadius: '10px',
                border: 0,
                background: 'var(--pri, #F4F3F0)',
                color: '#0B0B0D',
                fontSize: '14px',
                fontWeight: 600,
                cursor: busy ? 'default' : 'pointer',
                opacity: busy ? 0.65 : 1
              }}
            >
              {busy ? 'Sending…' : 'Send report'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export default ReportIssueButton;
