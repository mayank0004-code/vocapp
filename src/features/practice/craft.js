/**
 * craft.js — shared Writing Studio engine data for the v2 practice screens.
 * Ported verbatim from src/pages/Studio.jsx (classic UI is the source of truth).
 */

export const PILLAR_KEYS = ['grammar', 'flow', 'context', 'punctuation'];

export const PILLARS = {
  grammar: { id: 'grammar', label: 'Grammar', fullTitle: 'Grammar & Harmony', corePrinciple: 'Keep actions and timing in sync across past and present.' },
  flow: { id: 'flow', label: 'Flow', fullTitle: 'Rhythm & Flow', corePrinciple: 'Help your thoughts glide from one breath to the next.' },
  context: { id: 'context', label: 'Context', fullTitle: 'Context & Register', corePrinciple: 'Put the word where it feels at home in conversation.' },
  punctuation: { id: 'punctuation', label: 'Punctuation', fullTitle: 'Punctuation & Cadence', corePrinciple: 'Punctuation is sheet music for your reader’s breath.' },
};

/** Resolve a stored pillar value (any case) to a pillar key, or null. */
export function normalizePillar(p) {
  const key = typeof p === 'string' ? p.toLowerCase().trim() : '';
  return PILLARS[key] ? key : null;
}

/** Map a single error tag to a pillar the same way Studio's recommendedPillar does. */
function pillarFromTag(t) {
  const lower = (t || '').toLowerCase();
  if (lower.includes('flow')) return 'flow';
  if (lower.includes('grammar')) return 'grammar';
  if (lower.includes('context') || lower.includes('vocab')) return 'context';
  if (lower.includes('punct')) return 'punctuation';
  return null;
}

/** Pillar of a vault mistake: explicit `pillar` field first, then its error tags. */
export function pillarOfMistake(m) {
  if (!m) return null;
  const direct = normalizePillar(m.pillar);
  if (direct) return direct;
  for (const t of m.errorTags || []) {
    const p = pillarFromTag(t);
    if (p) return p;
  }
  return null;
}

/** Studio.jsx recommendedPillar: most frequent pillar across all vault error tags, default 'flow'. */
export function getRecommendedPillar(vault) {
  if (!vault || vault.length === 0) return 'flow';
  const tagCounts = {};
  vault.forEach(m => {
    m.errorTags?.forEach(t => {
      const p = pillarFromTag(t);
      if (p) tagCounts[p] = (tagCounts[p] || 0) + 1;
    });
  });
  const sorted = Object.entries(tagCounts).sort(([, a], [, b]) => b - a);
  return sorted[0]?.[0] || 'flow';
}

/** True when at least one vault error tag maps to a pillar, i.e. getRecommendedPillar used real slips. */
export function hasPillarTaggedSlips(vault) {
  return (vault || []).some(m => m.errorTags?.some(t => pillarFromTag(t)));
}

/** Studio.jsx tierUnlockStatus (v1 unlock math). `vault` is ALL mistakes (open + redeemed). */
export function getTierUnlockStatus(pillarData = {}, vault = []) {
  const completions = pillarData?.tierCompletions || {};
  const totalPillarSolved = pillarData?.solved || 0;
  const needSpot = Math.max(0, 3 - (completions[1] || 0));
  const needPolish = Math.max(0, 3 - (completions[2] || 0));
  const needRehab = Math.max(0, 2 - (completions[3] || 0));
  return {
    1: { unlocked: true, reason: '' },
    2: {
      unlocked: (completions[1] || 0) >= 3 || totalPillarSolved >= 3,
      reason: `Complete ${needSpot} more Spot & Fix ${needSpot === 1 ? 'drill' : 'drills'} to unlock Polish`,
    },
    3: {
      unlocked: (completions[2] || 0) >= 3 || (Array.isArray(vault) && vault.some(isRehabilitableMistake)) || totalPillarSolved >= 6,
      reason: `Complete ${needPolish} more Polish ${needPolish === 1 ? 'drill' : 'drills'} to unlock Vault Rehab`,
    },
    4: {
      unlocked: (completions[3] || 0) >= 2 || totalPillarSolved >= 8,
      reason: `Complete ${needRehab} more Vault Rehab ${needRehab === 1 ? 'drill' : 'drills'} to unlock Craft`,
    },
  };
}

/* ── Audio Speech Synthesis (Studio.jsx playSentenceCadence) ── */
export function playSentenceCadence(text, { rate = 0.9, onStart, onEnd } = {}) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = rate;
  utterance.pitch = 1.0;
  try {
    const voices = window.speechSynthesis.getVoices();
    const naturalVoice = voices.find(v =>
      (v.name.includes('Samantha') || v.name.includes('Daniel') || v.name.includes('Google UK') || v.name.includes('Google US') || v.name.includes('Natural')) &&
      (v.lang.startsWith('en'))
    ) || voices.find(v => v.lang.startsWith('en'));
    if (naturalVoice) utterance.voice = naturalVoice;
  } catch {
    // Fallback to browser default
  }
  if (onStart) utterance.onstart = onStart;
  if (onEnd) {
    utterance.onend = onEnd;
    utterance.onerror = onEnd;
  }
  window.speechSynthesis.speak(utterance);
}

