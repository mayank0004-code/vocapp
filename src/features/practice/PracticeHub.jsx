import React, { useState, useMemo } from 'react';
import { useTopBarScroll } from '../../motion/useTopBarScroll';
import { m } from 'framer-motion';
import { useStats, useVault, useAnthology } from '../../data/DataProvider';
import { useNav } from '../../app/NavStack';
import Button from '../../ui/Button';
import { showToast } from '../../ui/Toast';
import { triggerHaptic } from '../../motion/haptics';
import { DrillPage, VaultPage, AnthologyPage } from '../lazyPages';
import { useLayout } from '../../motion/useLayout';
import { useTabActivation } from '../../motion/useTabActivation';
import { calcCraftLevel } from '../../services/db';
import { PILLAR_KEYS, PILLARS, getRecommendedPillar, getTierUnlockStatus, hasPillarTaggedSlips, pillarOfMistake } from './craft';

const SKILLS = [
  { key: 'grammar', name: 'Grammar', desc: 'Tense harmony, agreement & structure.' },
  { key: 'flow', name: 'Flow', desc: 'Sentence formation & smooth clauses.' },
  { key: 'context', name: 'Context', desc: 'Register, tone & natural collocations.' },
  { key: 'punctuation', name: 'Punctuation', desc: 'Commas, semicolons & breath pauses.' }
];

/** Studio.jsx ring progress: share of the current level bracket, min 6% so the bar stays visible. */
function skillProgress(pillarStats) {
  const xp = pillarStats?.xp || 0;
  const lvl = calcCraftLevel(xp, pillarStats?.tierCompletions);
  const span = lvl.nextThreshold - lvl.currentBase;
  const progress = Math.max(0, xp - lvl.currentBase);
  const pct = lvl.level >= 5 || lvl.isCapped ? 1 : Math.min(1, Math.max(0.06, span > 0 ? progress / span : 1));
  return { level: lvl.level, xp, isCapped: lvl.isCapped, pct: Math.round(pct * 100) };
}

const TIER_NAMES = ['Spot & fix', 'Polish', 'Vault rehab', 'Craft'];
const TIER_SUBS = [
  'Ear training · pick or build the native version',
  'Spot the clunky phrase, swap in a cleaner one',
  'Rewrite one of your own past slips',
  'Craft an original sentence with a deck word'
];

