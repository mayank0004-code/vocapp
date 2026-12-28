// Ported 1:1 from the classic Review page (src/pages/Review.jsx) so both UIs
// build identical flashcards and mask the answer the same way.

export function shuffleArray(arr = []) {
  return [...arr].sort(() => 0.5 - Math.random());
}

function getWordHash(str = '') {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

export function buildLocalQuestion(wordObj, forcedDirection = null) {
  if (!wordObj || !wordObj.word) return null;

  const sentences = [
    wordObj.example,
    wordObj.personalSentence,
    wordObj.factualSentence,
    wordObj.questionSentence
  ].filter(s => typeof s === 'string' && s.trim().length > 10);

  const cleanWord = wordObj.word.toLowerCase().trim();
  const hash = getWordHash(cleanWord);
  const hasPolysemy = !!(wordObj.contextMeaning && wordObj.contextMeaning.toLowerCase() !== (wordObj.definition || '').toLowerCase());
  const isSecondary = hasPolysemy && (hash % 2 === 0);
  const direction = forcedDirection || (Math.random() < 0.5 ? 'reverse' : 'standard');

  return {
    type: 'flashcard',
    direction,
    domain: 'local',
    domainName: direction === 'reverse' ? 'Word to Meaning' : 'Active Recall',
    word: wordObj.word,
    definition: (isSecondary ? wordObj.contextMeaning : wordObj.definition) || wordObj.definition || 'Review definition in dictionary.',
    relatesTo: wordObj.vibeCheck || (sentences[0] ? `Real-world context: "${sentences[0]}"` : `Common in everyday speech and thoughtful writing.`),
    memoryTrigger: (wordObj.collocations?.length > 0)
      ? `Common pairings: ${wordObj.collocations.slice(0, 3).join(', ')}`
      : `Anchor: Connect this concept to its real-world effect.`,
    example: sentences[0] || wordObj.example || '',
    hasSecondaryMeaning: hasPolysemy,
    secondaryMeaning: hasPolysemy ? (isSecondary ? wordObj.definition : wordObj.contextMeaning) : '',
    activeMeaning: isSecondary ? 'secondary' : 'primary',
    meaningLabel: isSecondary ? 'Secondary Meaning' : 'Core Meaning',
    question: (isSecondary ? wordObj.contextMeaning : wordObj.definition) || wordObj.definition || '',
    correctAnswer: wordObj.word,
    options: [],
    explanation: `"${wordObj.word}" means: ${wordObj.definition || 'the target word'}.`
  };
}

// Ensures the target word, its inflections, or word-family forms never leak on the card front.
// Avoids slicing short words (which caused "bare" to mask "barrier" or "care" to mask "career").
export function maskTargetWord(text, word, fallback = '', wordFamily = []) {
  if (!text) return fallback;
  if (!word) return text;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const terms = new Set([word.toLowerCase().trim()]);
  if (Array.isArray(wordFamily)) {
    for (const f of wordFamily) {
      if (typeof f === 'string' && f.trim().length >= 2) {
        terms.add(f.toLowerCase().trim());
      }
    }
  }
  const patterns = [];
  for (const term of terms) {
    if (!term) continue;
    // Exact word + common inflectional endings only (no aggressive stem slicing on short words)
    patterns.push(`\\b${esc(term)}(?:s|es|ed|ing|er|ers|est|ly|ness|ment|ion|ions)?\\b`);
    if (term.length > 5 && term.endsWith('e')) {
      patterns.push(`\\b${esc(term.slice(0, -1))}(?:ing|ed|es|er|ers|ion|ions)\\b`);
    }
    if (term.length > 3 && /[^aeiou]y$/i.test(term)) {
      patterns.push(`\\b${esc(term.slice(0, -1))}(?:ies|ied|ying|ier|iest|ily|iness)\\b`);
    }
  }
  if (patterns.length === 0) return text;
  return text.replace(new RegExp(patterns.join('|'), 'gi'), '[the word]');
}

// Same countdown wording as the classic "All Caught Up" screen.
export function nextReviewLabel(allWords = []) {
  const now = Date.now();
  let soonest = null;
  for (const w of allWords) {
    if (w.nextReviewDate && w.nextReviewDate > now) {
      if (!soonest || w.nextReviewDate < soonest) soonest = w.nextReviewDate;
    }
  }
  if (!soonest) return '';
  const msLeft = soonest - now;
  const hoursLeft = Math.ceil(msLeft / 3600000);
  if (hoursLeft < 1) return 'Next review in < 1h';
  if (hoursLeft < 24) return `Next review in ~${hoursLeft}h`;
  const days = Math.round(msLeft / 86400000);
  return `Next review in ~${days} day${days !== 1 ? 's' : ''}`;
}
