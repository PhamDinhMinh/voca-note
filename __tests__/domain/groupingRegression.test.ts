import { suggestGroups } from '../../src/domain/vocabulary/groupingSuggestions';
import type { GroupingEntry } from '../../src/domain/vocabulary/groupingSuggestions';

/**
 * Regression on the real notebook (iPhone12prm, 304 entries, 2026-11-05).
 * Suggestions are data for the user to review; this pins what the engine
 * proposes so a later change cannot silently link something new.
 */
const fixture: { entries: Array<GroupingEntry & { quizAnswers: number }> } = require('../fixtures/notebook_2026_11_05.json');
const entries = fixture.entries;

/** Full id from the 8-character prefix used in reports. */
function id(prefix: string): string {
  const found = entries.filter(e => e.id.startsWith(prefix));
  expect(found).toHaveLength(1);
  return found[0].id;
}

/** Entries on the main list: one per word, hidden members left out. */
function listEntries(hidden: ReadonlySet<string>): Set<string> {
  return new Set(entries.filter(e => !hidden.has(e.id)).map(e => e.normalizedWord));
}

const report = suggestGroups(entries);
const byMember = new Map(report.suggestions.map(s => [s.memberId, s]));

const SAFE: Array<[member: string, head: string, form: string]> = [
  ['f779c086', 'eb01de1d', 'plural'], // dishes -> dish
  ['0bf657f4', '0ee21b9c', 'plural'], // shelves -> shelf
  ['26190834', '41e064a8', 'present_participle'], // looking at -> look at
  ['15701e51', '8ce9682b', 'present_participle'], // shaking hands -> shake hands
  ['48ceb35a', 'a5755a87', 'present_participle'], // cutting -> cut
  ['2823ca2d', '6d77ae66', 'present_participle'], // repairing -> repair
  ['f110612b', '0e2536be', 'present_participle'], // sitting "đang ngồi" -> sit
];

/** The 16 reviewed proposals of the design, with their link type. */
const REVIEW: Array<[member: string, head: string, linkType: string]> = [
  ['23558ee9', '41e064a8', 'duplicate'], // looking at "nhìn" -> look at
  ['4ed4364a', '8ce9682b', 'duplicate'], // shaking hands "bắt tay" -> shake hands
  ['c83f2c94', 'ab99c205', 'variant'], // leaning on -> lean on
  ['3ef0edea', '2140339c', 'variant'], // pointing at -> point at
  ['7d530e52', 'edbc1604', 'variant'], // planted -> plant
  ['d4eb8468', '53a85325', 'variant'], // improved -> improve
  ['4e0e331f', '828d95d0', 'duplicate'], // achievement
  ['3c651b04', 'c7dec780', 'duplicate'], // application
  ['aff7abc9', '61ea6ed5', 'duplicate'], // approval
  ['fb8f0db4', '8a3b1233', 'duplicate'], // communication
  ['fd2af6a4', '65e2cc14', 'duplicate'], // confidence
  ['f2fb9f04', '81e4fd97', 'duplicate'], // cooperation ("sựu hợp tác")
  ['5758edaf', 'de76d488', 'misspelling'], // dealine -> deadline
  ['fe410528', 'd5c11b1f', 'misspelling'], // equipments -> equipment
  ['48424765', '36229dbe', 'duplicate'], // filing cabinet (phrase) -> (noun)
  ['d0d770f4', '94c660a4', 'duplicate'], // rack (unclassified) -> (noun)
];

/** Found by the engine beyond the design's 16; both recommended to stay separate. */
const EXTRA_REVIEW: Array<[member: string, head: string]> = [
  ['28ab1a4d', '0e2536be'], // sitting "ngồi xuống": the user chose to keep it separate
  ['a5d618e3', '37518df7'], // qualified "đủ trình độ": an adjective with a meaning of its own
];

describe('grouping suggestions on the 2026-11-05 notebook', () => {
  it('reads all 304 entries', () => {
    expect(entries).toHaveLength(304);
    expect(new Set(entries.map(e => e.id)).size).toBe(304);
  });

  it('proposes exactly the 7 safe variants', () => {
    const safe = report.suggestions.filter(s => s.confidence === 'safe');
    expect(safe.map(s => [s.memberId, s.headId, s.formType]).sort()).toEqual(
      SAFE.map(([m, h, f]) => [id(m), id(h), f]).sort(),
    );
    expect(safe.every(s => s.linkType === 'variant')).toBe(true);
  });

  it('proposes the 16 reviewed links, plus 2 it is told to leave', () => {
    const review = report.suggestions.filter(s => s.confidence === 'review');
    expect(review).toHaveLength(REVIEW.length + EXTRA_REVIEW.length);
    for (const [m, h, linkType] of REVIEW) {
      expect(byMember.get(id(m))).toMatchObject({ headId: id(h), linkType, confidence: 'review' });
    }
    for (const [m, h] of EXTRA_REVIEW) {
      expect(byMember.get(id(m))).toMatchObject({ headId: id(h), confidence: 'review' });
    }
  });

  it('never calls a misspelling a grammatical form', () => {
    for (const s of report.suggestions) {
      expect(s.formType === null).toBe(s.linkType !== 'variant');
    }
  });

  it('keeps every link one level deep, inside the notebook, without loops', () => {
    const ids = new Set(entries.map(e => e.id));
    const members = new Set(report.suggestions.map(s => s.memberId));
    for (const s of report.suggestions) {
      expect(ids.has(s.memberId) && ids.has(s.headId)).toBe(true);
      expect(s.headId).not.toBe(s.memberId);
      expect(members.has(s.headId)).toBe(false);
    }
    expect(members.size).toBe(report.suggestions.length);
  });

  it('keeps the lookalikes and several-class words apart', () => {
    const reasons = (prefix: string) => report.notes.filter(n => n.ids.includes(id(prefix))).map(n => n.reason);
    expect(reasons('b00eb19a')).toContain('lookalike'); // clearing vs clear
    expect(byMember.has(id('b00eb19a'))).toBe(false);
    for (const prefix of ['546b6e1a', '2e04c174', 'c40f8b6e', 'cfe2ec08']) {
      expect(byMember.has(id(prefix))).toBe(false); // effect noun/verb, produce noun/verb
    }
  });

  it('counts the main list 304 -> 282 -> 278 -> 270', () => {
    // 304 rows today, one per meaning.
    expect(entries).toHaveLength(304);
    // One entry per word: 22 words have a second row.
    expect(listEntries(new Set()).size).toBe(282);
    // Hiding the 7 safe variants removes dishes, shelves, cutting, repairing;
    // looking at, shaking hands and sitting still have another visible row.
    const safe = new Set(SAFE.map(([m]) => id(m)));
    expect(listEntries(safe).size).toBe(278);
    // Hiding the 16 reviewed too removes looking at, shaking hands, leaning on,
    // pointing at, planted, improved, dealine and equipments; the other 8 are
    // copies of a word that stays.
    const all = new Set([...safe, ...REVIEW.map(([m]) => id(m))]);
    expect(listEntries(all).size).toBe(270);
  });

  it('keeps quiz history on every suggested member (nothing is deleted)', () => {
    const answers = (prefixes: string[]) => prefixes.reduce((sum, p) => sum + entries.find(e => e.id === id(p))!.quizAnswers, 0);
    expect(answers(SAFE.map(([m]) => m))).toBe(10);
    expect(answers(REVIEW.map(([m]) => m))).toBe(18);
  });
});