export function PracticeHub({ isActive = true, onSwitchTab = () => {} }) {
  const { activationKey } = useTabActivation(isActive);
  const { push } = useNav();
  const { craft = {}, totalCraftXp = 0, craftLevelInfo } = useStats();
  const { allMistakes = [], openMistakes = [] } = useVault();
  const { anthology = [] } = useAnthology();
  const { isLaptop } = useLayout();

  const [selectedSkill, setSelectedSkill] = useState(0);
  const handleTopBarScroll = useTopBarScroll();
  const [wigglingTier, setWigglingTier] = useState(null);
  const [barsFilled, setBarsFilled] = useState(false);
  const tabRefs = React.useRef([]);

  // Fill the skill bars from empty on tab activation only; picking a skill
  // must not drop all four bars back to zero.
  React.useEffect(() => {
    setBarsFilled(false);
    const timer = setTimeout(() => {
      setBarsFilled(true);
    }, 50);
    return () => clearTimeout(timer);
  }, [activationKey]);

  const handleSkillKeyDown = (e, idx) => {
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % SKILLS.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + SKILLS.length) % SKILLS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = SKILLS.length - 1;
    if (next !== null) {
      e.preventDefault();
      handleSelectSkill(next);
      tabRefs.current[next]?.focus?.();
    }
  };

  // Header: total craft XP across the four pillars (Studio's "Craft XP")
  const xp = totalCraftXp;
  const rank = craftLevelInfo?.rank || 'Apprentice';

  const skillKey = SKILLS[selectedSkill]?.key;
  const skillProgressList = useMemo(() => SKILLS.map(s => skillProgress(craft?.[s.key])), [craft]);

  // Studio.jsx tierUnlockStatus (v1 math: per-pillar solved count + ALL vault mistakes)
  const tierStatus = useMemo(
    () => getTierUnlockStatus(craft?.[skillKey], allMistakes),
    [craft, skillKey, allMistakes]
  );
  const unlocked = [1, 2, 3, 4].map(t => !!tierStatus[t]?.unlocked);
  const getLockReason = (tierIdx) => tierStatus[tierIdx + 1]?.reason || '';

  // Daily Tune-Up: Studio.jsx recommendedPillar from vault error tags
  const recommendedPillar = useMemo(() => getRecommendedPillar(allMistakes), [allMistakes]);
  const recommendedIdx = Math.max(0, PILLAR_KEYS.indexOf(recommendedPillar));
  const tuneUpFromSlips = useMemo(() => hasPillarTaggedSlips(allMistakes), [allMistakes]);

  const handleSelectSkill = (idx) => {
    if (idx !== selectedSkill) {
      setSelectedSkill(idx);
      triggerHaptic('light');
    }
  };

  const handleStartDrill = (tierNum, skillIdx = selectedSkill) => {
    triggerHaptic('medium');
    push({
      id: `drill-${skillIdx}-${tierNum}`,
      title: SKILLS[skillIdx].name,
      component: DrillPage,
      props: {
        skillId: skillIdx,
        pillar: SKILLS[skillIdx].key,
        initialTier: tierNum
      },
      hideTab: true
    });
  };

  const handleTuneUp = () => {
    setSelectedSkill(recommendedIdx);
    handleStartDrill(1, recommendedIdx);
  };

  const handleLockedClick = (tierIdx) => {
    setWigglingTier(tierIdx);
    setTimeout(() => setWigglingTier(null), 600);
    triggerHaptic('error');
    showToast(getLockReason(tierIdx));
  };

  const handleOpenVault = () => {
    triggerHaptic('light');
    push({
      id: 'mistake-vault',
      title: 'Mistake Vault',
      component: VaultPage,
      props: {
        onFixMistake: (m) => {
          const pillar = pillarOfMistake(m) || SKILLS[selectedSkill].key;
          push({
            id: `drill-fix-${m.id}`,
            title: 'Drill',
            component: DrillPage,
            props: {
              skillId: PILLAR_KEYS.indexOf(pillar),
              pillar,
              initialTier: 3,
              mistake: m,
              backLabel: 'Vault'
            },
            hideTab: true
          });
        }
      },
      hideTab: true
    });
  };

  const handleOpenAnthology = () => {
    triggerHaptic('light');
    push({
      id: 'anthology',
      title: 'Anthology',
      component: AnthologyPage,
      props: { backLabel: 'Practice' },
      hideTab: true
    });
  };

  return (
    <div
      className="scroller"
      onScroll={handleTopBarScroll}
      style={{
        background: 'var(--bg)',
        color: 'var(--fg)',
        fontFamily: 'var(--sans)'
      }}
    >
      {/* Fading top bar (driven by --tp, no re-render on scroll) */}
      <div className="topbar-fade" style={{ height: 'var(--topH)' }}>
        <span>Practice</span>
      </div>

      <div style={{ maxWidth: 'var(--content-max)', margin: '0 auto', padding: `0 var(--gutter, 16px) ${isLaptop ? '48px' : '116px'}` }}>
        {/* Large Title Header */}
        <header
          style={{
            padding: '8px 4px 8px',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between'
          }}
        >
          <div>
            <small
              style={{
                fontSize: '13px',
                color: 'var(--fg3)',
                fontWeight: 500,
                display: 'block',
                marginBottom: '2px'
              }}
            >
              Writing studio
            </small>
            <h1
              style={{
                margin: 0,
                fontSize: isLaptop ? '40px' : '34px',
                fontWeight: 700,
                letterSpacing: '-0.03em',
                lineHeight: 1.08
              }}
            >
              Practice
            </h1>
          </div>

          <button
            onClick={() => onSwitchTab(3)}
            className="press"
            title="Total Studio XP & overall rank"
            style={{
              padding: '6px 12px',
              borderRadius: '999px',
              background: 'var(--accbg)',
              color: 'var(--acc2)',
              fontSize: '13px',
              fontWeight: 600,
              border: '1px solid rgba(124, 136, 255, 0.25)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              marginTop: '4px'
            }}
          >
            {xp} Studio XP · {rank}
          </button>
        </header>

        {/* Daily Tune-Up Banner */}
        <section
          className="tune shimmer-sweep"
          aria-label="Daily tune-up"
          style={{ marginTop: '12px' }}
        >
          <span className="lab">
            {tuneUpFromSlips ? 'Daily tune-up · picked from your slips' : 'Daily tune-up'}
          </span>
          <h2>Focus on {PILLARS[recommendedPillar].fullTitle}</h2>
          <p>{PILLARS[recommendedPillar].corePrinciple}</p>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }}>
            <Button
              variant="primary"
              size="sm"
              onClick={handleTuneUp}
              style={{
                alignSelf: 'flex-start',
                width: 'auto',
                padding: '0 20px'
              }}
            >
              Tune up now
            </Button>
            {openMistakes.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleOpenVault}
                style={{
                  width: 'auto',
                  padding: '0 14px',
                  fontSize: '13.5px',
                  borderColor: 'rgba(255, 159, 46, 0.3)',
                  color: 'var(--org2)'
                }}
              >
                {openMistakes.length} {openMistakes.length === 1 ? 'slip' : 'slips'} to rehab
              </Button>
            )}
          </div>
        </section>

        {/* Section Heading: Choose a Skill */}
        <h2
          style={{
            margin: '24px 20px 10px',
            fontSize: '18px',
            fontWeight: 600,
            letterSpacing: '-0.01em'
          }}
        >
          Choose a skill
        </h2>

        {/* 4-Skill Grid with Layout-Locked Highlight */}
        <div className="skgrid" role="tablist" aria-label="Skill">
          {SKILLS.map((s, i) => {
            const isSelected = selectedSkill === i;
            const prog = skillProgressList[i];
            return (
              <button
                key={s.name}
                ref={(el) => { tabRefs.current[i] = el; }}
                role="tab"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => handleSelectSkill(i)}
                onKeyDown={(e) => handleSkillKeyDown(e, i)}
                className="skc card-cascade"
                style={{
                  position: 'relative',
                  border: '1px solid var(--card2)',
                  '--i': i
                }}
              >
                {isSelected && (
                  <m.span
                    layoutId="practice-skill-hl"
                    className="skhl"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    style={{
                      position: 'absolute',
                      inset: -1,
                      pointerEvents: 'none',
                      zIndex: 2,
                      borderRadius: '18px',
                      border: '2px solid var(--acc)',
                      boxShadow: '0 0 0 4px rgba(124, 136, 255, 0.12), 0 8px 30px rgba(124, 136, 255, 0.18)'
                    }}
                  />
                )}
                <div className="r1" style={{ gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <b>{s.name}</b>
                  <span className="lv" style={{ whiteSpace: 'nowrap' }}>Lvl {prog.level} · {prog.xp} XP{prog.isCapped ? ' · cap' : ''}</span>
                </div>
                <span className="ds">{s.desc}</span>
                <span className="bar">
                  <i
                    style={{
                      width: barsFilled ? `${prog.pct}%` : '0%',
                      transition: 'width 0.85s cubic-bezier(0.32, 0.72, 0, 1)'
                    }}
                  />
                </span>
              </button>
            );
          })}
        </div>

        {/* Section Heading: Tiers */}
        <h2
          style={{
            margin: '24px 20px 10px',
            fontSize: '18px',
            fontWeight: 600,
            letterSpacing: '-0.01em'
          }}
        >
          {SKILLS[selectedSkill].name} drills
        </h2>

        {/* 4 Drill Tiers List */}
        <ul key={`tiers-${selectedSkill}`} className="tiers">
          {TIER_NAMES.map((name, idx) => {
            const isUnlocked = unlocked[idx];
            const isWiggling = wigglingTier === idx;

            return (
              <li
                key={name}
                className={`${isUnlocked ? '' : 'lk'} ${isWiggling ? 'shake' : ''} card-cascade`}
                onClick={isUnlocked ? () => handleStartDrill(idx + 1) : () => handleLockedClick(idx)}
                style={{
                  cursor: 'pointer',
                  userSelect: 'none',
                  '--i': idx
                }}
              >
                <span className="n">{idx + 1}</span>
                <div className="grow">
                  <b>{name}</b>
                  <span>
                    {isUnlocked ? TIER_SUBS[idx] : `Locked · ${getLockReason(idx)}`}
                  </span>
                </div>

                {isUnlocked ? (
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleStartDrill(idx + 1);
                    }}
                    style={{
                      background: 'var(--card2)',
                      color: 'var(--fg)',
                      border: '1px solid var(--line)',
                      flex: 'none'
                    }}
                  >
                    Start
                  </Button>
                ) : (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ opacity: 0.65, flex: 'none' }}
                    aria-hidden="true"
                  >
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                )}
              </li>
            );
          })}
        </ul>

        {/* Duo Launcher Cards: Mistake Vault & Anthology */}
        <div className="duo">
          <button
            onClick={handleOpenVault}
            className="press"
            style={{
              border: '1px solid var(--line)'
            }}
          >
            <b>Mistake Vault</b>
            <span>
              {openMistakes.length > 0
                ? `${openMistakes.length} ${openMistakes.length === 1 ? 'slip' : 'slips'} to fix`
                : allMistakes.length > 0 ? 'All slips fixed' : 'No slips yet'}
            </span>
          </button>

          <button
            onClick={handleOpenAnthology}
            className="press"
            style={{
              border: '1px solid var(--line)'
            }}
          >
            <b>Anthology</b>
            <span>{anthology.length} saved {anthology.length === 1 ? 'sentence' : 'sentences'}</span>
          </button>
        </div>

        {/* Footnote */}
        <p className="foot" style={{ color: 'var(--fg3)' }}>
          Drills use words from your deck. Right answers earn XP; slips cost 5 XP and enter your Mistake Vault.
        </p>
      </div>
    </div>
  );
}

export default PracticeHub;
