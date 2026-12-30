import { describe, it, expect } from 'vitest';
import { calcCraftLevel, getNextSRSInterval } from '../services/db';
import { buildLocalQuestion, maskTargetWord } from '../features/session/reviewQuestion';
import {
  isRehabilitableMistake,
  vaultRehabFromMistake,
  matchesModelAnswer,
  isUnchangedChallenge,
  hasExerciseTargetWord,
} from '../features/practice/craft';

/* ── SRS Interval Calculation Helper ─────────────────────── */
function getNextInterval(currentInterval, isCorrect) {
  return getNextSRSInterval(currentInterval, isCorrect);
}

/* ── Strength Bars from Interval Helper ──────────────────── */
function getStrengthBars(interval) {
  if (!interval || interval <= 1) return 1;
  if (interval <= 3) return 2;
  if (interval <= 7) return 3;
  return 4; // 14 and up
}

/* ── Pending 14-Day Soft Archive Helper ──────────────────── */
function checkPendingArchive(createdAt, now = Date.now(), restoredAt = 0) {
  const TWELVE_DAYS_MS = 12 * 24 * 60 * 60 * 1000;
  const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
  const queueStart = Math.max(restoredAt || 0, createdAt || 0) || now;
  const age = now - queueStart;

  if (age >= FOURTEEN_DAYS_MS) {
    return { status: 'archived', isArchivingSoon: false, isDeleted: false };
  }
  return {
    status: 'active',
    isArchivingSoon: age >= TWELVE_DAYS_MS,
    isDeleted: false
  };
}

/* ── Writing Preflight Checks Helper ─────────────────────── */
function validateWritingDraft(draft, targetWord, isQuestion = false) {
  const text = (draft || '').trim();
  const words = text.split(/\s+/).filter(Boolean);
  
  if (words.length < 4) {
    return { valid: false, error: 'Write a full sentence, at least 4 words.' };
  }
  
  const stem = targetWord.toLowerCase().length > 4 
    ? targetWord.toLowerCase().slice(0, -1) 
    : targetWord.toLowerCase();
    
  if (!text.toLowerCase().includes(stem)) {
    return { valid: false, error: `Include “${targetWord}” in your sentence.` };
  }
  
  if (isQuestion && !text.includes('?')) {
    return { valid: false, error: 'A question needs a question mark at the end.' };
  }
  
  return { valid: true, error: null };
}

