import React, { useState, useEffect, useRef, useMemo } from 'react';
import { m, AnimatePresence } from 'framer-motion';
import { useEdgeBack } from '../../motion/useEdgeBack';
import { useData, useStats, useVault, useWords } from '../../data/DataProvider';
import {
  recordCraftProgress,
  deductCraftXP,
  saveToAnthology,
  calcCraftLevel,
  getUserMistakePatterns,
  getUserEnglishLevel,
  recordStudioSlip,
  recordStudioHabitSuccess,
  recordTodayProgress,
} from '../../services/db';
import { generateCraftExercise, evaluateCraftSubmission } from '../../services/ai';
import Button from '../../ui/Button';
import NavBar from '../../ui/NavBar';
import ReportIssueButton from '../../ui/ReportIssueButton';
import { triggerHaptic } from '../../motion/haptics';
import { showToast } from '../../ui/Toast';
import { springs } from '../../motion/springs';
import {
  PILLAR_KEYS,
  PILLARS,
  SEED_BANK,
  shuffleArray,
  normalizePillar,
  pillarOfMistake,
  getTierUnlockStatus,
  playSentenceCadence,
  isRehabilitableMistake,
  vaultRehabFromMistake,
  matchesModelAnswer,
  isUnchangedChallenge,
  hasExerciseTargetWord,
  validateExerciseForPillar,
  enrichTapToSwap,
  buildLocalDeckDrill,
  formatClauseChip,
  findDictionaryWord,
  shuffleSpotAndFix,
} from './craft';

const TIER_TABS = ['T1: Spot', 'T2: Polish', 'T3: Rehab', 'T4: Craft'];
const TIER_EYEBROWS = ['Tier 1 · Ear training', 'Tier 2 · Spot & polish', 'Tier 3 · Mistake Vault rehab', 'Tier 4 · Original craft'];
const TIER1_PROMPTS = {
  grammar: 'Which version sounds most natural and grammatically right?',
  flow: 'Which version flows most naturally?',
  context: 'Which version places the word in its natural context?',
  punctuation: 'Which version punctuates the pauses most naturally?',
};
const ROUND_SIZE = 5;
const RECENT_DRILL_WORDS_BY_UID = new Map();
const getRecentDrillWords = (userId) => {
  const key = userId || 'anon';
  let list = RECENT_DRILL_WORDS_BY_UID.get(key);
  if (!list) {
    list = [];
    RECENT_DRILL_WORDS_BY_UID.set(key, list);
  }
  return list;
};

const norm = s => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const AI_SOFT_TIMEOUT_MS = 4500;

/* ── Visual Breath Meter / Cadence Wave ── */
function BreathMeter({ sentence }) {
  if (!sentence) return null;
  const segments = sentence.split(/([,;.!?\u2014\n])/g).filter(s => s.trim().length > 0);
  const pauseMarks = new Set([',', ';', '.', '!', '?', '—']);
  return (
    <div
      style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '4px 0', overflowX: 'auto' }}
      aria-label="Visual sentence cadence"
      title="Bars show clause length; ~ marks a natural breath pause"
    >
      <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--fg3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginRight: '4px', flex: 'none' }}>
        Rhythm
      </span>
      {segments.map((seg, i) => {
        const isPause = pauseMarks.has(seg.trim());
        if (isPause) {
          return (
            <span
              key={i}
              title={`Breath pause (${seg.trim()})`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '16px',
                height: '16px',
                borderRadius: '50%',
                background: 'var(--accbg)',
                border: '1px solid rgba(124, 136, 255, 0.35)',
                color: 'var(--acc2)',
                fontSize: '10px',
                fontWeight: 700,
                flex: 'none'
              }}
            >
              ~
            </span>
          );
        }
        const width = Math.min(110, Math.max(18, seg.trim().length * 1.9));
        return (
          <span
            key={i}
            style={{ height: '5px', width: `${width}px`, background: 'var(--card4)', borderRadius: '3px', display: 'inline-block', flex: 'none' }}
          />
        );
      })}
    </div>
  );
}

