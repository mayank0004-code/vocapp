import { describe, it, expect } from 'vitest';
import { findExactWord, findRelatedWord, baseCandidates } from '../features/words/wordFamily';

const word = (w) => ({ id: w, word: w });

describe('Word-family duplicate detection', () => {
  describe('Should match morphologically', () => {
    it.each([
      ['prudence', 'prudent'],
      ['prudently', 'prudent'],
      ['prudent', 'prudence'],
      ['abundance', 'abundant'],
      ['reluctance', 'reluctant'],
      ['resilience', 'resilient'],
      ['silence', 'silent'],
      ['urgency', 'urgent'],
      ['happiness', 'happy'],
      ['happily', 'happy'],
      ['creation', 'create'],
      ['deciding', 'decide'],
    ])('matches "%s" when "%s" is already in words', (input, existing) => {
      const res = findRelatedWord(input, [word(existing)]);
      expect(res).not.toBeNull();
      expect(res.match.word).toBe(existing);
      expect(res.reason).toBe('stem');
    });
  });

  describe('Should match via aiWordFamily', () => {
    it('matches irregular derivational pairs when aiWordFamily includes the saved word', () => {
      const res1 = findRelatedWord('decision', [word('decide')], ['decide', 'decisive']);
      expect(res1).toEqual({ match: word('decide'), reason: 'family' });

      const res2 = findRelatedWord('persuasion', [word('persuade')], ['persuade', 'persuasive']);
      expect(res2).toEqual({ match: word('persuade'), reason: 'family' });
    });
  });

  describe('Must NOT match false positives or antonyms', () => {
    it.each([
      ['party', 'part'],
      ['station', 'state'],
      ['nation', 'nate'],
      ['family', 'famy'],
      ['number', 'numb'],
      ['class', 'clas'],
      ['imprudent', 'prudent'],
    ])('does not match "%s" with "%s"', (input, existing) => {
      expect(findRelatedWord(input, [word(existing)])).toBeNull();
    });

    it('filters negated forms even when returned in aiWordFamily', () => {
      expect(
        findRelatedWord('prudent', [word('imprudent')], ['prudence', 'imprudent'])
      ).toBeNull();
    });
  });

  describe('Precedence, safety, and typo path', () => {
    it('gives exact match precedence over related match', () => {
      const pool = [word('prudent'), word('prudence')];
      expect(findExactWord('  PRUDENCE ', pool)).toEqual(word('prudence'));
      expect(findRelatedWord('prudence', pool)).toBeNull();
    });

    it('handles missing or non-array aiWordFamily safely', () => {
      expect(findRelatedWord('decision', [word('decide')], null)).toBeNull();
      expect(findRelatedWord('decision', [word('decide')], 'decide')).toBeNull();
      expect(findRelatedWord('decision', [word('decide')], undefined)).toBeNull();
    });

    it('matches typo-corrected word via suffix rules even with empty aiWordFamily', () => {
      const res = findRelatedWord('prudence', [word('prudent')], []);
      expect(res).toEqual({ match: word('prudent'), reason: 'stem' });
    });

    it('produces expected baseCandidates for edge cases', () => {
      expect(baseCandidates('class').has('clas')).toBe(false);
      expect(baseCandidates('party').has('part')).toBe(false);
    });
  });
});
