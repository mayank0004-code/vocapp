import React, { useState } from 'react';
import { useEdgeBack } from '../../motion/useEdgeBack';
import { useVault } from '../../data/DataProvider';
import SwipeTabs from '../../ui/SwipeTabs';
import Button from '../../ui/Button';
import NavBar from '../../ui/NavBar';
import { PILLAR_KEYS, PILLARS, pillarOfMistake } from './craft';

const DAY_MS = 24 * 60 * 60 * 1000;

/** "today" / "yesterday" / "3d ago" / "12 Mar" from an epoch-ms (or Firestore Timestamp) value. */
function formatWhen(value) {
  const ms = typeof value === 'number' ? value : value?.toMillis?.() ?? (value ? new Date(value).getTime() : NaN);
  if (!Number.isFinite(ms)) return '';
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  if (ms >= startOfToday.getTime()) return 'today';
  const days = Math.ceil((startOfToday.getTime() - ms) / DAY_MS);
  if (days <= 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

const EMPTY_COPY = [
  'No slips yet. Mistakes from Practice drills and word writing land here.',
  'Nothing to fix. Every slip is fixed.',
  'No fixed slips yet. Fix one to see it here.'
];

export function VaultPage({ onBack, onFixMistake = () => {}, backLabel = 'Practice' }) {
  const containerRef = useEdgeBack({ onPop: onBack, enabled: true });
  const { allMistakes = [], openMistakes = [], fixedMistakes = [] } = useVault();
  const [activeTab, setActiveTab] = useState(0);
  const [pillarFilter, setPillarFilter] = useState('all');
  const [revealedIds, setRevealedIds] = useState(() => new Set());

  const tabs = [
    { id: 'all', label: 'All', count: allMistakes.length },
    { id: 'to-fix', label: 'To fix', count: openMistakes.length },
    { id: 'fixed', label: 'Fixed', count: fixedMistakes.length }
  ];

  const tabList = activeTab === 0
    ? allMistakes
    : activeTab === 1
    ? openMistakes
    : fixedMistakes;

  const currentList = pillarFilter === 'all'
    ? tabList
    : tabList.filter((m) => pillarOfMistake(m) === pillarFilter);

  const toggleReveal = (id) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div
      ref={containerRef}
      style={{
        minHeight: '100%',
        background: 'var(--bg)',
        color: 'var(--fg)',
        fontFamily: 'var(--sans)',
        paddingBottom: '80px'
      }}
    >
      <NavBar backLabel={backLabel} onBack={onBack} title="Mistake Vault" />

      {/* Main Content */}
      <div style={{ padding: '20px 20px 0', maxWidth: '720px', margin: '0 auto' }}>
        <h1
          style={{
            margin: '0 0 4px',
            fontSize: '32px',
            fontWeight: 700,
            letterSpacing: '-0.02em'
          }}
        >
          Mistake Vault
        </h1>
        <p style={{ margin: '0 0 16px', fontSize: '15px', color: 'var(--fg3)', lineHeight: 1.45 }}>
          Every slip from Practice drills and word writing. Try fixing a slip yourself before revealing the answer.
        </p>

        {/* Tab Selector */}
        <div style={{ marginBottom: '12px' }}>
          <SwipeTabs
            tabs={tabs}
            activeIndex={activeTab}
            onChange={setActiveTab}
            stickyTop="var(--topH)"
          />
        </div>

        {/* Pillar Filter Chips */}
        {allMistakes.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
            {['all', ...PILLAR_KEYS].map((key) => {
              const active = pillarFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPillarFilter(key)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '999px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    background: active ? 'var(--accbg)' : 'var(--card2)',
                    color: active ? 'var(--acc2)' : 'var(--fg3)',
                    border: active ? '1px solid rgba(124, 136, 255, 0.35)' : '1px solid var(--line)',
                    cursor: 'pointer',
                    fontFamily: 'inherit'
                  }}
                >
                  {key === 'all' ? 'All skills' : PILLARS[key].label}
                </button>
              );
            })}
          </div>
        )}

        {/* Slips List (re-keyed per tab so the switch fades in) */}
        <div key={`${activeTab}-${pillarFilter}`} className="step-enter">
        {currentList.length === 0 ? (
          <div
            style={{
              padding: '40px 20px',
              textAlign: 'center',
              color: 'var(--mute)',
              fontSize: '15px',
              lineHeight: 1.5,
              background: 'var(--card)',
              borderRadius: '20px',
              border: '1px solid var(--line)'
            }}
          >
            {pillarFilter !== 'all' && tabList.length > 0
              ? `No ${PILLARS[pillarFilter].label.toLowerCase()} slips in this view.`
              : EMPTY_COPY[activeTab]}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {currentList.map((slip, idx) => {
              const slipKey = slip.id || `${idx}`;
              const isFixed = slip.fixed || slip.isRedeemed;
              const isRevealed = isFixed || revealedIds.has(slipKey);
              const originalSentence = slip.originalSentence || slip.orig || slip.sentence || '';
              const betterSentence = slip.reframedSentence || slip.better || slip.correctedSentence || '';
              const pillarKey = pillarOfMistake(slip);
              const tag = pillarKey ? PILLARS[pillarKey].label : (slip.errorTags?.[0] || '');
              const diagnosis = slip.structuralDiagnosis || '';
              const tip = slip.ruleOfThumb && slip.ruleOfThumb !== diagnosis ? slip.ruleOfThumb : '';
              const loggedWhen = formatWhen(slip.timestamp);
              const fixedWhen = formatWhen(slip.redeemedAt);

              return (
                <div
                  key={slipKey}
                  style={{
                    background: 'var(--card)',
                    borderRadius: '20px',
                    border: '1px solid var(--line)',
                    padding: '18px 20px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px'
                  }}
                >
                  {/* Top Word & Tag */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', minWidth: 0 }}>
                      <span
                        className="serif"
                        style={{ fontSize: '22px', fontStyle: 'italic', fontWeight: 500, color: 'var(--fg)' }}
                      >
                        {slip.word || 'Writing slip'}
                      </span>
                      {tag && (
                        <span style={{ fontSize: '12.5px', color: 'var(--fg3)', fontWeight: 500 }}>
                          · {tag}
                        </span>
                      )}
                      {slip.source === 'word-writing' && (
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 600,
                            padding: '2px 7px',
                            borderRadius: '6px',
                            background: 'var(--accbg)',
                            color: 'var(--acc2)'
                          }}
                        >
                          Word writing
                        </span>
                      )}
                    </div>

                    <span
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 600,
                        padding: '3px 8px',
                        borderRadius: '6px',
                        background: 'var(--card2)',
                        color: isFixed ? 'var(--ok)' : 'var(--org2)',
                        textTransform: 'uppercase'
                      }}
                    >
                      {isFixed ? 'Fixed' : 'To fix'}
                    </span>
                  </div>

                  {/* Original slip with red X */}
                  <div style={{ display: 'flex', gap: '8px', fontSize: '15px', lineHeight: 1.45 }}>
                    <span style={{ color: 'var(--bad)', fontWeight: 700 }}>✗</span>
                    <span style={{ color: 'var(--fg2)' }}>{originalSentence}</span>
                  </div>

                  {/* Better version + coaching (hidden until revealed on unfixed slips so Fix it stays active recall) */}
                  {isRevealed ? (
                    <>
                      {betterSentence && (
                        <div style={{ display: 'flex', gap: '8px', fontSize: '15px', lineHeight: 1.45 }}>
                          <span style={{ color: 'var(--ok)', fontWeight: 700 }}>✓</span>
                          <span style={{ color: 'var(--fg)' }}>{betterSentence}</span>
                        </div>
                      )}
                      {diagnosis && (
                        <div style={{ fontSize: '13.5px', color: 'var(--fg3)', lineHeight: 1.45 }}>
                          {diagnosis}
                        </div>
                      )}
                      {tip && (
                        <div
                          style={{
                            padding: '10px 12px',
                            borderRadius: '10px',
                            background: 'var(--card2)',
                            fontSize: '13px',
                            color: 'var(--fg3)',
                            lineHeight: 1.4
                          }}
                        >
                          <strong style={{ color: 'var(--fg2)' }}>Tip: </strong>
                          {tip}
                        </div>
                      )}
                    </>
                  ) : (
                    <div>
                      <button
                        type="button"
                        onClick={() => toggleReveal(slipKey)}
                        style={{
                          background: 'transparent',
                          border: '1px solid var(--line)',
                          borderRadius: '999px',
                          padding: '4px 10px',
                          color: 'var(--acc2)',
                          fontSize: '12.5px',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        Reveal better version
                      </button>
                    </div>
                  )}

                  {/* Action / Fixed Footer */}
                  <div style={{ marginTop: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                    <span style={{ fontSize: '12.5px', color: 'var(--fg3)' }}>
                      {loggedWhen ? `Logged ${loggedWhen}` : ''}
                    </span>
                    {isFixed ? (
                      <span style={{ fontSize: '13px', color: 'var(--ok)', fontWeight: 500 }}>
                        ✓ Fixed{fixedWhen ? ` ${fixedWhen}` : ''}
                      </span>
                    ) : (
                      <Button
                        variant="primary"
                        size="xs"
                        onClick={() => onFixMistake(slip)}
                        style={{ height: '34px', padding: '0 16px', fontSize: '13.5px' }}
                      >
                        Fix it
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        </div>
      </div>
    </div>
  );
}

export default VaultPage;