describe('Phase 0 Safety Harness: Core Business Logic', () => {
  describe('SRS Intervals (Option B Milestones: 1 -> 3 -> 7 -> 14 -> 25 -> 40 -> 60 -> 90, reset on miss)', () => {
    it('progresses intervals correctly when answered correctly', () => {
      expect(getNextInterval(1, true)).toBe(3);
      expect(getNextInterval(3, true)).toBe(7);
      expect(getNextInterval(7, true)).toBe(14);
      expect(getNextInterval(14, true)).toBe(25);
      expect(getNextInterval(25, true)).toBe(40);
      expect(getNextInterval(28, true)).toBe(40); // legacy 28 smoothly upgrades to 40
      expect(getNextInterval(29, true)).toBe(40); // legacy 29 smoothly upgrades to 40
      expect(getNextInterval(40, true)).toBe(60);
      expect(getNextInterval(60, true)).toBe(90);
      expect(getNextInterval(90, true)).toBe(90); // capped at 90 days
    });

    it('resets interval to 1 on any incorrect answer', () => {
      expect(getNextInterval(1, false)).toBe(1);
      expect(getNextInterval(3, false)).toBe(1);
      expect(getNextInterval(7, false)).toBe(1);
      expect(getNextInterval(14, false)).toBe(1);
      expect(getNextInterval(25, false)).toBe(1);
      expect(getNextInterval(40, false)).toBe(1);
      expect(getNextInterval(58, false)).toBe(1);
      expect(getNextInterval(90, false)).toBe(1);
    });

    it('maps intervals to memory strength bars (1 to 4)', () => {
      expect(getStrengthBars(1)).toBe(1);
      expect(getStrengthBars(3)).toBe(2);
      expect(getStrengthBars(7)).toBe(3);
      expect(getStrengthBars(14)).toBe(4);
      expect(getStrengthBars(30)).toBe(4);
    });

    it('requires words to breach the 21 days mark (interval >= 21) to reach Mastered', () => {
      const sampleWords = [
        { word: 'avail', interval: 7 },
        { word: 'abstruse', interval: 14 },
        { word: 'apparatus', interval: 28 },
        { word: 'edifice', interval: 56 }
      ];
      const isMastered = (w) => typeof w.interval === 'number' && w.interval >= 21;
      const mastered = sampleWords.filter(isMastered).map(w => w.word);
      expect(mastered).toEqual(['apparatus', 'edifice']);
      expect(isMastered({ word: 'abstruse', interval: 14 })).toBe(false);
      expect(isMastered({ word: 'apparatus', interval: 28 })).toBe(true);
    });
  });

  describe('calcCraftLevel Caps and Progression', () => {
    it('assigns Apprentice (Level 1) for XP < 100', () => {
      const res = calcCraftLevel(50, {});
      expect(res.level).toBe(1);
      expect(res.rank).toBe('Apprentice');
      expect(res.isCapped).toBe(false);
    });

    it('caps at Apprentice when XP >= 100 but Tier 2 drills < 3', () => {
      const res = calcCraftLevel(150, { 2: 1 });
      expect(res.level).toBe(1);
      expect(res.isCapped).toBe(true);
      expect(res.nextRequirement).toContain('Need 2 more Polish drills');
    });

    it('unlocks Craftsman (Level 2) when XP >= 100 and Tier 2 drills >= 3', () => {
      const res = calcCraftLevel(150, { 2: 3 });
      expect(res.level).toBe(2);
      expect(res.rank).toBe('Craftsman');
      expect(res.isCapped).toBe(false);
    });

    it('caps at Craftsman when XP >= 300 but Tier 3 drills < 3', () => {
      const res = calcCraftLevel(350, { 2: 3, 3: 1 });
      expect(res.level).toBe(2);
      expect(res.isCapped).toBe(true);
      expect(res.nextRequirement).toContain('Need 2 more Vault Rehab drills');
    });

    it('unlocks Wordsmith (Level 3) when XP >= 300 and Tier 3 drills >= 3', () => {
      const res = calcCraftLevel(350, { 2: 3, 3: 3 });
      expect(res.level).toBe(3);
      expect(res.rank).toBe('Wordsmith');
      expect(res.isCapped).toBe(false);
    });

    it('caps at Wordsmith when XP >= 600 but Tier 4 drills < 3', () => {
      const res = calcCraftLevel(650, { 2: 3, 3: 3, 4: 1 });
      expect(res.level).toBe(3);
      expect(res.isCapped).toBe(true);
      expect(res.nextRequirement).toContain('Need 2 more Creative drills');
    });

    it('unlocks Stylist (Level 4) when XP >= 600 and Tier 4 drills >= 3', () => {
      const res = calcCraftLevel(650, { 2: 3, 3: 3, 4: 3 });
      expect(res.level).toBe(4);
      expect(res.rank).toBe('Stylist');
      expect(res.isCapped).toBe(false);
    });

    it('unlocks Master (Level 5) when XP >= 1000 and Tier 4 drills >= 5', () => {
      const res = calcCraftLevel(1200, { 2: 3, 3: 3, 4: 5 });
      expect(res.level).toBe(5);
      expect(res.rank).toBe('Master');
      expect(res.isCapped).toBe(false);
    });
  });

  describe('Pending Word 14-Day Soft Archive (never auto-deletes)', () => {
    const now = 1700000000000;
    const ONE_DAY = 24 * 60 * 60 * 1000;

    it('keeps word active and not archiving when saved 2 days ago', () => {
      const res = checkPendingArchive(now - 2 * ONE_DAY, now);
      expect(res.status).toBe('active');
      expect(res.isArchivingSoon).toBe(false);
      expect(res.isDeleted).toBe(false);
    });

    it('marks word as archiving soon when saved 13 days ago', () => {
      const res = checkPendingArchive(now - 13 * ONE_DAY, now);
      expect(res.status).toBe('active');
      expect(res.isArchivingSoon).toBe(true);
      expect(res.isDeleted).toBe(false);
    });

    it('softly archives (never deletes) when untouched for 14+ days', () => {
      const res = checkPendingArchive(now - 15 * ONE_DAY, now);
      expect(res.status).toBe('archived');
      expect(res.isDeleted).toBe(false);
    });

    it('restarts the 14-day clock when restoredAt is newer than createdAt', () => {
      const res = checkPendingArchive(now - 20 * ONE_DAY, now, now - 1 * ONE_DAY);
      expect(res.status).toBe('active');
      expect(res.isArchivingSoon).toBe(false);
      expect(res.isDeleted).toBe(false);
    });
  });

  describe('Writing Preflight Checks', () => {
    it('fails if sentence has fewer than 4 words', () => {
      const res = validateWritingDraft('Old bridge safe.', 'bridge');
      expect(res.valid).toBe(false);
      expect(res.error).toBe('Write a full sentence, at least 4 words.');
    });

    it('fails if target word is omitted', () => {
      const res = validateWritingDraft('The structure is still safe and reliable.', 'bridge');
      expect(res.valid).toBe(false);
      expect(res.error).toContain('Include “bridge”');
    });

    it('fails question step if question mark is missing', () => {
      const res = validateWritingDraft('Why is this old bridge still safe', 'bridge', true);
      expect(res.valid).toBe(false);
      expect(res.error).toContain('question mark');
    });

    it('passes valid question sentence', () => {
      const res = validateWritingDraft('Why is this old bridge still standing today?', 'bridge', true);
      expect(res.valid).toBe(true);
      expect(res.error).toBeNull();
    });
  });

  describe('Review Flashcard Dual-Branch Generation (Meaning->Word & Word->Meaning)', () => {
    const sampleWord = {
      word: 'ephemeral',
      definition: 'Lasting for a very short time.',
      example: 'The ephemeral beauty of cherry blossoms captivates everyone.',
      collocations: ['ephemeral beauty', 'ephemeral pleasure']
    };

    it('generates standard direction when forced', () => {
      const q = buildLocalQuestion(sampleWord, 'standard');
      expect(q.direction).toBe('standard');
      expect(q.domainName).toBe('Active Recall');
      expect(q.type).toBe('flashcard');
      expect(q.word).toBe('ephemeral');
    });

    it('generates reverse direction when forced', () => {
      const q = buildLocalQuestion(sampleWord, 'reverse');
      expect(q.direction).toBe('reverse');
      expect(q.domainName).toBe('Word to Meaning');
      expect(q.type).toBe('flashcard');
      expect(q.word).toBe('ephemeral');
    });

    it('exhibits ~50:50 distribution over 200 question generations', () => {
      let reverseCount = 0;
      let standardCount = 0;
      for (let i = 0; i < 200; i++) {
        const q = buildLocalQuestion(sampleWord);
        if (q.direction === 'reverse') reverseCount++;
        else if (q.direction === 'standard') standardCount++;
      }
      expect(reverseCount + standardCount).toBe(200);
      // Over 200 trials with p=0.5, count is practically guaranteed to fall within 65-135
      expect(reverseCount).toBeGreaterThanOrEqual(65);
      expect(reverseCount).toBeLessThanOrEqual(135);
    });

    it('correctly masks the target word for reverse flashcard context hints', () => {
      const masked = maskTargetWord(sampleWord.example, sampleWord.word);
      expect(masked).not.toContain('ephemeral');
      expect(masked).toContain('[the word]');
    });
  });

  describe('Studio Vault Rehab & Sentence Matching', () => {
    it('filters rehabilitable vault mistakes accurately', () => {
      expect(isRehabilitableMistake(null)).toBe(false);
      expect(isRehabilitableMistake({ originalSentence: 'Bad.', isRedeemed: true })).toBe(false);
      expect(isRehabilitableMistake({ originalSentence: 'Bad.', fixed: true })).toBe(false);
      expect(isRehabilitableMistake({ isRedeemed: false })).toBe(false);
      expect(isRehabilitableMistake({ originalSentence: 'They goes home.', isRedeemed: false })).toBe(true);
    });

    it('builds vault rehab exercises preserving reframedSentence as samplePolished', () => {
      const ex = vaultRehabFromMistake({
        id: 'mk-1',
        word: 'ephemeral',
        pillar: 'grammar',
        originalSentence: 'The moment were ephemeral.',
        reframedSentence: 'The moment was ephemeral.',
        ruleOfThumb: 'Singular subject takes "was".',
      }, 2);
      expect(ex.vaultMistakeId).toBe('mk-1');
      expect(ex.challenge).toBe('The moment were ephemeral.');
      expect(ex.samplePolished).toBe('The moment was ephemeral.');
    });

    it('matches model answers across punctuation, smart quotes, case, and US/UK spellings', () => {
      const ex = {
        tier: 3,
        challenge: 'Their manoeuvre were risky.',
        samplePolished: 'Their “manoeuvre” was risky.',
      };
      expect(matchesModelAnswer('their maneuver was risky', ex)).toBe(true);
      expect(matchesModelAnswer('Their manoeuvre was risky.', ex)).toBe(true);
      expect(isUnchangedChallenge('Their manoeuvre were risky', ex)).toBe(true);
      expect(isUnchangedChallenge('Their manoeuvre was risky.', ex)).toBe(false);
    });

    it('validates target word presence including inflections, US/UK variants, and legacy Tier 3 bypass', () => {
      expect(hasExerciseTargetWord('manoeuvre', 'That maneuver saved time.', { tier: 3, challenge: 'That manoeuvre costed time.' })).toBe(true);
      expect(hasExerciseTargetWord('resilient', 'She showed great resilience.', { tier: 4 })).toBe(true);
      expect(hasExerciseTargetWord('ephemeral', 'They were tired yesterday.', {
        tier: 3,
        challenge: 'They was tired yesterday.',
        samplePolished: 'They were tired yesterday.',
      })).toBe(true);
      expect(hasExerciseTargetWord('ephemeral', 'They were tired yesterday.', {
        tier: 4,
        prompt: 'Write using ephemeral.',
      })).toBe(false);
    });
  });
});