/* ── Fisher-Yates Shuffler ── */
export function shuffleArray(arr) {
  if (!Array.isArray(arr) || arr.length <= 1) return arr ? [...arr] : [];
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Strip sentence-start capitalization (first chunk) and trailing clause/sentence
 * punctuation from clause-builder tiles so players can't spot the opening or
 * closing phrase by casing, commas, or period alone.
 * Preserves "I" / contractions ("I'm") and ALL-CAPS acronyms.
 */
export function formatClauseChip(text, { isFirst = false, isLast = false } = {}) {
  let out = String(text || '').trim();
  if (!out) return out;
  // Strip trailing comma/semicolon too so opening adverbial phrases don't telegraph position
  if (isLast) {
    out = out.replace(/[.!?]+$/, '').trim();
  } else {
    out = out.replace(/[,;]+$/, '').trim();
  }
  if (isFirst) {
    const m = out.match(/^([\u201C\u2018"'([]*)([A-Z])(.*)$/s);
    if (m) {
      const [, prefix, firstChar, rest] = m;
      const firstWord = (firstChar + rest).split(/\s+/)[0] || '';
      const isPronounI = /^I(?:['\u2019][a-z]+)?[^a-zA-Z]*$/.test(firstWord);
      const isAcronym = /^[A-Z]{2,}/.test(firstWord);
      if (!isPronounI && !isAcronym) {
        out = `${prefix}${firstChar.toLowerCase()}${rest}`;
      }
    }
  }
  return out;
}

/**
 * Shuffle spot-and-fix options while remapping correctIndex so Option B never dominates.
 */
export function shuffleSpotAndFix(ex) {
  if (!ex || ex.type !== 'spot-and-fix' || !Array.isArray(ex.options) || ex.options.length < 2) return ex;
  const correctIdx = Number(ex.correctIndex);
  const tagged = ex.options.map((text, idx) => ({ text, isCorrect: idx === correctIdx }));
  const shuffled = shuffleArray(tagged);
  return {
    ...ex,
    options: shuffled.map((item) => item.text),
    correctIndex: Math.max(0, shuffled.findIndex((item) => item.isCorrect)),
  };
}

/**
 * Look up a drill's target word in the user's dictionary.
 * Checks exact lowercase match first, then matches any `wordFamily` form so
 * inflected drill words (e.g. "succinctly") still find the base entry.
 */
export function findDictionaryWord(allWords = [], targetWord = '') {
  const key = String(targetWord || '').toLowerCase().trim();
  if (!key || !Array.isArray(allWords) || allWords.length === 0) return null;
  const exact = allWords.find((w) => String(w?.word || '').toLowerCase().trim() === key);
  if (exact) return exact;
  return allWords.find((w) =>
    Array.isArray(w?.wordFamily) &&
    w.wordFamily.some((f) => typeof f === 'string' && f.toLowerCase().trim() === key)
  ) || null;
}

/** Curated Offline Seed Bank (verbatim from Studio.jsx) */
export function isRehabilitableMistake(mk) {
  if (!mk || mk.isRedeemed || mk.fixed) return false;
  const orig = typeof mk.originalSentence === 'string' ? mk.originalSentence.trim() : '';
  if (!orig || orig.split(/\s+/).length < 3) return false;
  if (/^[a-zA-Z_-]+\s+vs\.?\s+[a-zA-Z_-]+$/i.test(orig)) return false;
  return true;
}

export function vaultRehabFromMistake(vm, level = 1) {
  if (!vm?.originalSentence) return null;
  const model = vm.reframedSentence || '';
  return {
    type: 'vault-rehab',
    pillar: normalizePillar(vm.pillar) || pillarOfMistake(vm) || 'flow',
    tier: 3,
    level,
    word: vm.word || 'eloquent',
    challenge: vm.originalSentence,
    hint: vm.ruleOfThumb || vm.structuralDiagnosis || 'Rewrite this sentence to fix the error while keeping its core meaning.',
    samplePolished: model,
    reframedSentence: model,
    targetHabit: vm.habitKey || 'other',
    vaultMistakeId: vm.id || null,
  };
}

export function normalizeComparableSentence(str = '') {
  return normalizeVariantSpelling(str)
    .replace(/["\u201C\u201D]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isUnchangedChallenge(userInput, exercise) {
  const isRehab = exercise?.type === 'vault-rehab' || Number(exercise?.tier) === 3;
  if (!isRehab || !exercise?.challenge) return false;
  const sub = normalizeComparableSentence(userInput);
  return Boolean(sub) && sub === normalizeComparableSentence(exercise.challenge);
}

export function matchesModelAnswer(userInput, exercise) {
  const sub = normalizeComparableSentence(userInput);
  if (!sub) return false;
  const challengeNorm = normalizeComparableSentence(exercise?.challenge || '');
  if (challengeNorm && sub === challengeNorm) return false;
  const candidates = [exercise?.samplePolished, exercise?.reframedSentence]
    .map(normalizeComparableSentence)
    .filter(Boolean);
  return candidates.includes(sub);
}

const NON_OUR_VARIANTS = new Set([
  'four', 'your', 'hour', 'tour', 'pour', 'sour', 'flour', 'scour', 'dour',
  'devour', 'detour', 'contour', 'velour', 'amour', 'paramour'
]);
const UK_DOUBLE_L_STEMS = new Set([
  'travel', 'cancel', 'label', 'model', 'level', 'signal', 'tunnel', 'funnel',
  'channel', 'marshal', 'marvel', 'quarrel', 'counsel', 'jewel', 'fuel', 'duel',
  'dial', 'equal', 'pedal', 'total', 'rival', 'shovel', 'grovel', 'swivel',
  'snivel', 'libel', 'panel', 'enamel', 'bevel', 'cavil', 'chisel', 'drivel',
  'imperil', 'pencil', 'pummel', 'revel', 'stencil', 'towel', 'yodel'
]);

function normalizeVariantSpelling(text = '') {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/manoeuvre/g, 'maneuver')
    .replace(/manoeuvr/g, 'maneuver')
    .replace(/\b([a-z]{2,}our)\b/g, (m) => (NON_OUR_VARIANTS.has(m) ? m : m.replace(/our$/, 'or')))
    .replace(/([a-z]{2,})is(e|ed|es|ing|ation)\b/g, '$1iz$2')
    .replace(/([a-z]{2,})ys(e|ed|es|ing)\b/g, '$1yz$2')
    .replace(/([a-z]{2,})(t|b|v)re\b/g, '$1$2er')
    .replace(/\b([a-z]{2,}l)l(ed|ing|er)\b/g, (m, stem, suffix) => (UK_DOUBLE_L_STEMS.has(stem) ? `${stem}${suffix}` : m));
}

function matchesWordToken(targetWord, text) {
  const rawTarget = (targetWord || '').toLowerCase().trim();
  if (!rawTarget) return true;
  if (!text) return false;

  const target = normalizeVariantSpelling(rawTarget).replace(/^[^a-z]+|[^a-z]+$/g, '');
  const haystack = normalizeVariantSpelling(text);
  if (!target) return true;

  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = target.includes(' ') || target.includes('-')
    ? target.split(/[\s-]+/).map(esc).join('[\\s-]+')
    : esc(target);
  if (new RegExp(`\\b${pattern}[a-z]*\\b`, 'i').test(haystack)) return true;
  if (target.includes(' ')) return false;

  if (target.length > 4 && /(en|an)t$/i.test(target)) {
    const stem = target.slice(0, -1);
    if (new RegExp(`\\b${esc(stem)}[a-z]*\\b`, 'i').test(haystack)) return true;
  }
  if (target.length > 3 && target.endsWith('e')) {
    const stem = target.slice(0, -1);
    if (new RegExp(`\\b${esc(stem)}[a-z]*\\b`, 'i').test(haystack)) return true;
  }
  if (target.length > 3 && /[^aeiou]y$/i.test(target)) {
    const stem = target.slice(0, -1);
    if (new RegExp(`\\b${esc(stem)}(y|ies|ied|ying|ier|iest|ily|is|iz)?[a-z]*\\b`, 'i').test(haystack)) return true;
  }
  if (target.length > 5 && /(ed|es|er|ly|ic|al|is|us|ive)$/i.test(target)) {
    const stem = target.slice(0, target.endsWith('ive') ? -3 : -2);
    if (new RegExp(`\\b${esc(stem)}[a-z]*\\b`, 'i').test(haystack)) return true;
  }
  return false;
}

/**
 * Strict target-word check for Write & Combo Write flows.
 * Unlike matchesWordToken (which returns true on empty targets as a legacy T3
 * safeguard), this always returns false when targetWord or text is empty.
 */
export function matchesTargetWord(targetWord, text) {
  if (!targetWord || !String(targetWord).trim() || !text) return false;
  return matchesWordToken(targetWord, text);
}

export function hasExerciseTargetWord(targetWord, text, exercise = null) {
  if (!targetWord) return true;
  if (!text) return false;
  if (matchesWordToken(targetWord, text)) return true;

  // Safeguard for Tier 3 Vault rehab: if neither the flawed challenge nor the model correction
  // actually contains the slip's metadata `word` (e.g. a legacy near-synonym slip), don't trap the user.
  if (exercise?.type === 'vault-rehab' || Number(exercise?.tier) === 3) {
    const model = exercise.samplePolished || exercise.reframedSentence || '';
    const inChallenge = matchesWordToken(targetWord, exercise.challenge || '');
    const inModel = model ? matchesWordToken(targetWord, model) : false;
    if (!inChallenge && !inModel) return true;
  }
  return false;
}

/* ── Curated Offline Seed Bank (verbatim from Studio.jsx) ── */
export const SEED_BANK = {
  grammar: {
    1: [
      {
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
      },
      {
        type: 'spot-and-fix',
        word: 'meticulous',
        clunkySentence: 'She was always meticulous with her sketches, and carefully plan each stroke.',
        options: [
          'She was always meticulous with her sketches, and carefully plan each stroke.',
          'She was always meticulous with her sketches, and carefully planned each stroke.',
          'She was always meticulous with her sketches, and carefully plans each stroke.',
        ],
        correctIndex: 1,
        explanation: 'Once your sentence begins in the past ("she was"), keep the subsequent actions walking in the past ("planned").',
      },
      {
        type: 'spot-and-fix',
        word: 'diligent',
        clunkySentence: 'The student was diligent yesterday, and complete all his assignments.',
        options: [
          'The student was diligent yesterday, and complete all his assignments.',
          'The student was diligent yesterday, and completed all his assignments.',
          'The student is diligent yesterday, and completing all his assignments.',
        ],
        correctIndex: 1,
        explanation: 'Once your sentence begins in the past ("was diligent"), keep the next action in the past ("completed").',
      },
    ],
    2: [
      {
        type: 'tap-to-swap',
        word: 'articulate',
        beforeText: 'During the debate, the speaker ',
        afterText: ' her perspective with unmistakable clarity.',
        currentWeakToken: 'articulate',
        swappableTokens: ['articulate', 'articulated', 'was articulate to'],
        correctToken: 'articulated',
        polishedSentence: 'During the debate, the speaker articulated her perspective with unmistakable clarity.',
        explanation: 'The past event calls for the finished past action ("articulated"), keeping the scene in calm harmony.',
      },
      {
        type: 'tap-to-swap',
        word: 'candid',
        beforeText: 'In his recent interviews, he ',
        afterText: ' candid reflections about the lessons he learned.',
        currentWeakToken: 'share',
        swappableTokens: ['share', 'shares', 'is shared'],
        correctToken: 'shares',
        polishedSentence: 'In his recent interviews, he shares candid reflections about the lessons he learned.',
        explanation: 'A solo person in the present ("he") takes the s-sound action word: "he shares".',
      },
    ],
    3: [
      {
        type: 'vault-rehab',
        word: 'persistent',
        challenge: 'Yesterday he decide to stay persistent even when the rain starts.',
        hint: 'Whisper "Yesterday..." before each action. Both "decide" and "starts" need to walk in the past.',
        samplePolished: 'Yesterday he decided to stay persistent even when the rain started.',
      },
    ],
    4: [
      {
        type: 'creative-synthesis',
        word: 'diligent',
        prompt: 'Describe how someone tackled a daunting project from start to finish.',
        guideline: 'Keep all past actions unified in the past tense without slipping back into the present.',
        samplePolished: 'She remained diligent through months of quiet research, never wavering until the final draft was complete.',
      },
    ],
  },
  flow: {
    1: [
      {
        type: 'spot-and-fix',
        word: 'manoeuvre',
        clunkySentence: 'The road was narrow. The driver had to manoeuvre. He parked safely.',
        options: [
          'The road was narrow. The driver had to manoeuvre. He parked safely.',
          'Although the road was narrow, the driver manoeuvred carefully and parked safely.',
          'The road was narrow because he had to manoeuvre so he parked safely.',
        ],
        correctIndex: 1,
        explanation: 'Connecting the obstacle with "Although..." helps the sentence flow in one smooth breath.',
      },
      {
        type: 'spot-and-fix',
        word: 'ephemeral',
        clunkySentence: 'The rain was ephemeral. It stopped quickly. We walked outside.',
        options: [
          'The rain was ephemeral. It stopped quickly. We walked outside.',
          'The rain was ephemeral, so we were soon able to walk outside.',
          'The rain was ephemeral because it stopped so we walked outside.',
        ],
        correctIndex: 1,
        explanation: 'Using a simple connector like "so" gives the sentence an easy, natural rhythm.',
      },
      {
        type: 'spot-and-fix',
        word: 'resilient',
        clunkySentence: 'The team lost the first game. They stayed resilient. They won the championship.',
        options: [
          'The team lost the first game. They stayed resilient. They won the championship.',
          'Even though they lost the first game, the team stayed resilient and won the championship.',
          'The team lost the first game and they stayed resilient and they won.',
        ],
        correctIndex: 1,
        explanation: '"Even though..." bridges the early setback to the final win without choppy pauses.',
      },
    ],
    2: [
      {
        type: 'tap-to-swap',
        word: 'lucid',
        beforeText: 'Her explanation was completely lucid, ',
        afterText: ' the underlying concepts were notoriously complex.',
        currentWeakToken: 'and',
        swappableTokens: ['and', 'even though', 'because'],
        correctToken: 'even though',
        polishedSentence: 'Her explanation was completely lucid, even though the underlying concepts were notoriously complex.',
        explanation: '"Even though" bridges the contrast smoothly, showing how clarity triumphed over complexity.',
      },
      {
        type: 'tap-to-swap',
        word: 'faction',
        beforeText: 'Disagreements broke out between each rival faction, ',
        afterText: ' a quiet compromise was forged behind closed doors.',
        currentWeakToken: 'and so',
        swappableTokens: ['and so', 'yet', 'because'],
        correctToken: 'yet',
        polishedSentence: 'Disagreements broke out between each rival faction, yet a quiet compromise was forged behind closed doors.',
        explanation: '"Yet" provides a crisp pivot that balances the tension against the eventual resolution.',
      },
    ],
    3: [
      {
        type: 'vault-rehab',
        word: 'vivid',
        challenge: 'The memories were vivid. I closed my eyes. I felt like I was back there again.',
        hint: 'Use a connector like "as soon as" or "the moment" to combine the thoughts into a single fluid breath.',
        samplePolished: 'The memories were so vivid that the moment I closed my eyes, I felt like I was standing there again.',
      },
      {
        type: 'vault-rehab',
        word: 'manoeuvre',
        challenge: 'She strategically manoeuvred the trick to win.',
        hint: 'Clarify the path of the action by adding "her way through" or "the conversation toward".',
        samplePolished: 'She strategically manoeuvred her way through the complex challenge to secure the victory.',
      },
    ],
    4: [
      {
        type: 'creative-synthesis',
        word: 'serendipitous',
        prompt: 'Write about an unexpected, lucky encounter that changed the direction of your day.',
        guideline: 'Read it aloud in one breath: connect cause and effect with a smooth transition word.',
        samplePolished: 'A serendipitous detour through the old library led me straight to the exact volume I had spent years searching for.',
      },
    ],
  },
  context: {
    1: [
      {
        type: 'spot-and-fix',
        word: 'profound',
        clunkySentence: 'I had a profound desire to grab some potato chips from the kitchen.',
        options: [
          'I had a profound desire to grab some potato chips from the kitchen.',
          'Her quiet speech had a profound influence on how our team approached the crisis.',
          'The recipe called for a profound amount of black pepper.',
        ],
        correctIndex: 1,
        explanation: '"Profound" naturally attaches to transformative emotions or wisdom, rather than everyday snack cravings.',
      },
      {
        type: 'nuance-duel',
        subType: 'which-word-fits',
        pillar: 'context',
        tier: 1,
        word: 'belligerent',
        synonymWord: 'truculent',
        sentence1: "The ambassador condemned the neighbouring regime's ________ stance toward international peace talks.",
        correctMapping: {
          sentence1: 'belligerent',
        },
        correctWord: 'belligerent',
        hint: 'One implies organized hostility/warfare in conflict; the other implies sullen, defiant bad temper.',
        nuanceExplanation: '"Belligerent" emphasizes open hostility or warlike aggression in formal conflicts. "Truculent" emphasizes a bad-tempered, defiant attitude and readiness to fight.',
        explanation: '"Belligerent" fits best here because it describes overt hostility in diplomatic or warlike conflicts.',
      },
    ],
    2: [
      {
        type: 'tap-to-swap',
        word: 'pragmatic',
        beforeText: 'Faced with tight deadlines, they adopted a pragmatic approach ',
        afterText: ' rushing out an untested prototype.',
        currentWeakToken: 'in spite of',
        swappableTokens: ['instead of', 'in spite of', 'because of'],
        correctToken: 'instead of',
        polishedSentence: 'Faced with tight deadlines, they adopted a pragmatic approach instead of rushing out an untested prototype.',
        explanation: '"Instead of" cleanly contrasts the pragmatic choice against the risky alternative.',
      },
      {
        type: 'nuance-duel',
        subType: 'spot-the-difference',
        pillar: 'context',
        tier: 2,
        word: 'meticulous',
        synonymWord: 'scrupulous',
        sentence1: 'She was ________ about cross-checking every single data point before publishing the findings.',
        sentence2: 'He was ________ about following the ethics rules and declared every possible conflict of interest.',
        correctMapping: {
          sentence1: 'meticulous',
          sentence2: 'scrupulous',
        },
        hint: 'One is about painstaking technical precision; the other is about strict moral and ethical integrity.',
        nuanceExplanation: '"Meticulous" focuses on extreme care with small technical details. "Scrupulous" focuses on strict moral and ethical conscientiousness.',
        explanation: '"Meticulous" governs precise craft or data, while "scrupulous" governs moral and ethical adherence.',
      },
    ],
    3: [
      {
        type: 'vault-rehab',
        word: 'scrutinize',
        challenge: 'I quickly scrutinized the lunch menu in two seconds.',
        hint: '"Scrutinize" means careful, detailed examination. Pair it with something that demands close inspection.',
        samplePolished: 'The auditor scrutinized every line of the financial ledger before signing the approval.',
      },
    ],
    4: [
      {
        type: 'creative-synthesis',
        word: 'meticulous',
        prompt: 'Describe a craftsman, scientist, or artist immersed in their work.',
        guideline: 'Use "meticulous" to highlight close, dedicated attention to small details.',
        samplePolished: 'With meticulous care, the restorer matched the centuries-old pigments stroke by patient stroke.',
      },
    ],
  },
  punctuation: {
    1: [
      {
        type: 'spot-and-fix',
        word: 'inevitable',
        clunkySentence: 'Change was inevitable we embraced it with open arms.',
        options: [
          'Change was inevitable we embraced it with open arms.',
          'Change was inevitable, so we embraced it with open arms.',
          'Change was inevitable, we embraced it with open arms.',
        ],
        correctIndex: 1,
        explanation: 'Two complete thoughts need more than a comma: adding "so" bridges the cause to the effect effortlessly.',
      },
    ],
    2: [
      {
        type: 'tap-to-swap',
        word: 'tentative',
        beforeText: 'They took a ',
        afterText: ' step forward, and the crowd held its breath.',
        currentWeakToken: 'tentative;',
        swappableTokens: ['tentative,', 'tentative', 'tentative —'],
        correctToken: 'tentative',
        polishedSentence: 'They took a tentative step forward, and the crowd held its breath.',
        explanation: 'No pause is needed between the adjective ("tentative") and the noun it describes ("step").',
      },
    ],
    3: [
      {
        type: 'vault-rehab',
        word: 'lucid',
        challenge: 'His thoughts were lucid however he was too tired to explain.',
        hint: 'Use a semicolon or period before "however", followed by a soft comma: "...lucid; however, he was..."',
        samplePolished: 'His thoughts were lucid; however, he was too exhausted to explain them aloud.',
      },
    ],
    4: [
      {
        type: 'creative-synthesis',
        word: 'pivotal',
        prompt: 'Describe a turning point in a journey or career.',
        guideline: 'Use a single well-placed comma to let the turning point land with impact.',
        samplePolished: 'Standing at the quiet crossroads, she made the pivotal decision to begin again.',
      },
    ],
  },
};

/**
 * Validate that an exercise actually matches the requested pillar and tier.
 * Catches LLM drift (e.g., Grammar tense-drift hijacking Punctuation or Context,
 * or an unrelated 3rd distractor option in Spot & Fix).
 */
export function validateExerciseForPillar(ex, pillar, tier) {
  if (!ex || typeof ex !== 'object') return false;
  const p = normalizePillar(pillar) || 'grammar';
  const t = Number(tier) || 1;

  if (ex.type === 'spot-and-fix') {
    const opts = Array.isArray(ex.options) ? ex.options.filter(Boolean) : [];
    if (opts.length !== 3) return false;
    if (new Set(opts.map(o => o.trim().toLowerCase())).size < 3) return false;
    const idx = Number(ex.correctIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx > 2) return false;

    // Ensure all 3 options are variations of the same core sentence (>= 40% shared tokens)
    const toWordSet = (s) => new Set(
      String(s).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(w => w.length > 2)
    );
    const sets = opts.map(toWordSet);
    const overlap = (a, b) => {
      const denom = Math.max(1, Math.min(a.size, b.size));
      let hits = 0;
      a.forEach(w => { if (b.has(w)) hits++; });
      return hits / denom;
    };
    if (overlap(sets[0], sets[1]) < 0.4 || overlap(sets[0], sets[2]) < 0.4 || overlap(sets[1], sets[2]) < 0.4) {
      return false;
    }

    // Punctuation drills MUST vary punctuation or boundary structure across options
    if (p === 'punctuation') {
      const punctSigs = new Set(opts.map(o => o.replace(/[a-zA-Z0-9\s']/g, '')));
      const strippedWords = new Set(opts.map(o => o.toLowerCase().replace(/[^a-z\s]/g, '').replace(/\s+/g, ' ').trim()));
      // If all options have identical punctuation AND only differ in words (tense hijack!), reject
      if (punctSigs.size < 2 && strippedWords.size >= 2) return false;
    }

    // Context & Flow drills must not be pure 1-verb tense swaps (e.g. refuses/refused/refuse)
    if (p === 'context' || p === 'flow') {
      const onlyTenseSwap = (() => {
        const w0 = opts[0].toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/);
        const w1 = opts[1].toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/);
        const w2 = opts[2].toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/);
        if (w0.length !== w1.length || w1.length !== w2.length) return false;
        const diffs = [];
        for (let i = 0; i < w0.length; i++) {
          if (w0[i] !== w1[i] || w1[i] !== w2[i]) diffs.push([w0[i], w1[i], w2[i]]);
        }
        if (diffs.length === 0 || diffs.length > 2) return false;
        // If every differing slot shares a 4-char verb stem (e.g. refuse/refuses/refused, remain/remained/remains)
        return diffs.every(([a, b, c]) => {
          const prefix = Math.min(a.length, b.length, c.length, 4);
          return prefix >= 3 && a.slice(0, prefix) === b.slice(0, prefix) && b.slice(0, prefix) === c.slice(0, prefix);
        });
      })();
      if (onlyTenseSwap) return false;
    }
    return true;
  }

  if (ex.type === 'tap-to-swap') {
    if (typeof ex.beforeText !== 'string' || typeof ex.afterText !== 'string') return false;
    const tokens = Array.isArray(ex.swappableTokens) ? ex.swappableTokens.filter(Boolean) : [];
    if (tokens.length < 2 || !ex.correctToken) return false;
    if (!tokens.some(tok => tok.toLowerCase() === String(ex.correctToken).toLowerCase())) return false;
    // Reject drills where the pre-filled weak token is already identical to the correct token
    if (ex.currentWeakToken && normStr(ex.currentWeakToken) === normStr(ex.correctToken)) return false;
    // Prevent broken word gluing or missing space if before/after lacks boundary whitespace
    const joined = `${ex.beforeText}${ex.correctToken}${ex.afterText}`;
    if (!joined.trim() || (ex.word && !hasExerciseTargetWord(ex.word, joined))) return false;
    return true;
  }

  if (ex.type === 'clause-builder') {
    return Array.isArray(ex.clauses) && ex.clauses.length >= 3 && Boolean(ex.targetSentence || ex.clauses.join(' '));
  }

  if (ex.type === 'tap-to-punctuate') {
    return Array.isArray(ex.segments) && ex.segments.length >= 2 &&
      Array.isArray(ex.correctMarks) && ex.correctMarks.length === ex.segments.length - 1;
  }

  if (ex.type === 'nuance-duel') {
    return Boolean(ex.synonymWord && normStr(ex.synonymWord) !== normStr(ex.word) && ex.sentence1);
  }

  if (t === 3) return ex.type === 'vault-rehab' && Boolean(ex.challenge);
  if (t === 4) return ex.type === 'creative-synthesis' && Boolean(ex.prompt);
  return true;
}

function normStr(s) {
  return String(s || '').toLowerCase().trim();
}

/**
 * Enrich a tap-to-swap exercise with 2 clean clickable decoy spans from beforeText/afterText
 * so the user actively spots which phrase in the sentence is clunky before swapping it.
 */
export function enrichTapToSwap(ex) {
  if (!ex || ex.type !== 'tap-to-swap') return ex;
  if (Array.isArray(ex.distractorSpans) && ex.distractorSpans.length >= 2) return ex;
  const pickSpan = (txt) => {
    const words = String(txt || '').trim().replace(/^[,.;:—-]+|[,.;:—-]+$/g, '').split(/\s+/).filter(Boolean);
    if (words.length < 3) return null;
    const clean = words.find(w => /^[a-zA-Z]{4,}$/.test(w) && w.toLowerCase() !== normStr(ex.word));
    return clean || null;
  };
  const d1 = pickSpan(ex.beforeText);
  const d2 = pickSpan(ex.afterText);
  const distractorSpans = [d1, d2].filter(Boolean);
  return { ...ex, distractorSpans };
}

function extractBestSentence(wordObj) {
  const candidates = [
    wordObj?.example,
    wordObj?.personalSentence,
    wordObj?.factualSentence,
    wordObj?.questionSentence,
  ].filter(s => typeof s === 'string' && s.trim().split(/\s+/).length >= 6);
  const target = normStr(wordObj?.word);
  if (!target) return candidates[0] || '';
  return candidates.find(s => hasExerciseTargetWord(target, s)) || candidates[0] || '';
}

function splitSentenceIntoChunks(sentence) {
  const clean = String(sentence || '').trim();
  if (!clean) return null;
  // Prefer splitting on punctuation + connectors into 3-4 clean chunks
  const raw = clean
    .replace(/([,;—])\s+/g, '$1|')
    .replace(/\s+(because|although|though|while|when|unless|yet|and|but|so|that|which|where|with|during|before|after)\s+/gi, '|$1 ')
    .split('|')
    .map(s => s.trim())
    .filter(Boolean);

  // Merge tiny chunks (< 2 words) into neighbors
  const merged = [];
  for (const chunk of raw) {
    if (merged.length > 0 && chunk.split(/\s+/).length < 2) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${chunk}`.trim();
    } else {
      merged.push(chunk);
    }
  }
  if (merged.length >= 3 && merged.length <= 5) return merged;

  // Fallback: split evenly by word count into 4 chunks
  const words = clean.split(/\s+/);
  if (words.length < 8) return null;
  const size = Math.ceil(words.length / 4);
  const chunks = [];
  for (let i = 0; i < words.length; i += size) {
    chunks.push(words.slice(i, i + size).join(' '));
  }
  return chunks.length >= 3 ? chunks : null;
}

/**
 * Build a 100% pillar-faithful, deck-word-centered drill locally using the word's
 * stored sentence/collocations/metadata (or clean deck-word frames).
 * Used when AI is unavailable, slow, or produces pillar-hijacked content.
 */
export function buildLocalDeckDrill(pillar, tier, wordObj, level = 1) {
  const p = normalizePillar(pillar) || 'grammar';
  const t = Number(tier) || 1;
  const word = (wordObj?.word || 'resilient').trim();
  const baseSentence = extractBestSentence(wordObj);

  // 1. PUNCTUATION (Tier 1 & 2): interactive tap-to-punctuate or genuine punctuation spot-and-fix
  if (p === 'punctuation' && t <= 2) {
    // Try building a real tap-to-punctuate drill directly from the deck word's own sentence!
    if (baseSentence) {
      const m = baseSentence.match(/^(.+?)\s*([,;—])\s+(.+)$/);
      if (m && m[1].split(/\s+/).length >= 3 && m[3].split(/\s+/).length >= 3) {
        const mark = m[2];
        if (t === 2 || Math.random() < 0.65) {
          return {
            type: 'tap-to-punctuate',
            pillar: 'punctuation',
            tier: t,
            level,
            word,
            featureTag: mark === ';' ? 'Semicolon Boundary' : mark === '—' ? 'Em-Dash Aside' : 'Natural Breath Pause',
            instruction: 'Tap the pause slot to place the punctuation mark that lets this sentence breathe.',
            segments: [m[1].trim(), m[3].trim()],
            correctMarks: [mark],
            allowedMarks: ['none', ',', ';', '—'],
            targetSentence: `${m[1].trim()}${mark} ${m[3].trim()}`,
            explanation: `A "${mark}" pause separates the two parts cleanly so the reader knows where the thought pivots.`,
          };
        }
        const noMark = `${m[1].trim()} ${m[3].trim()}`;
        const wrongMark = mark === ',' ? ';' : ',';
        return shuffleSpotAndFix({
          type: 'spot-and-fix',
          pillar: 'punctuation',
          tier: t,
          level,
          word,
          featureTag: 'Clause Punctuation',
          clunkySentence: noMark,
          options: [
            noMark,
            `${m[1].trim()}${mark} ${m[3].trim()}`,
            `${m[1].trim()}${wrongMark} ${m[3].trim()}`,
          ],
          correctIndex: 1,
          explanation: `Placing "${mark}" gives the reader a clear breath mark instead of running the thoughts together.`,
        });
      }
    }

    // Deck-word safe punctuation drills (works for any POS using natural framing)
    if (t === 1) {
      return {
        type: 'tap-to-punctuate',
        pillar: 'punctuation',
        tier: 1,
        level,
        word,
        featureTag: 'Semicolon Pivot',
        instruction: 'Tap each slot to fix the run-on with native punctuation.',
        segments: [`Her grasp of “${word}” was clear`, 'however', 'the rest of the team needed an example.'],
        correctMarks: [';', ','],
        allowedMarks: ['none', ',', ';', '—'],
        targetSentence: `Her grasp of “${word}” was clear; however, the rest of the team needed an example.`,
        explanation: 'Words like "however" joining two complete thoughts take a semicolon before them and a soft comma after.',
      };
    }
    return {
      type: 'tap-to-punctuate',
      pillar: 'punctuation',
      tier: 2,
      level,
      word,
      featureTag: 'Introductory Pause',
      instruction: 'Tap each slot to punctuate the opening phrase cleanly.',
      segments: [`After hearing “${word}” used in context`, 'the whole paragraph clicked into place.'],
      correctMarks: [','],
      allowedMarks: ['none', ',', ';', '—'],
      targetSentence: `After hearing “${word}” used in context, the whole paragraph clicked into place.`,
      explanation: 'An introductory phrase sets the stage—a single comma signals where the main thought begins.',
    };
  }

  // 2. FLOW & SENTENCE FORMATION (Tier 1 & 2): clause-builder or connector polish around deck word
  if (p === 'flow' && t <= 2) {
    const chunks = baseSentence ? splitSentenceIntoChunks(baseSentence) : null;
    if (chunks && (t === 1 || Math.random() < 0.6)) {
      return {
        type: 'clause-builder',
        pillar: 'flow',
        tier: t,
        level,
        word,
        featureTag: 'Native Clause Order',
        instruction: 'Tap the phrases in order to assemble a smooth, natural sentence.',
        clauses: chunks,
        targetSentence: chunks.join(' '),
        explanation: 'Leading with context and landing cleanly on the main action gives English prose natural momentum.',
      };
    }
    if (t === 2) {
      return {
        type: 'tap-to-swap',
        pillar: 'flow',
        tier: 2,
        level,
        word,
        featureTag: 'Contrast Transition',
        beforeText: `The context made “${word}” feel clear, `,
        afterText: ' a simpler synonym would have sounded too casual here.',
        currentWeakToken: 'and so',
        distractorSpans: ['context', 'simpler'],
        swappableTokens: ['and so', 'whereas', 'because'],
        correctToken: 'whereas',
        polishedSentence: `The context made “${word}” feel clear, whereas a simpler synonym would have sounded too casual here.`,
        explanation: '"Whereas" sets up a clean contrast between the two choices without stacking "and so".',
      };
    }
    return {
      type: 'clause-builder',
      pillar: 'flow',
      tier: 1,
      level,
      word,
      featureTag: 'Concessive Fronting',
      instruction: 'Tap the phrases in order to build a balanced sentence.',
      clauses: [`Even though “${word}” felt unfamiliar at first,`, 'seeing it in a vivid scene', 'made its tone click', 'almost immediately.'],
      targetSentence: `Even though “${word}” felt unfamiliar at first, seeing it in a vivid scene made its tone click almost immediately.`,
      explanation: 'Opening with "Even though..." lets the resolution land cleanly at the end in one smooth breath.',
    };
  }

  // 3. CONTEXT & SALIENT FEATURES (Tier 1 & 2): collocations / register / nuance
  if (p === 'context' && t <= 2) {
    if (baseSentence && t === 1) {
      return {
        type: 'clause-builder',
        pillar: 'context',
        tier: 1,
        level,
        word,
        featureTag: 'Word in Natural Habitat',
        instruction: 'Build the sentence so the word lands in its natural context.',
        clauses: splitSentenceIntoChunks(baseSentence) || [
          `In a formal editorial,`,
          `the writer chose “${word}”`,
          `to capture the subtle shift`,
          `without sounding dramatic.`
        ],
        targetSentence: (splitSentenceIntoChunks(baseSentence) || [
          `In a formal editorial,`,
          `the writer chose “${word}”`,
          `to capture the subtle shift`,
          `without sounding dramatic.`
        ]).join(' '),
        explanation: 'Seeing the word sit inside its real register trains your ear for where it naturally belongs.',
      };
    }
  }

  // 4. GRAMMAR (Tier 1 & 2): clause-builder or seed bank adapted cleanly
  if (p === 'grammar' && t === 2 && baseSentence) {
    const chunks = splitSentenceIntoChunks(baseSentence);
    if (chunks) {
      return {
        type: 'clause-builder',
        pillar: 'grammar',
        tier: 2,
        level,
        word,
        featureTag: 'Subject–Verb Harmony',
        instruction: 'Assemble the sentence keeping subject, tense, and modifiers aligned.',
        clauses: chunks,
        targetSentence: chunks.join(' '),
        explanation: 'Keeping modifiers close to the words they describe prevents awkward splits in English.',
      };
    }
  }

  // Fallback to curated SEED_BANK
  const seeds = SEED_BANK[p]?.[t];
  if (seeds && seeds.length > 0) {
    return { ...seeds[Math.floor(Math.random() * seeds.length)], vaultMistakeId: null };
  }
  return null;
}