/** Render text highlighting ALL matching clickable decoy spans for T2 spot-and-swap. */
function renderClickableText(text, spans = [], onDecoyClick, disabled) {
  if (!text || !Array.isArray(spans) || spans.length === 0) return text;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matching = spans.filter((sp) => sp && new RegExp(`\\b${esc(sp)}\\b`, 'i').test(text));
  if (matching.length === 0) return text;
  const sorted = [...new Set(matching)].sort((a, b) => b.length - a.length);
  const rx = new RegExp(`(${sorted.map((sp) => `\\b${esc(sp)}\\b`).join('|')})`, 'gi');
  const parts = text.split(rx);
  return parts.map((part, i) => {
    if (i % 2 === 1) {
      return (
        <button
          key={i}
          type="button"
          disabled={disabled}
          onClick={() => onDecoyClick(part)}
          style={{
            background: 'transparent',
            border: 'none',
            borderBottom: '1.5px dotted rgba(255,255,255,0.28)',
            padding: '0 2px',
            margin: 0,
            font: 'inherit',
            color: 'inherit',
            cursor: disabled ? 'default' : 'pointer',
          }}
        >
          {part}
        </button>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

/** Render a sentence with `__` blanks replaced by the given element. */
function withBlank(text, el) {
  const parts = (text || '').split(/_{2,}/);
  if (parts.length <= 1) return <>{text} {el}</>;
  return parts.map((part, idx, arr) => (
    <React.Fragment key={idx}>
      {part}
      {idx < arr.length - 1 && el}
    </React.Fragment>
  ));
}

const textareaStyle = {
  width: '100%',
  boxSizing: 'border-box',
  borderRadius: '16px',
  background: 'var(--well)',
  border: '1px solid rgba(255, 255, 255, 0.12)',
  padding: '14px 16px',
  fontSize: '16px',
  color: 'var(--fg)',
  outline: 'none',
  resize: 'none',
  fontFamily: 'inherit',
  lineHeight: 1.5
};

const eyebrowStyle = { fontSize: '12.5px', fontWeight: 600, color: 'var(--acc2)', textTransform: 'uppercase', letterSpacing: '0.04em' };
const promptStyle = { margin: '4px 0 0', fontSize: '22px', fontWeight: 600, lineHeight: 1.3 };

export function DrillPage({
  skillId = 0,
  pillar: pillarProp = null,
  initialTier = 1,
  mistake = null,
  backLabel = 'Practice',
  onBack = () => {}
}) {
  const containerRef = useEdgeBack({ onPop: onBack, enabled: true });
  const { currentUser, loaded } = useData();
  const { craft } = useStats();
  const { allMistakes: vault = [] } = useVault();
  const { allWords = [] } = useWords();
  const uid = currentUser?.uid;

  // Pillar key = lowercase skill name. An explicit pillar or the mistake's own pillar wins over skillId.
  const pillar = normalizePillar(pillarProp) || pillarOfMistake(mistake) || PILLAR_KEYS[skillId] || 'grammar';
  const pillarMeta = PILLARS[pillar];

  // Local craft stats with optimistic updates (mirrors Studio's craftStats state)
  const [craftStats, setCraftStats] = useState(craft || {});
  useEffect(() => { setCraftStats(craft || {}); }, [craft]);

  const [userEnglishLevel, setUserEnglishLevel] = useState(1);
  const levelRef = useRef(null);
  const [xpDelta, setXpDelta] = useState(null); // { amount, key }

  const [selectedTier, setSelectedTier] = useState([1, 2, 3, 4].includes(Number(initialTier)) ? Number(initialTier) : 1);
  const targetMistakeRef = useRef(mistake || null);
  const hasRecordedSlipForSessionRef = useRef(false);
  const usedModelAnswerRef = useRef(false);
  const hasPenalizedExerciseRef = useRef(false);
  const seenExerciseKeysRef = useRef(new Set());
  const loadSeqRef = useRef(0);
  const prefetchRef = useRef(null); // { tier, pillar, promise }

  useEffect(() => {
    targetMistakeRef.current = mistake || null;
  }, [mistake?.id]);

  // Exercise deck state
  const [currentExercise, setCurrentExercise] = useState(null);
  const [deckLoading, setDeckLoading] = useState(true);
  const [selectedOption, setSelectedOption] = useState(null);
  const [swappedToken, setSwappedToken] = useState(null);
  const [flawSpotted, setFlawSpotted] = useState(false);
  const [spotDecoyMsg, setSpotDecoyMsg] = useState('');
  const [userSubmission, setUserSubmission] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [attemptCount, setAttemptCount] = useState(1);
  const [savedToAnthology, setSavedToAnthology] = useState(false);
  const [nuanceSelection, setNuanceSelection] = useState(null);
  const [nuanceActiveChip, setNuanceActiveChip] = useState(null);
  const [hintRevealed, setHintRevealed] = useState(false);
  const [isListening, setIsListening] = useState(false);

  // Tactile Clause Builder state
  const [clauseOrder, setClauseOrder] = useState([]); // indices into shuffledClauses
  // Tactile Tap-to-Punctuate state
  const [punctMarks, setPunctMarks] = useState([]);
  const [activePunctSlot, setActivePunctSlot] = useState(0);

  // Playful 5-drill round momentum & combo tracker
  const [roundStats, setRoundStats] = useState({ count: 0, clean: 0, xpNet: 0, streak: 0 });
  const [showRoundSummary, setShowRoundSummary] = useState(false);

  // Bring the result card (and its Next button) into view once it opens
  const feedbackRef = useRef(null);
  useEffect(() => {
    if (!feedback || (!feedback.isMastered && !feedback.isConcluded)) return;
    const t = setTimeout(() => {
      feedbackRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }, 260);
    return () => clearTimeout(t);
  }, [feedback]);

  // Auto-clear XP delta indicator
  useEffect(() => {
    if (!xpDelta) return;
    const t = setTimeout(() => setXpDelta(null), 2500);
    return () => clearTimeout(t);
  }, [xpDelta]);

  // Cancel speech synthesis when leaving drill
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // English level (re-read when Settings change, like Studio)
  useEffect(() => {
    if (!uid) return;
    const load = () => getUserEnglishLevel(uid).then(cfg => {
      if (cfg?.level) {
        levelRef.current = cfg.level;
        setUserEnglishLevel(cfg.level);
      }
    }).catch(err => console.warn('Could not load English level in Drill:', err));
    load();
    window.addEventListener('vocapp:settings-updated', load);
    return () => window.removeEventListener('vocapp:settings-updated', load);
  }, [uid]);

  // Stable shuffled chips for Nuance Duel
  const duelChips = useMemo(() => {
    if (currentExercise?.type !== 'nuance-duel') return [];
    return shuffleArray([currentExercise.word, currentExercise.synonymWord].filter(Boolean));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentExercise?.word, currentExercise?.synonymWord, currentExercise?.sentence1, currentExercise?.type]);

  // Stable shuffled chunks for Clause Builder
  const shuffledClauses = useMemo(() => {
    if (currentExercise?.type !== 'clause-builder' || !Array.isArray(currentExercise.clauses)) return [];
    const lastIdx = currentExercise.clauses.length - 1;
    const indexed = currentExercise.clauses.map((text, origIdx) => ({
      text,
      displayText: formatClauseChip(text, { isFirst: origIdx === 0, isLast: origIdx === lastIdx }),
      origIdx,
    }));
    const shuffled = shuffleArray(indexed);
    // Avoid accidentally dealing already-solved order
    if (shuffled.length > 1 && shuffled.every((c, idx) => c.origIdx === idx)) {
      [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
    }
    return shuffled;
  }, [currentExercise]);

  const tierUnlockStatus = useMemo(
    () => getTierUnlockStatus(craftStats?.[pillar], vault),
    [craftStats, pillar, vault]
  );

  // Dictionary recap shown ONLY after the attempt concludes (no answer leaks during the drill)
  const recapWords = useMemo(() => {
    if (!currentExercise) return [];
    const candidates = currentExercise.type === 'nuance-duel'
      ? [currentExercise.word, currentExercise.synonymWord]
      : [currentExercise.word];
    const seen = new Set();
    const entries = [];
    for (const raw of candidates) {
      const match = findDictionaryWord(allWords, raw);
      if (!match) continue;
      const key = String(match.word || '').toLowerCase().trim();
      if (!key || seen.has(key)) continue;
      const pos = typeof (match.partOfSpeech || match.pos) === 'string' ? (match.partOfSpeech || match.pos).trim() : '';
      const definition = typeof match.definition === 'string' ? match.definition.trim() : '';
      const contextMeaning = typeof match.contextMeaning === 'string' ? match.contextMeaning.trim() : '';
      const forms = [...new Set(
        (Array.isArray(match.wordFamily) ? match.wordFamily : [])
          .filter((f) => typeof f === 'string')
          .map((f) => f.trim())
          .filter((f) => f && f.toLowerCase() !== key)
      )].slice(0, 6);
      if (!definition && !contextMeaning && forms.length === 0) continue;
      seen.add(key);
      entries.push({ word: match.word, pos, definition, contextMeaning, forms });
    }
    return entries;
  }, [allWords, currentExercise]);

  const contextMeaningInDrill = typeof currentExercise?.meaningInSentence === 'string'
    ? currentExercise.meaningInSentence.trim()
    : '';

  const pillarLevel = calcCraftLevel(craftStats?.[pillar]?.xp || 0, craftStats?.[pillar]?.tierCompletions);

  // Never fabricate Mad-Libs sentences like "The players were <noun>".
  // Always fall back to a curated, grammatically verified SEED_BANK item.
  const fallbackExercise = (tier, _word, level) => {
    const seeds = SEED_BANK[pillar]?.[tier] || SEED_BANK.grammar?.[tier] || SEED_BANK.grammar?.[1] || [];
    const pick = seeds[0] || {
      type: 'spot-and-fix',
      word: 'resilient',
      clunkySentence: 'The players was resilient yesterday, but today they gives up too easily.',
      options: [
        'The players were resilient yesterday, but today they give up too easily.',
        'The players was resilient yesterday, and today they gave up too easily.',
        'The players are resilient yesterday, but today they give up too easily.',
      ],
      correctIndex: 0,
      explanation: 'Plural subject "players" takes "were" in the past clause, and "today" shifts to present plural "give up".',
    };
    const item = { ...pick, pillar, tier, level };
    return item.type === 'tap-to-swap' ? enrichTapToSwap(item) : item;
  };

  const fetchValidatedExercise = async (tier) => {
    const wordsPool = allWords;
    const vaultPool = vault;

    const rehabilitablePool = (vaultPool || []).filter(isRehabilitableMistake);
    const targetedMistake =
      tier === 3 && targetMistakeRef.current && !targetMistakeRef.current.isRedeemed && !targetMistakeRef.current.fixed
        ? targetMistakeRef.current
        : null;
    const vaultMistake = tier === 3
      ? (targetedMistake
        || rehabilitablePool.find(mk => (normalizePillar(mk.pillar) || pillarOfMistake(mk)) === pillar)
        || rehabilitablePool[0]
        || null)
      : null;

    // Pick a word from the user's deck (vault mistake's word on T3; balanced 30% vault / 70% deck elsewhere)
    let chosenWordObj = null;
    if (vaultMistake?.word) {
      chosenWordObj =
        wordsPool?.find(w => w.word?.toLowerCase() === vaultMistake.word.toLowerCase()) ||
        { word: vaultMistake.word, definition: '' };
    } else if (wordsPool && wordsPool.length > 0) {
      const recentWords = getRecentDrillWords(uid);
      let candidateWords = wordsPool.filter(w => !recentWords.includes(w.word));
      if (candidateWords.length === 0) {
        recentWords.length = 0;
        candidateWords = wordsPool;
      }
      const vaultCandidateWords = candidateWords.filter(w =>
        vaultPool.some(v => v.word?.toLowerCase() === w.word?.toLowerCase())
      );
      const dueCandidateWords = candidateWords.filter(w => w.status !== 'mastered');

      if (vaultCandidateWords.length > 0 && Math.random() < 0.3) {
        chosenWordObj = vaultCandidateWords[Math.floor(Math.random() * vaultCandidateWords.length)];
      } else if (dueCandidateWords.length > 0) {
        chosenWordObj = dueCandidateWords[Math.floor(Math.random() * dueCandidateWords.length)];
      } else {
        chosenWordObj = candidateWords[Math.floor(Math.random() * candidateWords.length)];
      }

      recentWords.push(chosenWordObj.word);
      if (recentWords.length > 10) recentWords.shift();
    } else {
      chosenWordObj = { word: 'resilient', definition: 'able to recover quickly' };
    }

    let level = levelRef.current;
    if (level == null && uid) {
      try {
        level = (await getUserEnglishLevel(uid))?.level || 1;
        levelRef.current = level;
      } catch {
        level = 1;
      }
    }
    level = level || 1;

    if (tier === 3 && vaultMistake?.originalSentence) {
      return vaultRehabFromMistake(vaultMistake, level);
    }

    // Mix in interactive deck-word drills for Punctuation/Flow/Context when word has rich sentences
    const canBuildInstantDeckDrill = (pillar === 'punctuation' || pillar === 'flow') && tier <= 2 && Math.random() < 0.45;
    if (canBuildInstantDeckDrill) {
      const instant = buildLocalDeckDrill(pillar, tier, chosenWordObj, level);
      if (instant && validateExerciseForPillar(instant, pillar, tier)) {
        return instant.type === 'tap-to-swap' ? enrichTapToSwap(instant) : instant;
      }
    }

    let next = null;
    try {
      const mistakePatterns = await getUserMistakePatterns(uid);
      const dictPool = (wordsPool || [])
        .map(w => (typeof w === 'string' ? w : w?.word || ''))
        .filter(w => Boolean(w) && w.toLowerCase() !== chosenWordObj.word.toLowerCase());
      const dictionaryWords = shuffleArray(dictPool).slice(0, 25);

      const aiExercise = await Promise.race([
        generateCraftExercise(
          pillar,
          tier,
          chosenWordObj.word,
          chosenWordObj.definition || '',
          vaultMistake,
          mistakePatterns,
          dictionaryWords,
          level,
          {
            supportedTypes: [
              'spot-and-fix',
              'tap-to-swap',
              'nuance-duel',
              'clause-builder',
              'tap-to-punctuate',
              'vault-rehab',
              'creative-synthesis'
            ]
          }
        ),
        new Promise((resolve) => setTimeout(() => resolve(null), AI_SOFT_TIMEOUT_MS))
      ]);
      if (aiExercise && validateExerciseForPillar(aiExercise, pillar, tier)) {
        next = { ...aiExercise, vaultMistakeId: tier === 3 ? (vaultMistake?.id || null) : null };
      }
    } catch {
      // Offline or validation rejection: fall through to local deck-word drill / seed bank
    }

    const exerciseSig = (ex) => {
      if (!ex) return '';
      return norm(ex.targetSentence || ex.polishedSentence || ex.clunkySentence || ex.sentence1 || ex.challenge || ex.prompt || '');
    };
    const isDuplicateInRound = (ex) => {
      const sig = exerciseSig(ex);
      return Boolean(sig && seenExerciseKeysRef.current.has(sig));
    };

    if (!next || isDuplicateInRound(next)) {
      const localDeck = buildLocalDeckDrill(pillar, tier, chosenWordObj, level);
      if (localDeck && !isDuplicateInRound(localDeck)) {
        next = { ...localDeck, vaultMistakeId: null };
      } else {
        const seeds = SEED_BANK[pillar]?.[tier] || [];
        const unseenSeeds = seeds.filter((s) => !isDuplicateInRound(s));
        const pool = unseenSeeds.length > 0 ? unseenSeeds : seeds;
        const localSeed = pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : null;
        if (localSeed) {
          next = { ...localSeed, vaultMistakeId: null };
        } else if (!next) {
          next = { ...fallbackExercise(tier, chosenWordObj.word, level), vaultMistakeId: null };
        }
      }
    }

    const finalSig = exerciseSig(next);
    if (finalSig) {
      seenExerciseKeysRef.current.add(finalSig);
      if (seenExerciseKeysRef.current.size > 20) {
        const first = seenExerciseKeysRef.current.values().next().value;
        seenExerciseKeysRef.current.delete(first);
      }
    }

    return next?.type === 'tap-to-swap' ? enrichTapToSwap(next) : next;
  };

  const applyLoadedExercise = (next) => {
    const prepared = next?.type === 'spot-and-fix' ? shuffleSpotAndFix(next) : next;
    setCurrentExercise(prepared);
    setClauseOrder([]);
    if (next?.type === 'tap-to-punctuate') {
      setPunctMarks(new Array(Math.max(0, (next.segments?.length || 1) - 1)).fill('none'));
      setActivePunctSlot(0);
    } else {
      setPunctMarks([]);
      setActivePunctSlot(0);
    }
    setDeckLoading(false);
  };

  const triggerPrefetch = (tier) => {
    if (tier === 3 && targetMistakeRef.current) return;
    prefetchRef.current = {
      tier,
      pillar,
      promise: fetchValidatedExercise(tier).catch(() => null),
    };
  };

  const loadNextExercise = async (tier, { skipPrefetch = false } = {}) => {
    const seq = ++loadSeqRef.current;
    setSelectedOption(null);
    setSwappedToken(null);
    setFlawSpotted(false);
    setSpotDecoyMsg('');
    setUserSubmission('');
    setFeedback(null);
    setAttemptCount(1);
    setSavedToAnthology(false);
    setNuanceSelection(null);
    setNuanceActiveChip(null);
    setHintRevealed(false);
    setXpDelta(null);
    setShowRoundSummary(false);
    hasRecordedSlipForSessionRef.current = false;
    usedModelAnswerRef.current = false;
    hasPenalizedExerciseRef.current = false;

    const cached = !skipPrefetch && prefetchRef.current && prefetchRef.current.tier === tier && prefetchRef.current.pillar === pillar
      ? prefetchRef.current
      : null;
    prefetchRef.current = null;

    if (cached) {
      setDeckLoading(true);
      const prefetched = await cached.promise;
      if (seq !== loadSeqRef.current) return;
      if (prefetched) {
        applyLoadedExercise(prefetched);
        return;
      }
    }

    setDeckLoading(true);
    const next = await fetchValidatedExercise(tier);
    if (seq !== loadSeqRef.current) return;
    applyLoadedExercise(next);
  };

  // Load whenever the tier changes, once the user's data is in
  useEffect(() => {
    if (!loaded) return;
    prefetchRef.current = null;
    loadNextExercise(selectedTier, { skipPrefetch: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTier, loaded]);

  // Optimistic local craft update (Studio's synchronous setCraftStats blocks)
  const applyOptimistic = (delta, completedTier = null) => {
    setCraftStats(prev => {
      const p = prev?.[pillar] || { xp: 0, solved: 0, level: 1, tierCompletions: {} };
      const nextXp = Math.max(0, (p.xp || 0) + delta);
      const nextTiers = completedTier
        ? { ...p.tierCompletions, [completedTier]: (p.tierCompletions?.[completedTier] || 0) + 1 }
        : p.tierCompletions;
      const calculated = calcCraftLevel(nextXp, nextTiers);
      return {
        ...prev,
        [pillar]: {
          ...p,
          xp: nextXp,
          solved: completedTier ? (p.solved || 0) + 1 : p.solved,
          level: calculated.level,
          rank: calculated.rank,
          tierCompletions: nextTiers,
          nextRequirement: calculated.nextRequirement,
          isCapped: calculated.isCapped,
        }
      };
    });
  };

  const recordRoundOutcome = (xpDeltaAmount, wasClean) => {
    setRoundStats(prev => {
      const nextCount = prev.count + 1;
      const next = {
        count: nextCount,
        clean: prev.clean + (wasClean ? 1 : 0),
        xpNet: prev.xpNet + xpDeltaAmount,
        streak: wasClean ? prev.streak + 1 : 0,
      };
      if (nextCount > 0 && nextCount % ROUND_SIZE === 0) {
        setShowRoundSummary(true);
      }
      return next;
    });
  };

  const award = (xp, tier, extra = {}) => {
    triggerHaptic('success');
    setXpDelta({ amount: xp, key: Date.now() });
    applyOptimistic(xp, tier);
    recordRoundOutcome(xp, true);
    triggerPrefetch(tier);
    if (!uid) return;
    recordCraftProgress(uid, {
      pillar,
      tier,
      xpGained: xp,
      wordUsed: currentExercise.word,
      ...extra,
    }).catch(err => console.error('Error persisting craft progress:', err));
    // v2-only: feeds the Today card's daily ring (stats.today)
    recordTodayProgress(uid, 'drill');
  };

  const penalize = (isFinal = true) => {
    triggerHaptic('error');
    // Cap retry penalties at one −5 XP deduction per exercise so earnest revision isn't punished repeatedly.
    if (!isFinal && hasPenalizedExerciseRef.current) {
      setRoundStats(prev => ({ ...prev, streak: 0 }));
      return;
    }
    hasPenalizedExerciseRef.current = true;
    const currentPillarXp = craftStats?.[pillar]?.xp || 0;
    const actualLost = Math.min(5, currentPillarXp);
    if (actualLost > 0) setXpDelta({ amount: -actualLost, key: Date.now() });
    applyOptimistic(-5);
    if (isFinal) {
      recordRoundOutcome(-actualLost, false);
      triggerPrefetch(selectedTier);
    } else {
      setRoundStats(prev => ({ ...prev, xpNet: prev.xpNet - actualLost, streak: 0 }));
    }
    if (!uid) return;
    deductCraftXP(uid, { pillar, xpLost: 5 }).catch(err => console.error('Error deducting craft XP:', err));
  };

  const slip = (payload, label) => {
    if (!uid) return;
    recordStudioSlip(uid, payload).catch(err => console.error(`Error recording ${label} Studio slip:`, err));
  };

  // Tier 1 (one-shot)
  const handleSelectOption = (index) => {
    if (selectedOption !== null || feedback) return;
    triggerHaptic('light');
    setSelectedOption(index);
    const isCorrect = index === currentExercise.correctIndex;
    if (isCorrect) {
      setFeedback({
        isMastered: true,
        feedback: currentExercise.explanation,
        xpAwarded: 15,
        polishedVersion: currentExercise.options[index],
      });
      award(15, 1);
    } else {
      penalize();
      setFeedback({
        isMastered: false,
        isConcluded: true,
        feedback: currentExercise.explanation || 'Notice how the actions sound together out loud. Keeping them aligned gives the sentence effortless harmony.',
        polishedVersion: currentExercise.options[currentExercise.correctIndex],
        xpDeducted: 5,
      });
      slip({
        pillar,
        tier: 1,
        word: currentExercise.word,
        originalSentence: currentExercise.options[index],
        reframedSentence: currentExercise.options[currentExercise.correctIndex],
        structuralDiagnosis: currentExercise.explanation || 'Awkward syntax selected in spot-and-fix drill.',
        ruleOfThumb: currentExercise.explanation || '',
      }, 'Tier 1');
    }
  };

  // Tier 2 (one-shot)
  const handleSwapToken = (token) => {
    if (swappedToken !== null || feedback) return;
    triggerHaptic('light');
    setSwappedToken(token);
    const isCorrect = token.toLowerCase() === (currentExercise.correctToken || '').toLowerCase();
    if (isCorrect) {
      setFeedback({
        isMastered: true,
        feedback: currentExercise.explanation,
        xpAwarded: 20,
        polishedVersion: currentExercise.polishedSentence,
      });
      award(20, 2);
    } else {
      penalize();
      setFeedback({
        isMastered: false,
        isConcluded: true,
        feedback: currentExercise.explanation || 'Listen closely to the breath: the natural connector provides smooth transition between the two clauses.',
        polishedVersion: currentExercise.polishedSentence,
        xpDeducted: 5,
      });
      slip({
        pillar,
        tier: 2,
        word: currentExercise.word,
        originalSentence: `${currentExercise.beforeText || ''}${token}${currentExercise.afterText || ''}`,
        reframedSentence: currentExercise.polishedSentence || '',
        structuralDiagnosis: currentExercise.explanation || 'Weak connector chosen during polish drill.',
        ruleOfThumb: currentExercise.explanation || '',
      }, 'Tier 2');
    }
  };

  // Nuance Duel A: "Which word fits?"
  const handleNuanceDuelSelect = (chosenWord) => {
    if (nuanceSelection !== null || feedback) return;
    triggerHaptic('light');
    setNuanceSelection(chosenWord);

    const target = currentExercise.correctWord || currentExercise.correctMapping?.sentence1 || currentExercise.word;
    const isCorrect = norm(chosenWord) === norm(target);
    const resolvedSentence = currentExercise.sentence1
      ? currentExercise.sentence1.replace(/_{2,}/g, target)
      : undefined;

    if (isCorrect) {
      setFeedback({
        isMastered: true,
        feedback: currentExercise.nuanceExplanation || currentExercise.explanation,
        xpAwarded: 15,
        polishedVersion: resolvedSentence,
      });
      award(15, selectedTier);
    } else {
      penalize();
      setFeedback({
        isMastered: false,
        isConcluded: true,
        feedback: currentExercise.nuanceExplanation || currentExercise.explanation,
        polishedVersion: resolvedSentence,
        xpDeducted: 5,
      });
      slip({
        pillar: 'context',
        tier: selectedTier,
        word: target,
        originalSentence: currentExercise.sentence1 ? currentExercise.sentence1.replace(/_{2,}/g, chosenWord) : '',
        reframedSentence: resolvedSentence || '',
        structuralDiagnosis: `Near-synonym confusion between "${currentExercise.word}" and "${currentExercise.synonymWord}". ${currentExercise.nuanceExplanation || ''}`,
        ruleOfThumb: currentExercise.hint || currentExercise.nuanceExplanation || '',
      }, 'Nuance Duel');
    }
  };

  // Nuance Duel B: "Spot the difference"
  const handleNuanceDuelMatch = () => {
    if (feedback || !nuanceSelection?.sentence1 || !nuanceSelection?.sentence2) return;
    triggerHaptic('light');

    const s1Target = currentExercise.correctMapping?.sentence1 || currentExercise.word;
    const s2Target = currentExercise.correctMapping?.sentence2 || currentExercise.synonymWord;
    const isCorrect = norm(nuanceSelection.sentence1) === norm(s1Target) && norm(nuanceSelection.sentence2) === norm(s2Target);
    const resolvedSentence = currentExercise.sentence1
      ? `${currentExercise.sentence1.replace(/_{2,}/g, s1Target)} | ${(currentExercise.sentence2 || '').replace(/_{2,}/g, s2Target)}`
      : undefined;

    if (isCorrect) {
      setFeedback({
        isMastered: true,
        feedback: currentExercise.nuanceExplanation || currentExercise.explanation,
        xpAwarded: 20,
        polishedVersion: resolvedSentence,
      });
      award(20, selectedTier);
    } else {
      penalize();
      setFeedback({
        isMastered: false,
        isConcluded: true,
        feedback: currentExercise.nuanceExplanation || currentExercise.explanation,
        polishedVersion: resolvedSentence,
        xpDeducted: 5,
      });
      const wrongS1 = (currentExercise.sentence1 || '').replace(/_{2,}/g, nuanceSelection.sentence1);
      const wrongS2 = (currentExercise.sentence2 || '').replace(/_{2,}/g, nuanceSelection.sentence2);
      slip({
        pillar: 'context',
        tier: selectedTier,
        word: s1Target || currentExercise.word,
        originalSentence: wrongS1 && wrongS2 ? `${wrongS1} | ${wrongS2}` : `${nuanceSelection.sentence1} vs ${nuanceSelection.sentence2}`,
        reframedSentence: resolvedSentence || '',
        structuralDiagnosis: `Mismatched synonym contexts: "${currentExercise.word}" and "${currentExercise.synonymWord}".`,
        ruleOfThumb: currentExercise.hint || currentExercise.nuanceExplanation || '',
      }, 'Nuance Duel');
    }
  };

  // Tactile Clause Builder submit
  const handleCheckClauseBuilder = () => {
    if (feedback || !currentExercise || clauseOrder.length !== shuffledClauses.length) return;
    triggerHaptic('light');
    const built = clauseOrder.map(i => shuffledClauses[i]?.text || '').join(' ').trim();
    const target = (currentExercise.targetSentence || currentExercise.clauses?.join(' ') || '').trim();
    const isCorrect = norm(built) === norm(target);
    const xp = selectedTier === 2 ? 20 : 15;

    if (isCorrect) {
      setFeedback({
        isMastered: true,
        feedback: currentExercise.explanation,
        salientFeature: currentExercise.featureTag,
        xpAwarded: xp,
        polishedVersion: target,
      });
      award(xp, selectedTier);
    } else {
      penalize(true);
      setFeedback({
        isMastered: false,
        isConcluded: true,
        feedback: currentExercise.explanation || 'Notice how leading with context lets the main clause land cleanly.',
        salientFeature: currentExercise.featureTag,
        polishedVersion: target,
        xpDeducted: 5,
      });
      slip({
        pillar,
        tier: selectedTier,
        word: currentExercise.word,
        originalSentence: built,
        reframedSentence: target,
        structuralDiagnosis: currentExercise.explanation || 'Clause order interrupted natural English flow.',
        ruleOfThumb: currentExercise.explanation || '',
      }, 'Clause Builder');
    }
  };

  // Tactile Tap-to-Punctuate submit
  const buildPunctuatedText = (segments = [], marks = []) => {
    let out = '';
    for (let i = 0; i < segments.length; i++) {
      out += segments[i];
      if (i < segments.length - 1) {
        const mk = marks[i];
        out += mk && mk !== 'none' ? `${mk} ` : ' ';
      }
    }
    return out.replace(/\s+/g, ' ').trim();
  };

  const handleCheckPunctuate = () => {
    if (feedback || !currentExercise) return;
    triggerHaptic('light');
    const expected = currentExercise.correctMarks || [];
    const isCorrect = expected.every((exp, i) => {
      const got = punctMarks[i] || 'none';
      return (exp === '' ? 'none' : exp) === got;
    });
    const userText = buildPunctuatedText(currentExercise.segments, punctMarks);
    const targetText = Array.isArray(currentExercise.segments) && currentExercise.segments.length >= 2
      ? buildPunctuatedText(currentExercise.segments, expected)
      : (currentExercise.targetSentence || '');
    const xp = selectedTier === 2 ? 20 : 15;

    if (isCorrect) {
      setFeedback({
        isMastered: true,
        feedback: currentExercise.explanation,
        salientFeature: currentExercise.featureTag,
        xpAwarded: xp,
        polishedVersion: targetText,
      });
      award(xp, selectedTier);
    } else {
      penalize(true);
      setFeedback({
        isMastered: false,
        isConcluded: true,
        feedback: currentExercise.explanation || 'Notice where a natural breath pause prevents the clauses from colliding.',
        salientFeature: currentExercise.featureTag,
        polishedVersion: targetText,
        xpDeducted: 5,
      });
      slip({
        pillar: 'punctuation',
        tier: selectedTier,
        word: currentExercise.word,
        originalSentence: userText,
        reframedSentence: targetText,
        structuralDiagnosis: currentExercise.explanation || 'Punctuation pause misplaced.',
        ruleOfThumb: currentExercise.explanation || '',
      }, 'Punctuation');
    }
  };

  // Tier 3 & 4 free writing
  const handleSubmitWriting = async (e) => {
    e?.preventDefault();
    if (!userSubmission.trim() || isSubmitting || feedback?.isMastered) return;

    const words = userSubmission.trim().split(/\s+/);
    if (words.length < 4) {
      triggerHaptic('error');
      setFeedback({ isMastered: false, nudge: 'Please compose a complete, expressive thought (at least 4 words).' });
      return;
    }

    if (isUnchangedChallenge(userSubmission, currentExercise)) {
      triggerHaptic('error');
      setFeedback({ isMastered: false, nudge: 'Change or repair the original sentence rather than submitting it unchanged.' });
      return;
    }

    const isExactModel = matchesModelAnswer(userSubmission, currentExercise);
    if (!isExactModel && !hasExerciseTargetWord(currentExercise?.word, userSubmission, currentExercise)) {
      triggerHaptic('error');
      setFeedback({ isMastered: false, nudge: `Remember to weave the target word "${currentExercise.word}" into your sentence.` });
      return;
    }

    // If the user explicitly clicked "Use coach's version" and submitted it verbatim,
    // conclude the drill honestly with 0 XP (no Vault redemption or habit boost).
    if (usedModelAnswerRef.current && isExactModel) {
      setFeedback({
        isMastered: false,
        isConcluded: true,
        feedback: 'Review the coach’s phrasing above and try writing it from scratch next time.',
        polishedVersion: userSubmission.trim(),
        xpAwarded: 0,
        xpDeducted: 0,
      });
      recordRoundOutcome(0, false);
      triggerPrefetch(selectedTier);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = isExactModel
        ? {
            isMastered: true,
            feedback: 'Spot on! You nailed the exact revision.',
            polishedVersion: userSubmission.trim(),
            nudge: '',
            habitKey: '',
          }
        : await evaluateCraftSubmission(
            pillar,
            selectedTier,
            currentExercise.word,
            currentExercise.challenge || currentExercise.prompt,
            userSubmission,
            attemptCount,
            userEnglishLevel,
            currentExercise.samplePolished || currentExercise.reframedSentence || ''
          );

      if (res.isMastered) {
        const xpEarned = res.xpAwarded || (selectedTier === 3 ? 25 : 35);
        setFeedback({ ...res, xpAwarded: xpEarned });
        award(xpEarned, selectedTier, {
          redeemedMistakeId: selectedTier === 3 ? (currentExercise.vaultMistakeId || currentExercise.id || null) : null,
        });
        if (selectedTier === 3) targetMistakeRef.current = null;
        if (uid) {
          recordStudioHabitSuccess(uid, { pillar, habitKey: res.habitKey || null }).catch(err => console.error(err));
        }
      } else {
        setFeedback(res);
        setAttemptCount(a => a + 1);
        penalize(false);
        // Tier 4: record the writing slip once per exercise
        if (selectedTier === 4 && !hasRecordedSlipForSessionRef.current) {
          hasRecordedSlipForSessionRef.current = true;
          slip({
            pillar,
            tier: 4,
            word: currentExercise.word,
            originalSentence: userSubmission,
            reframedSentence: res.polishedVersion || '',
            structuralDiagnosis: res.structuralDiagnosis || res.feedback || 'Awkward phrasing in creative synthesis drill.',
            ruleOfThumb: res.ruleOfThumb || res.cadenceNotes || '',
            habitKey: res.habitKey || null,
            errorTags: res.errorTags || [pillar],
          }, 'Tier 4');
        }
      }
    } catch (err) {
      console.error(err);
      showToast('Could not reach the writing coach. Try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveToAnthology = async () => {
    const textToSave = feedback?.polishedVersion || userSubmission;
    if (!textToSave || !uid || savedToAnthology) return;
    const seq = loadSeqRef.current;
    setSavedToAnthology(true);
    try {
      await saveToAnthology(uid, {
        sentence: textToSave,
        word: currentExercise?.word || '',
        pillar,
      });
      triggerHaptic('success');
      showToast('Saved to your Anthology');
    } catch (err) {
      if (seq === loadSeqRef.current) setSavedToAnthology(false);
      console.error(err);
      showToast('Could not save. Try again.');
    }
  };

  const handleSelectTier = (tierNum) => {
    const status = tierUnlockStatus[tierNum];
    if (!status?.unlocked) {
      triggerHaptic('error');
      showToast(status.reason);
      return;
    }
    triggerHaptic('light');
    targetMistakeRef.current = null;
    setSelectedTier(tierNum);
  };

  const handleSkip = () => {
    if (deckLoading) return;
    triggerHaptic('light');
    targetMistakeRef.current = null;
    loadNextExercise(selectedTier);
  };

  const handleListen = () => {
    let text = '';
    if (currentExercise?.type === 'nuance-duel') {
      const s1Word = currentExercise.correctMapping?.sentence1 || currentExercise.correctWord || currentExercise.word;
      const s2Word = currentExercise.correctMapping?.sentence2 || currentExercise.synonymWord;
      const s1Resolved = (currentExercise.sentence1 || '').replace(/_{2,}/g, s1Word);
      if (currentExercise.subType === 'spot-the-difference' && currentExercise.sentence2) {
        text = `${s1Resolved}. ... ${currentExercise.sentence2.replace(/_{2,}/g, s2Word)}.`;
      } else {
        text = s1Resolved;
      }
    } else if (currentExercise?.type === 'spot-and-fix') {
      text = selectedOption !== null
        ? (currentExercise.options?.[currentExercise.correctIndex] || currentExercise.clunkySentence)
        : (currentExercise.clunkySentence || currentExercise.options?.[0] || '');
    } else if (currentExercise?.type === 'clause-builder' || currentExercise?.type === 'tap-to-punctuate') {
      text = currentExercise.targetSentence || '';
    } else {
      text = feedback?.polishedVersion || currentExercise?.polishedSentence || currentExercise?.challenge || currentExercise?.samplePolished || '';
    }
    triggerHaptic('light');
    playSentenceCadence(text, {
      onStart: () => setIsListening(true),
      onEnd: () => setIsListening(false),
    });
  };

  const isDuel = currentExercise?.type === 'nuance-duel';
  const isClauseBuilder = currentExercise?.type === 'clause-builder';
  const isTapToPunctuate = currentExercise?.type === 'tap-to-punctuate';
  const badgeText = isDuel
    ? `Nuance Duel · ${currentExercise.word} vs ${currentExercise.synonymWord}`
    : isClauseBuilder
    ? `Sentence Builder${currentExercise.featureTag ? ` · ${currentExercise.featureTag}` : ''}${currentExercise.word ? ` · “${currentExercise.word}”` : ''}`
    : isTapToPunctuate
    ? `Punctuate${currentExercise.featureTag ? ` · ${currentExercise.featureTag}` : ''}${currentExercise.word ? ` · “${currentExercise.word}”` : ''}`
    : selectedTier === 1 ? `Spot & Fix${currentExercise?.featureTag ? ` · ${currentExercise.featureTag}` : ''}${currentExercise?.word ? ` · “${currentExercise.word}”` : ''}`
    : selectedTier === 2 ? `Polish${currentExercise?.featureTag ? ` · ${currentExercise.featureTag}` : ''}${currentExercise?.type !== 'tap-to-swap' && currentExercise?.word ? ` · “${currentExercise.word}”` : ''}`
    : selectedTier === 3 ? (currentExercise?.word ? `Rehabilitate · “${currentExercise.word}”` : 'Rehabilitate')
    : (currentExercise?.word ? `Craft With · “${currentExercise.word}”` : 'Craft');

  const choiceStyle = (state, answered) => {
    // state: 'ok' | 'bad' | 'idle'
    let border = '1px solid var(--line)';
    let bg = 'var(--card)';
    if (state === 'ok') { border = '1.5px solid var(--ok)'; bg = 'var(--okbg)'; }
    if (state === 'bad') { border = '1.5px solid var(--bad)'; bg = 'var(--badbg)'; }
    return {
      border,
      background: bg,
      color: 'var(--fg)',
      cursor: answered ? 'default' : 'pointer',
      opacity: answered && state === 'idle' ? 0.5 : 1,
      transition: 'all 0.15s ease',
      fontFamily: 'inherit'
    };
  };

  const slotButton = (key) => {
    const placed = nuanceSelection?.[key];
    const other = key === 'sentence1' ? 'sentence2' : 'sentence1';
    return (
      <button
        type="button"
        disabled={feedback !== null}
        onClick={() => {
          if (nuanceActiveChip) {
            setNuanceSelection(prev => ({
              [key]: nuanceActiveChip,
              [other]: prev?.[other] === nuanceActiveChip ? null : prev?.[other],
            }));
            setNuanceActiveChip(null);
            triggerHaptic('light');
          } else if (placed) {
            setNuanceSelection(prev => ({ ...prev, [key]: null }));
          }
        }}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          padding: '2px 10px',
          margin: '0 4px',
          borderRadius: '999px',
          border: placed ? '1.5px solid var(--acc2)' : '1.5px dashed var(--line)',
          background: placed ? 'var(--accbg)' : 'transparent',
          color: placed ? 'var(--acc2)' : 'var(--mute)',
          fontWeight: 600,
          fontSize: '13px',
          fontFamily: 'inherit',
          cursor: 'pointer'
        }}
      >
        {placed ? `${placed} ✕` : (nuanceActiveChip ? `Place “${nuanceActiveChip}”` : 'Tap to place')}
      </button>
    );
  };

  const roundProgressPos = (roundStats.count % ROUND_SIZE) || (showRoundSummary ? ROUND_SIZE : 0);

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
      <NavBar backLabel={backLabel} onBack={onBack} title={`${pillarMeta.label} drills`} />

      <div style={{ padding: '16px 20px 0', maxWidth: '720px', margin: '0 auto' }}>
        {/* Tier Selector Segments (v1 unlock rules) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: '6px',
            padding: '4px',
            borderRadius: '14px',
            background: 'var(--card2)',
            marginBottom: '10px'
          }}
        >
          {TIER_TABS.map((label, idx) => {
            const tierNum = idx + 1;
            const isSelected = selectedTier === tierNum;
            const isLocked = !tierUnlockStatus[tierNum]?.unlocked;
            return (
              <button
                key={tierNum}
                type="button"
                onClick={() => handleSelectTier(tierNum)}
                title={isLocked ? tierUnlockStatus[tierNum].reason : label}
                aria-disabled={isLocked}
                style={{
                  padding: '8px 4px',
                  borderRadius: '10px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  textAlign: 'center',
                  background: isSelected ? 'var(--card)' : 'transparent',
                  color: isSelected ? 'var(--fg)' : isLocked ? 'var(--fg3)' : 'var(--mute)',
                  border: isSelected ? '1px solid var(--line)' : 'none',
                  cursor: isLocked ? 'not-allowed' : 'pointer',
                  opacity: isLocked ? 0.65 : 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  transition: 'background 0.2s, color 0.2s'
                }}
              >
                {label}
                {isLocked && (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }} aria-hidden="true">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>

        {/* Pillar rank, round momentum & next requirement */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            fontSize: '12.5px',
            padding: '0 4px',
            marginBottom: '10px',
            color: pillarLevel.isCapped ? 'var(--org2)' : 'var(--fg3)'
          }}
        >
          <span style={{ fontWeight: 600, color: pillarLevel.isCapped ? 'var(--org2)' : 'var(--fg2)', flex: 'none' }}>
            {pillarMeta.label}: {pillarLevel.rank} · Lvl {pillarLevel.level}
          </span>
          <span style={{ textAlign: 'right' }}>{pillarLevel.nextRequirement}</span>
        </div>

        {/* Playful 5-Drill Round Bar + Combo Flame */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '0 4px',
            marginBottom: '16px'
          }}
        >
          <div style={{ flex: 1, display: 'flex', gap: '4px' }} aria-label={`Round progress ${roundProgressPos} of ${ROUND_SIZE}`}>
            {Array.from({ length: ROUND_SIZE }).map((_, idx) => (
              <span
                key={idx}
                style={{
                  flex: 1,
                  height: '4px',
                  borderRadius: '999px',
                  background: idx < roundProgressPos ? 'var(--acc)' : 'var(--card3)',
                  transition: 'background 0.25s ease'
                }}
              />
            ))}
          </div>
          <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--fg3)', flex: 'none' }}>
            {roundProgressPos}/{ROUND_SIZE}
          </span>
          {roundStats.streak >= 2 && (
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: '999px',
                background: 'var(--orgbg)',
                color: 'var(--org2)',
                flex: 'none'
              }}
            >
              🔥 {roundStats.streak} streak
            </span>
          )}
        </div>

        {/* Eyebrow + XP delta + Listen + Skip */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flexWrap: 'wrap' }}>
            <span style={selectedTier === 3 ? { ...eyebrowStyle, color: 'var(--org2)' } : eyebrowStyle}>
              {TIER_EYEBROWS[selectedTier - 1]}
            </span>
            <AnimatePresence>
              {xpDelta && (
                <m.span
                  key={xpDelta.key}
                  initial={{ opacity: 0, y: -4, scale: 0.8 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.8 }}
                  transition={springs.pop}
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '999px',
                    background: xpDelta.amount > 0 ? 'var(--okbg)' : 'var(--badbg)',
                    color: xpDelta.amount > 0 ? 'var(--ok)' : 'var(--bad)'
                  }}
                >
                  {xpDelta.amount > 0 ? `+${xpDelta.amount} XP` : `${xpDelta.amount} XP`}
                </m.span>
              )}
            </AnimatePresence>
          </div>

          {currentExercise && !deckLoading && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 'none' }}>
              <button
                type="button"
                onClick={handleListen}
                aria-label="Listen to sentence cadence"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  background: isListening ? 'var(--accbg)' : 'var(--card2)',
                  border: isListening ? '1px solid var(--acc)' : '1px solid var(--line)',
                  borderRadius: '999px',
                  padding: '4px 10px',
                  color: isListening ? 'var(--acc2)' : 'var(--fg2)',
                  fontSize: '12.5px',
                  cursor: 'pointer',
                  flex: 'none'
                }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                </svg>
                {isListening ? 'Playing…' : 'Listen'}
              </button>
              {!feedback?.isMastered && !feedback?.isConcluded && (
                <button
                  type="button"
                  onClick={handleSkip}
                  aria-label="Skip this drill"
                  style={{
                    background: 'transparent',
                    border: '1px solid var(--line)',
                    borderRadius: '999px',
                    padding: '4px 10px',
                    color: 'var(--fg3)',
                    fontSize: '12.5px',
                    cursor: 'pointer',
                    flex: 'none'
                  }}
                >
                  Skip
                </button>
              )}
            </div>
          )}
        </div>

        {/* A plain keyed element with a CSS fade-in. */}
          <div
            key={deckLoading ? 'loading' : `${pillar}-${selectedTier}-${currentExercise?.word || 'card'}-${loadSeqRef.current}`}
            className="step-enter"
            style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
          >
            {deckLoading ? (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '48px 0',
                  color: 'var(--fg3)',
                  fontSize: '14px'
                }}
              >
                <span className="spin" style={{ width: '24px', height: '24px', borderColor: 'var(--line)', borderTopColor: 'var(--acc2)' }} />
                Preparing your drill…
              </div>
            ) : !currentExercise ? (
              /* Recovery UI */
              <div style={{ textAlign: 'center', padding: '32px 16px', display: 'flex', flexDirection: 'column', gap: '14px', alignItems: 'center' }}>
                <p style={{ margin: 0, color: 'var(--fg3)', fontSize: '15px' }}>
                  Exercise took longer than expected to prepare.
                </p>
                <Button variant="primary" size="sm" onClick={() => loadNextExercise(selectedTier)}>
                  Try Next Exercise
                </Button>
              </div>
            ) : (
              <>
                <span
                  style={{
                    alignSelf: 'flex-start',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    padding: '3px 8px',
                    borderRadius: '6px',
                    background: 'var(--card2)',
                    color: 'var(--acc2)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em'
                  }}
                >
                  {badgeText}
                </span>

                {/* ===== CLAUSE BUILDER (Sentence Formation & Flow) ===== */}
                {isClauseBuilder && (
                  <>
                    <h2 style={promptStyle}>{currentExercise.instruction || 'Tap the phrases in order to form a native sentence'}</h2>
                    {/* Assembled Sentence Tray */}
                    <div
                      style={{
                        minHeight: '88px',
                        background: 'var(--card)',
                        borderRadius: '20px',
                        border: '1px solid var(--line)',
                        padding: '16px 18px',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignContent: 'flex-start',
                        gap: '8px'
                      }}
                    >
                      {clauseOrder.length === 0 ? (
                        <span style={{ color: 'var(--fg3)', fontSize: '15px', fontStyle: 'italic' }}>
                          Tap phrases below in natural English order…
                        </span>
                      ) : (
                        clauseOrder.map((poolIdx, pos) => (
                          <button
                            key={poolIdx}
                            type="button"
                            disabled={!!feedback}
                            onClick={() => {
                              triggerHaptic('light');
                              setClauseOrder(prev => prev.filter((_, idx) => idx !== pos));
                            }}
                            style={{
                              padding: '7px 12px',
                              borderRadius: '10px',
                              background: 'var(--accbg)',
                              border: '1px solid rgba(124, 136, 255, 0.35)',
                              color: 'var(--fg)',
                              fontSize: '15px',
                              fontWeight: 500,
                              cursor: feedback ? 'default' : 'pointer',
                              fontFamily: 'inherit',
                              textAlign: 'left'
                            }}
                          >
                            {feedback?.isMastered ? shuffledClauses[poolIdx]?.text : shuffledClauses[poolIdx]?.displayText}
                          </button>
                        ))
                      )}
                    </div>
                    {clauseOrder.length > 0 && (
                      <BreathMeter sentence={clauseOrder.map(i => shuffledClauses[i]?.text || '').join(' ')} />
                    )}
                    {/* Phrase Tile Pool */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                      {shuffledClauses.map((chunk, idx) => {
                        const used = clauseOrder.includes(idx);
                        return (
                          <button
                            key={idx}
                            type="button"
                            disabled={used || !!feedback}
                            onClick={() => {
                              triggerHaptic('light');
                              setClauseOrder(prev => [...prev, idx]);
                            }}
                            style={{
                              padding: '9px 14px',
                              borderRadius: '12px',
                              background: used ? 'var(--well)' : 'var(--card2)',
                              border: '1px solid var(--line)',
                              color: used ? 'var(--mute)' : 'var(--fg)',
                              opacity: used ? 0.35 : 1,
                              fontSize: '14.5px',
                              fontWeight: 500,
                              cursor: used || feedback ? 'default' : 'pointer',
                              fontFamily: 'inherit',
                              textAlign: 'left'
                            }}
                          >
                            {chunk.displayText}
                          </button>
                        );
                      })}
                    </div>
                    {!feedback && (
                      <div style={{ display: 'flex', gap: '10px' }}>
                        {clauseOrder.length > 0 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setClauseOrder([])}
                            style={{ width: 'auto', flex: 'none', padding: '0 16px' }}
                          >
                            Clear
                          </Button>
                        )}
                        <Button
                          variant={clauseOrder.length === shuffledClauses.length ? 'primary' : 'off'}
                          disabled={clauseOrder.length !== shuffledClauses.length}
                          onClick={handleCheckClauseBuilder}
                        >
                          {clauseOrder.length === shuffledClauses.length
                            ? 'Check sentence'
                            : `Place ${shuffledClauses.length - clauseOrder.length} more ${shuffledClauses.length - clauseOrder.length === 1 ? 'phrase' : 'phrases'}`}
                        </Button>
                      </div>
                    )}
                  </>
                )}

                {/* ===== TAP TO PUNCTUATE (Interactive Punctuation) ===== */}
                {isTapToPunctuate && (
                  <>
                    <h2 style={promptStyle}>{currentExercise.instruction || 'Tap each pause slot to place the right punctuation'}</h2>
                    <div
                      style={{
                        background: 'var(--card)',
                        borderRadius: '20px',
                        border: '1px solid var(--line)',
                        padding: '22px 20px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '14px'
                      }}
                    >
                      <div className="serif" style={{ fontSize: '20px', lineHeight: 1.7, color: 'var(--fg2)' }}>
                        {currentExercise.segments?.map((seg, idx) => {
                          const hasSlot = idx < currentExercise.segments.length - 1;
                          const mark = punctMarks[idx] || 'none';
                          const isActiveSlot = activePunctSlot === idx;
                          const expected = currentExercise.correctMarks?.[idx] || 'none';
                          const slotOk = feedback && mark === expected;
                          const slotBad = feedback && mark !== expected;
                          return (
                            <React.Fragment key={idx}>
                              <span>{seg}</span>
                              {hasSlot && (
                                <button
                                  type="button"
                                  disabled={!!feedback}
                                  onClick={() => {
                                    triggerHaptic('light');
                                    setActivePunctSlot(idx);
                                  }}
                                  aria-label={`Punctuation slot ${idx + 1}, currently ${mark}`}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    minWidth: '30px',
                                    height: '28px',
                                    padding: '0 8px',
                                    margin: '0 5px',
                                    borderRadius: '8px',
                                    fontFamily: 'var(--sans)',
                                    fontSize: '14px',
                                    fontWeight: 700,
                                    verticalAlign: 'middle',
                                    cursor: feedback ? 'default' : 'pointer',
                                    background: slotOk ? 'var(--okbg)' : slotBad ? 'var(--badbg)' : isActiveSlot ? 'var(--accbg)' : 'var(--card2)',
                                    border: slotOk ? '1.5px solid var(--ok)' : slotBad ? '1.5px solid var(--bad)' : isActiveSlot ? '1.5px solid var(--acc2)' : '1.5px dashed var(--line)',
                                    color: slotOk ? 'var(--ok)' : slotBad ? 'var(--bad)' : isActiveSlot ? 'var(--acc2)' : 'var(--fg3)'
                                  }}
                                >
                                  {mark === 'none' ? '·' : mark}
                                </button>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </div>
                      <BreathMeter sentence={buildPunctuatedText(currentExercise.segments, punctMarks)} />
                    </div>

                    {!feedback && (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '12px', color: 'var(--fg3)', fontWeight: 600 }}>
                            Slot {activePunctSlot + 1}:
                          </span>
                          {(currentExercise.allowedMarks || ['none', ',', ';', '—']).map((mk) => {
                            const selected = (punctMarks[activePunctSlot] || 'none') === mk;
                            return (
                              <button
                                key={mk}
                                type="button"
                                onClick={() => {
                                  triggerHaptic('light');
                                  setPunctMarks(prev => prev.map((v, i) => (i === activePunctSlot ? mk : v)));
                                  if (activePunctSlot + 1 < (currentExercise.segments?.length || 1) - 1) {
                                    setActivePunctSlot(activePunctSlot + 1);
                                  }
                                }}
                                style={{
                                  padding: '8px 16px',
                                  borderRadius: '999px',
                                  fontSize: '15px',
                                  fontWeight: 600,
                                  background: selected ? 'var(--accbg)' : 'var(--card2)',
                                  border: selected ? '1.5px solid var(--acc)' : '1px solid var(--line)',
                                  color: selected ? 'var(--acc2)' : 'var(--fg)',
                                  cursor: 'pointer',
                                  fontFamily: 'inherit'
                                }}
                              >
                                {mk === 'none' ? 'No mark' : mk}
                              </button>
                            );
                          })}
                        </div>
                        <Button variant="primary" onClick={handleCheckPunctuate}>
                          Check punctuation
                        </Button>
                      </>
                    )}
                  </>
                )}

                {/* ===== TIER 1: SPOT & FIX ===== */}
                {currentExercise.type === 'spot-and-fix' && (
                  <>
                    <h2 style={promptStyle}>{TIER1_PROMPTS[pillar] || TIER1_PROMPTS.flow}</h2>
                    {selectedOption !== null && (
                      <BreathMeter sentence={currentExercise.options?.[currentExercise.correctIndex]} />
                    )}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {currentExercise.options?.map((opt, idx) => {
                        const answered = selectedOption !== null;
                        const isChosen = selectedOption === idx;
                        const isCorrect = idx === currentExercise.correctIndex;
                        const state = answered && isCorrect ? 'ok' : answered && isChosen ? 'bad' : 'idle';
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => handleSelectOption(idx)}
                            disabled={answered}
                            style={{
                              textAlign: 'left',
                              padding: '16px 18px',
                              borderRadius: '16px',
                              fontSize: '15.5px',
                              lineHeight: 1.45,
                              ...choiceStyle(state, answered)
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                              <span style={{ fontWeight: 700, color: 'var(--acc2)', fontSize: '14px' }}>
                                {String.fromCharCode(65 + idx)}
                              </span>
                              <div style={{ flex: 1 }}>{opt}</div>
                              {answered && isCorrect && (
                                <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ok)', flex: 'none', marginTop: '2px' }}>✓ Natural</span>
                              )}
                              {answered && isChosen && !isCorrect && (
                                <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--bad)', flex: 'none', marginTop: '2px' }}>✗ Clunky</span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                {/* ===== TIER 2: POLISH (spot & tap-to-swap) ===== */}
                {currentExercise.type === 'tap-to-swap' && (
                  <>
                    <h2 style={promptStyle}>
                      {flawSpotted ? 'Pick the cleaner replacement below' : 'Tap the clunky phrase or swap it below'}
                    </h2>
                    <div
                      style={{
                        background: 'var(--card)',
                        borderRadius: '20px',
                        border: '1px solid var(--line)',
                        padding: '24px 20px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '14px'
                      }}
                    >
                      <div className="serif" style={{ fontSize: '20px', lineHeight: 1.6, color: 'var(--fg2)' }}>
                        {renderClickableText(
                          currentExercise.beforeText,
                          currentExercise.distractorSpans,
                          (phrase) => {
                            triggerHaptic('light');
                            setSpotDecoyMsg(`“${phrase}” already fits cleanly here—keep looking for a clumsier phrase.`);
                          },
                          !!feedback
                        )}
                        {(() => {
                          const ok = swappedToken && swappedToken.toLowerCase() === (currentExercise.correctToken || '').toLowerCase();
                          const revealed = Boolean(swappedToken || flawSpotted);
                          return (
                            <button
                              type="button"
                              disabled={!!feedback}
                              onClick={() => {
                                triggerHaptic('light');
                                setFlawSpotted(true);
                                setSpotDecoyMsg('');
                              }}
                              style={revealed ? {
                                display: 'inline-flex',
                                alignItems: 'center',
                                padding: '1px 10px',
                                borderRadius: '8px',
                                background: swappedToken ? (ok ? 'var(--okbg)' : 'var(--badbg)') : 'rgba(124, 136, 255, 0.22)',
                                border: swappedToken ? `1.5px solid ${ok ? 'var(--ok)' : 'var(--bad)'}` : '1.5px solid var(--acc)',
                                color: swappedToken ? (ok ? 'var(--ok)' : 'var(--bad)') : 'var(--acc2)',
                                fontWeight: 600,
                                fontFamily: 'inherit',
                                fontSize: 'inherit',
                                cursor: feedback ? 'default' : 'pointer',
                                margin: '0 4px'
                              } : {
                                background: 'transparent',
                                border: 'none',
                                borderBottom: '1.5px dotted rgba(255,255,255,0.28)',
                                padding: '0 2px',
                                margin: 0,
                                font: 'inherit',
                                color: 'inherit',
                                cursor: feedback ? 'default' : 'pointer',
                              }}
                            >
                              {swappedToken || currentExercise.currentWeakToken || '______'}
                            </button>
                          );
                        })()}
                        {renderClickableText(
                          currentExercise.afterText,
                          currentExercise.distractorSpans,
                          (phrase) => {
                            triggerHaptic('light');
                            setSpotDecoyMsg(`“${phrase}” already fits cleanly here—keep looking for a clumsier phrase.`);
                          },
                          !!feedback
                        )}
                      </div>
                      {spotDecoyMsg && !feedback && (
                        <div style={{ fontSize: '12.5px', color: 'var(--org2)' }}>{spotDecoyMsg}</div>
                      )}
                      {swappedToken && (
                        <BreathMeter
                          sentence={`${currentExercise.beforeText || ''}${swappedToken}${currentExercise.afterText || ''}`}
                        />
                      )}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                      {currentExercise.swappableTokens?.map((tok, i) => {
                        const answered = swappedToken !== null;
                        const isChosen = swappedToken === tok;
                        const isCorrect = tok.toLowerCase() === (currentExercise.correctToken || '').toLowerCase();
                        const state = answered && isCorrect ? 'ok' : answered && isChosen ? 'bad' : 'idle';
                        return (
                          <button
                            key={i}
                            type="button"
                            disabled={answered}
                            onClick={() => handleSwapToken(tok)}
                            style={{
                              padding: '9px 16px',
                              borderRadius: '999px',
                              fontSize: '15px',
                              fontWeight: 500,
                              ...choiceStyle(state, answered),
                              background: state === 'idle' ? 'var(--card2)' : choiceStyle(state, answered).background
                            }}
                          >
                            {tok} {state === 'ok' && '✓'} {state === 'bad' && '✗'}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                {/* ===== NUANCE DUEL (context pillar) ===== */}
                {isDuel && currentExercise.subType === 'which-word-fits' && (
                  <>
                    <h2 style={promptStyle}>Which word fits the tone and register most naturally?</h2>
                    <div
                      className="serif"
                      style={{
                        padding: '18px 20px',
                        background: 'var(--card)',
                        border: '1px solid var(--line)',
                        borderRadius: '18px',
                        fontSize: '18px',
                        lineHeight: 1.6,
                        color: 'var(--fg2)'
                      }}
                    >
                      {(() => {
                        const target = currentExercise.correctWord || currentExercise.correctMapping?.sentence1 || currentExercise.word;
                        const isMatch = norm(nuanceSelection) === norm(target);
                        return withBlank(
                          currentExercise.sentence1,
                          <span
                            style={{
                              display: 'inline-block',
                              minWidth: '80px',
                              textAlign: 'center',
                              padding: '1px 10px',
                              margin: '0 4px',
                              borderRadius: '8px',
                              borderBottom: '2px solid var(--acc2)',
                              fontWeight: 700,
                              color: nuanceSelection ? (isMatch ? 'var(--ok)' : 'var(--bad)') : 'var(--acc2)',
                              background: nuanceSelection ? (isMatch ? 'var(--okbg)' : 'var(--badbg)') : 'var(--accbg)'
                            }}
                          >
                            {nuanceSelection || '________'}
                          </span>
                        );
                      })()}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                      {duelChips.map((w, idx) => {
                        const answered = nuanceSelection !== null;
                        const isChosen = nuanceSelection === w;
                        const isTarget = norm(w) === norm(currentExercise.correctWord || currentExercise.correctMapping?.sentence1 || currentExercise.word);
                        const state = answered && isTarget ? 'ok' : answered && isChosen ? 'bad' : 'idle';
                        return (
                          <button
                            key={idx}
                            type="button"
                            disabled={answered}
                            onClick={() => handleNuanceDuelSelect(w)}
                            style={{
                              padding: '14px 16px',
                              borderRadius: '16px',
                              fontSize: '16px',
                              fontWeight: 600,
                              textAlign: 'center',
                              ...choiceStyle(state, answered)
                            }}
                          >
                            {w} {state === 'ok' && '✓'} {state === 'bad' && '✗'}
                          </button>
                        );
                      })}
                    </div>
                    {currentExercise.hint && !feedback && (
                      <div>
                        {!hintRevealed ? (
                          <button
                            type="button"
                            onClick={() => setHintRevealed(true)}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              padding: 0,
                              color: 'var(--acc2)',
                              fontSize: '13px',
                              fontWeight: 600,
                              cursor: 'pointer'
                            }}
                          >
                            Show nuance clue
                          </button>
                        ) : (
                          <div style={{ fontSize: '13px', color: 'var(--fg3)' }}>Clue: {currentExercise.hint}</div>
                        )}
                      </div>
                    )}
                  </>
                )}

                {isDuel && currentExercise.subType !== 'which-word-fits' && (
                  <>
                    <h2 style={promptStyle}>Match each near-synonym to its natural context</h2>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexWrap: 'wrap',
                        gap: '10px',
                        padding: '12px',
                        background: 'var(--card2)',
                        borderRadius: '14px'
                      }}
                    >
                      <span style={{ fontSize: '11.5px', color: 'var(--fg3)', fontWeight: 600, letterSpacing: '0.04em' }}>TAP TO ASSIGN</span>
                      {duelChips.map((w, idx) => {
                        const isAssigned = nuanceSelection?.sentence1 === w || nuanceSelection?.sentence2 === w;
                        const isActive = nuanceActiveChip === w;
                        return (
                          <button
                            key={idx}
                            type="button"
                            disabled={feedback !== null}
                            onClick={() => {
                              triggerHaptic('light');
                              if (isAssigned) {
                                setNuanceSelection(prev => ({
                                  sentence1: prev?.sentence1 === w ? null : prev?.sentence1,
                                  sentence2: prev?.sentence2 === w ? null : prev?.sentence2,
                                }));
                                setNuanceActiveChip(null);
                              } else {
                                setNuanceActiveChip(isActive ? null : w);
                              }
                            }}
                            style={{
                              padding: '6px 14px',
                              borderRadius: '999px',
                              border: isActive ? '2px solid var(--acc2)' : '1px solid var(--line)',
                              background: isActive ? 'var(--accbg)' : 'var(--card)',
                              color: isAssigned ? 'var(--mute)' : 'var(--fg)',
                              fontWeight: 600,
                              fontSize: '14px',
                              fontFamily: 'inherit',
                              cursor: 'pointer',
                              transform: isActive ? 'scale(1.05)' : 'scale(1)',
                              transition: 'all 0.15s ease'
                            }}
                          >
                            {w} {isAssigned && '✓'}
                          </button>
                        );
                      })}
                    </div>
                    {['sentence1', 'sentence2'].map((key, i) => (
                      <div
                        key={key}
                        style={{
                          padding: '14px 16px',
                          borderRadius: '16px',
                          background: 'var(--card)',
                          border: '1px solid var(--line)',
                          lineHeight: 1.7,
                          fontSize: '15px'
                        }}
                      >
                        <div style={{ fontSize: '11.5px', color: 'var(--fg3)', fontWeight: 700, marginBottom: '4px', letterSpacing: '0.04em' }}>
                          SENTENCE {i + 1}
                        </div>
                        {withBlank(currentExercise[key] || '', slotButton(key))}
                      </div>
                    ))}
                    {!feedback && (
                      <Button
                        variant={nuanceSelection?.sentence1 && nuanceSelection?.sentence2 ? 'primary' : 'off'}
                        disabled={!nuanceSelection?.sentence1 || !nuanceSelection?.sentence2}
                        onClick={handleNuanceDuelMatch}
                      >
                        {!nuanceSelection?.sentence1 || !nuanceSelection?.sentence2 ? 'Assign both words to check' : 'Check nuances'}
                      </Button>
                    )}
                  </>
                )}

                {/* ===== TIER 3: VAULT REHAB ===== */}
                {selectedTier === 3 && !isDuel && currentExercise.type === 'vault-rehab' && (
                  <>
                    <h2 style={promptStyle}>
                      {currentExercise.vaultMistakeId ? 'Rewrite your past writing slip' : 'Rehabilitate this clunky thought'}
                    </h2>
                    <div
                      style={{
                        background: 'var(--card)',
                        borderRadius: '18px',
                        border: '1px solid var(--line)',
                        padding: '16px 18px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px'
                      }}
                    >
                      <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--bad)' }}>
                        ✗ {currentExercise.vaultMistakeId ? 'Past slip' : 'Clunky thought'}
                      </span>
                      <p className="serif" style={{ margin: 0, fontSize: '17px', fontStyle: 'italic', color: 'var(--fg2)' }}>
                        “{currentExercise.challenge}”
                      </p>
                      {currentExercise.hint && (
                        <div>
                          {!hintRevealed ? (
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic('light');
                                setHintRevealed(true);
                              }}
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
                              Show hint
                            </button>
                          ) : (
                            <div style={{ fontSize: '13px', color: 'var(--fg3)', lineHeight: 1.45 }}>
                              <strong style={{ color: 'var(--fg2)' }}>Hint: </strong>{currentExercise.hint}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* ===== TIER 4: CRAFT ===== */}
                {selectedTier === 4 && !isDuel && currentExercise.type === 'creative-synthesis' && (
                  <>
                    <h2 style={promptStyle}>{currentExercise.prompt}</h2>
                    {currentExercise.guideline && (
                      <div style={{ fontSize: '14px', color: 'var(--fg3)' }}>
                        Goal: {currentExercise.guideline}
                      </div>
                    )}
                  </>
                )}

                {/* Shared free-writing form for tiers 3 & 4 */}
                {(selectedTier === 3 || selectedTier === 4) && !isDuel && (
                  <form onSubmit={handleSubmitWriting} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <label style={{ fontSize: '14px', fontWeight: 600, display: 'block' }}>
                      {selectedTier === 3 ? 'Your repaired version' : (
                        <>Use target word: <strong style={{ color: 'var(--acc3)' }}>{currentExercise.word}</strong></>
                      )}
                    </label>
                    <textarea
                      className="inp"
                      rows={3}
                      value={userSubmission}
                      onChange={e => {
                        usedModelAnswerRef.current = false;
                        setUserSubmission(e.target.value);
                      }}
                      disabled={!!feedback?.isMastered}
                      placeholder={selectedTier === 3 ? 'Rewrite with natural harmony…' : `Compose a sentence using “${currentExercise.word}”…`}
                      style={{
                        ...textareaStyle,
                        border: feedback?.isMastered ? '1px solid var(--ok)' : textareaStyle.border
                      }}
                    />
                    {!feedback?.isMastered && (
                      <Button
                        type="submit"
                        variant={isSubmitting || !userSubmission.trim() ? 'off' : 'primary'}
                        disabled={isSubmitting || !userSubmission.trim()}
                        style={!userSubmission.trim() ? { color: 'var(--fg3)', opacity: 0.75 } : undefined}
                      >
                        {isSubmitting
                          ? (selectedTier === 3 ? 'Evaluating…' : 'Crafting…')
                          : (selectedTier === 3 ? 'Redeem sentence' : 'Submit sentence')}
                      </Button>
                    )}
                  </form>
                )}

                {/* ===== Feedback / 2-step coaching arc ===== */}
                <AnimatePresence>
                  {feedback && (
                    <m.div
                      ref={feedbackRef}
                      role="status"
                      aria-live="polite"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={springs.reveal}
                      style={{ overflow: 'hidden', scrollMarginBottom: '24px' }}
                    >
                      {feedback.isMastered || feedback.isConcluded ? (
                        <div
                          style={{
                            padding: '16px',
                            borderRadius: '16px',
                            background: feedback.isMastered ? 'var(--okbg)' : 'var(--orgbg)',
                            border: feedback.isMastered ? '1px solid rgba(91, 214, 155, 0.3)' : '1px solid rgba(255, 159, 46, 0.25)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '10px'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span style={{ color: feedback.isMastered ? 'var(--ok)' : 'var(--org2)', fontWeight: 600, fontSize: '14px' }}>
                              {feedback.isMastered
                                ? `✓ Mastered · +${feedback.xpAwarded || 20} XP`
                                : (feedback.xpDeducted ?? 5) > 0
                                ? `Needs polish · −${feedback.xpDeducted ?? 5} XP`
                                : 'Needs polish'}
                            </span>
                            {(feedback.salientFeature || currentExercise?.featureTag) && (
                              <span
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 600,
                                  padding: '2px 8px',
                                  borderRadius: '999px',
                                  background: 'rgba(255,255,255,0.08)',
                                  color: 'var(--fg2)'
                                }}
                              >
                                {feedback.salientFeature || currentExercise.featureTag}
                              </span>
                            )}
                          </div>
                          {feedback.feedback && (
                            <div style={{ fontSize: '14px', color: 'var(--fg2)', lineHeight: 1.5 }}>{feedback.feedback}</div>
                          )}
                          {feedback.polishedVersion && (
                            <div className="serif" style={{ fontSize: '15.5px', fontStyle: 'italic', color: 'var(--fg)', lineHeight: 1.5 }}>
                              {feedback.isMastered ? '' : 'Natural cadence: '}“{feedback.polishedVersion}”
                            </div>
                          )}
                          {feedback.polishedVersion && <BreathMeter sentence={feedback.polishedVersion} />}
                          {feedback.ruleOfThumb && (
                            <div style={{ fontSize: '12.5px', color: 'var(--fg3)', lineHeight: 1.4 }}>
                              <strong style={{ color: 'var(--fg2)' }}>Native ear rule: </strong>{feedback.ruleOfThumb}
                            </div>
                          )}
                          {(contextMeaningInDrill || recapWords.length > 0) && (
                            <div
                              style={{
                                padding: '10px 12px',
                                borderRadius: '12px',
                                background: 'rgba(255, 255, 255, 0.04)',
                                border: '1px solid var(--line)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '8px'
                              }}
                            >
                              <span
                                style={{
                                  fontSize: '10.5px',
                                  fontWeight: 600,
                                  color: 'var(--mute)',
                                  textTransform: 'uppercase',
                                  letterSpacing: '0.05em'
                                }}
                              >
                                Word recap
                              </span>
                              {contextMeaningInDrill && (
                                <div style={{ fontSize: '13px', color: 'var(--fg)', lineHeight: 1.45 }}>
                                  <strong style={{ color: 'var(--acc2)', fontWeight: 600 }}>In this sentence: </strong>
                                  {contextMeaningInDrill}
                                </div>
                              )}
                              {recapWords.map((entry) => (
                                <div key={entry.word} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                  <div style={{ fontSize: '13px', color: 'var(--fg2)', lineHeight: 1.4 }}>
                                    <strong className="serif" style={{ fontSize: '14.5px', fontWeight: 500, color: 'var(--fg)' }}>
                                      {entry.word}
                                    </strong>
                                    {entry.pos && (
                                      <span style={{ color: 'var(--mute)', fontSize: '12px' }}> · {entry.pos}</span>
                                    )}
                                    {entry.definition && (
                                      <span style={{ color: 'var(--fg2)' }}> — {entry.definition}</span>
                                    )}
                                  </div>
                                  {!contextMeaningInDrill && entry.contextMeaning && (
                                    <div style={{ fontSize: '12.5px', fontStyle: 'italic', color: 'var(--fg3)', lineHeight: 1.4 }}>
                                      {entry.contextMeaning}
                                    </div>
                                  )}
                                  {entry.forms.length > 0 && (
                                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '5px', marginTop: '2px' }}>
                                      <span style={{ fontSize: '11.5px', color: 'var(--mute)' }}>Forms:</span>
                                      {entry.forms.map((form) => (
                                        <span
                                          key={form}
                                          style={{
                                            fontSize: '11.5px',
                                            padding: '1px 7px',
                                            borderRadius: '999px',
                                            background: 'rgba(124, 136, 255, 0.12)',
                                            color: 'var(--acc2)',
                                            fontWeight: 500
                                          }}
                                        >
                                          {form}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                          {showRoundSummary && (
                            <div
                              style={{
                                padding: '10px 12px',
                                borderRadius: '12px',
                                background: 'rgba(124, 136, 255, 0.12)',
                                border: '1px solid rgba(124, 136, 255, 0.25)',
                                fontSize: '13px',
                                color: 'var(--acc3)',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center'
                              }}
                            >
                              <span>Round of {ROUND_SIZE} complete · {roundStats.clean}/{roundStats.count} clean</span>
                              <strong>{roundStats.xpNet >= 0 ? `+${roundStats.xpNet}` : roundStats.xpNet} XP</strong>
                            </div>
                          )}
                          <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                            <Button
                              variant="light"
                              size="sm"
                              onClick={() => {
                                if (showRoundSummary) {
                                  setRoundStats({ count: 0, clean: 0, xpNet: 0, streak: 0 });
                                }
                                targetMistakeRef.current = null;
                                loadNextExercise(selectedTier);
                              }}
                              style={{ flex: 1 }}
                            >
                              {showRoundSummary ? 'Next round' : 'Next exercise'}
                            </Button>
                            {feedback.isMastered && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={handleSaveToAnthology}
                                disabled={savedToAnthology}
                                style={{ width: 'auto', flex: 'none', color: savedToAnthology ? 'var(--ok)' : 'var(--acc2)' }}
                              >
                                {savedToAnthology ? '✓ In Anthology' : '+ Anthology'}
                              </Button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div
                          style={{
                            padding: '14px',
                            borderRadius: '14px',
                            background: 'var(--orgbg)',
                            border: '1px solid rgba(255, 159, 46, 0.25)',
                            color: 'var(--fg2)',
                            fontSize: '14px',
                            lineHeight: 1.45,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px'
                          }}
                        >
                          <strong style={{ color: 'var(--org2)', display: 'block' }}>
                            Spotlight nudge (attempt {Math.max(1, attemptCount - 1)})
                          </strong>
                          <div>{feedback.nudge || feedback.feedback}</div>
                          {attemptCount >= 2 && (currentExercise?.samplePolished || currentExercise?.reframedSentence || feedback.polishedVersion) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                usedModelAnswerRef.current = true;
                                setUserSubmission(currentExercise?.samplePolished || currentExercise?.reframedSentence || feedback.polishedVersion);
                              }}
                              style={{ alignSelf: 'flex-start', width: 'auto', color: 'var(--acc2)', padding: '4px 10px' }}
                            >
                              Use coach’s version
                            </Button>
                          )}
                        </div>
                      )}
                    </m.div>
                  )}
                </AnimatePresence>
                <ReportIssueButton
                  cacheRef={currentExercise?.cacheRef}
                  label="Report this exercise"
                  style={{ marginTop: '4px' }}
                />
              </>
            )}
          </div>
      </div>
    </div>
  );
}

export default DrillPage;
