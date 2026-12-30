import { doc, setDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { stripDerivedWordFields } from '../../services/db';

const DAY_MS = 24 * 60 * 60 * 1000;
export const ARCHIVE_DAYS = 14;
export const ARCHIVE_MS = ARCHIVE_DAYS * DAY_MS;

// Mirrors the SRS ladder in db.updateWordSRS.
// Mastered strictly means interval >= 21, matching DataProvider.masteredWords.
export const STRENGTH_LABELS = ['Not practiced yet', 'Weak', 'Getting there', 'Strong', 'Mastered'];

export function getWordStrength(word) {
  if (!word || word.status === 'pending') return 0;
  const interval = typeof word.interval === 'number' ? word.interval : 0;
  if (interval >= 21) return 4;
  if (interval >= 14) return 3;
  if (interval >= 3) return 2;
  return 1;
}

export function isWordDue(word, now = Date.now()) {
  return typeof word?.nextReviewDate === 'number' && word.nextReviewDate > 0 && word.nextReviewDate <= now;
}

// Same wording rules as WordDetailPage's nextReviewLabel.
export function nextReviewLabel(nextReviewDate, now = Date.now()) {
  if (typeof nextReviewDate !== 'number' || nextReviewDate <= 0) return 'Not scheduled';
  const msLeft = nextReviewDate - now;
  if (msLeft <= 0) return 'Due now';
  const hoursLeft = Math.ceil(msLeft / 3600000);
  if (hoursLeft < 24) return `Due in ${hoursLeft}h`;
  const days = Math.round(msLeft / DAY_MS);
  if (days === 1) return 'Due tomorrow';
  return `Due in ${days}d`;
}

// Saved (pending) words softly archive after 14 days untouched (never auto-deleted).
export function savedLabel(word, now = Date.now()) {
  const queueStart = Math.max(word?.restoredAt || 0, word?.createdAt || 0) || now;
  const ageMs = Math.max(0, now - queueStart);
  if (ageMs >= ARCHIVE_MS) return 'Archived';
  const daysLeft = Math.ceil((ARCHIVE_MS - ageMs) / DAY_MS);
  if (daysLeft <= 2) return `Archives in ${daysLeft}d`;
  const ageDays = Math.floor(ageMs / DAY_MS);
  if (ageDays <= 0) return 'Saved today';
  if (ageDays === 1) return 'Saved yesterday';
  return `Saved ${ageDays}d ago`;
}

// Derive sentence completion strictly from actual non-empty sentence fields.
export function deriveSentenceProgress(word) {
  const hasFactual = Boolean(typeof word?.factualSentence === 'string' && word.factualSentence.trim());
  const hasPersonal = Boolean(typeof word?.personalSentence === 'string' && word.personalSentence.trim());
  const hasQuestion = Boolean(typeof word?.questionSentence === 'string' && word.questionSentence.trim());
  const count = (hasFactual ? 1 : 0) + (hasPersonal ? 1 : 0) + (hasQuestion ? 1 : 0);
  const nextMissingSlot = !hasPersonal ? 'personalSentence' : !hasQuestion ? 'questionSentence' : !hasFactual ? 'factualSentence' : null;
  return { count, hasFactual, hasPersonal, hasQuestion, nextMissingSlot };
}

// Optional spaced-production follow-up eligible after a correct review.
export function getDueAddonForReview(word) {
  if (!word || word.status === 'pending') return null;
  const { hasPersonal, hasQuestion } = deriveSentenceProgress(word);
  const interval = typeof word.interval === 'number' ? word.interval : 1;
  if (!hasPersonal && interval >= 3) return 'personalSentence';
  if (!hasQuestion && interval >= 7) return 'questionSentence';
  return null;
}

// Undo for a removed learned word: writes the doc back exactly as it was,
// keeping interval / nextReviewDate / sentences intact.
export async function restoreLearnedWord(userId, word) {
  const data = stripDerivedWordFields(word);
  const docId = word?.id || String(data.word || '').toLowerCase().trim();
  const ref = doc(db, 'users', userId, 'vocabulary', docId);
  await setDoc(ref, data);
}
