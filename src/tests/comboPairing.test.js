import { describe, it, expect } from 'vitest';
import { pickSmartCombo, suggestComboGroups } from '../features/session/comboPairing';
import { matchesTargetWord } from '../features/practice/craft';

describe('smart combo pairing and multi-word Latin phrases', () => {
  it('pairs compatible domain words instead of blindly taking the oldest unrelated ones', () => {
    const queue = [
      { word: 'sine die', partOfSpeech: 'Latin phrase', definition: 'Without setting a date for a future meeting or hearing.', origin: 'Latin legal term', createdAt: 1000 },
      { word: 'fudge', partOfSpeech: 'noun', definition: 'A soft sweet candy made of sugar, butter, and cream.', createdAt: 2000 },
      { word: 'subpoena', partOfSpeech: 'noun', definition: 'A legal writ ordering a person to attend a court hearing.', createdAt: 3000 },
    ];
    const picked = pickSmartCombo(queue, 3);
    expect(picked.map((w) => w.word)).toEqual(['sine die', 'subpoena']);
  });

  it('adds a 3rd word when all 3 genuinely share context', () => {
    const queue = [
      { word: 'candid', partOfSpeech: 'adjective', definition: 'Honest and direct in speech.', createdAt: 1000 },
      { word: 'terse', partOfSpeech: 'adjective', definition: 'Using very few words; brief and direct.', createdAt: 2000 },
      { word: 'cogent', partOfSpeech: 'adjective', definition: 'Clear, logical, and persuasive argument.', createdAt: 3000 },
      { word: 'glacier', partOfSpeech: 'noun', definition: 'A slowly moving mass of ice.', createdAt: 4000 },
    ];
    const picked = pickSmartCombo(queue, 3);
    expect(picked.map((w) => w.word)).toEqual(['candid', 'terse', 'cogent']);
  });

  it('avoids forcing two unrelated multi-word phrases together', () => {
    const queue = [
      { word: 'faux pas', partOfSpeech: 'phrase', definition: 'An embarrassing social blunder in etiquette.', createdAt: 1000 },
      { word: 'sine die', partOfSpeech: 'Latin phrase', definition: 'Postponing a court hearing without a future date.', createdAt: 2000 },
      { word: 'poised', partOfSpeech: 'adjective', definition: 'Calm, confident, and graceful in social manners.', createdAt: 3000 },
    ];
    const picked = pickSmartCombo(queue, 3);
    expect(picked.map((w) => w.word)).toEqual(['faux pas', 'poised']);
  });

  it('suggestComboGroups produces distinct non-overlapping groups', () => {
    const queue = [
      { word: 'sine die', partOfSpeech: 'Latin phrase', definition: 'Adjourned court session indefinitely.', createdAt: 1000 },
      { word: 'verdict', partOfSpeech: 'noun', definition: 'A legal decision in a court trial.', createdAt: 2000 },
      { word: 'candid', partOfSpeech: 'adjective', definition: 'Honest and direct speech.', createdAt: 3000 },
      { word: 'terse', partOfSpeech: 'adjective', definition: 'Brief and clear remark.', createdAt: 4000 },
    ];
    const groups = suggestComboGroups(queue, 3);
    expect(groups.length).toBe(2);
    const flat = groups.flatMap((g) => g.words.map((w) => w.word));
    expect(new Set(flat).size).toBe(4);
  });

  it('pairs sine die with subpoena as legal_civic even when astute and fudge mention meetings/business boilerplate', () => {
    const queue = [
      { word: 'astute', partOfSpeech: 'adjective', definition: 'Having or showing an ability to accurately assess situations.', contextMeaning: 'Common in business meetings and strategy.', createdAt: 1000 },
      { word: 'fudge', partOfSpeech: 'verb', definition: 'To present or deal with something in a vague, makeshift, or dishonest way.', contextMeaning: 'Often heard in team meetings about a deal or project.', createdAt: 2000 },
      { word: 'sine die', partOfSpeech: 'Latin phrase', definition: 'Without assigning a day for a further meeting or hearing; indefinitely.', origin: 'From Latin, literally meaning without a day.', createdAt: 3000 },
      { word: 'subpoena', partOfSpeech: 'noun', definition: 'A writ ordering a person to attend a court hearing.', contextMeaning: 'Formal legal command issued during a trial.', createdAt: 4000 },
    ];
    const groups = suggestComboGroups(queue, 3);
    expect(groups[0].words.map((w) => w.word)).toEqual(['sine die', 'subpoena']);
    expect(groups[0].sharedDomain).toBe('legal_civic');
  });

  it('matchesTargetWord supports multi-word Latin phrases and diacritics', () => {
    expect(matchesTargetWord('sine die', 'The committee adjourned sine die.')).toBe(true);
    expect(matchesTargetWord('sine die', 'The committee adjourned sine-die.')).toBe(true);
    expect(matchesTargetWord('sine die', 'The committee adjourned indefinitely.')).toBe(false);
    expect(matchesTargetWord('vis-à-vis', 'His role vis-a-vis the board changed.')).toBe(true);
    expect(matchesTargetWord('quid pro quo', 'They offered a quid pro quo deal.')).toBe(true);
  });
});
