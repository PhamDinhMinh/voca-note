import { lemmaCandidates, tokenCandidates } from '../../src/domain/vocabulary/lemma';

const lemmas = (word: string) => lemmaCandidates(word).map(c => c.lemma);
const formsOf = (word: string, lemma: string) =>
  lemmaCandidates(word)
    .filter(c => c.lemma === lemma)
    .map(c => c.form);

describe('lemmaCandidates', () => {
  it.each([
    ['dishes', 'dish', 'plural_or_third_person'],
    ['shelves', 'shelf', 'plural'],
    ['looking at', 'look at', 'present_participle'],
    ['looked at', 'look at', 'past_or_past_participle'],
    ['shaking hands', 'shake hands', 'present_participle'],
    ['cutting', 'cut', 'present_participle'],
    ['repairing', 'repair', 'present_participle'],
    ['holding', 'hold', 'present_participle'],
    ['held', 'hold', 'past_or_past_participle'],
    ['arranging', 'arrange', 'present_participle'],
    ['arranged', 'arrange', 'past_or_past_participle'],
    ['sitting', 'sit', 'present_participle'],
    ['planned', 'plan', 'past_or_past_participle'],
    ['qualified', 'qualify', 'past_or_past_participle'],
    ['studies', 'study', 'plural_or_third_person'],
    ['knives', 'knife', 'plural'],
    ['children', 'child', 'plural'],
    ['better', 'good', 'comparative'],
    ['best', 'good', 'superlative'],
    ['bigger', 'big', 'comparative'],
    ['happiest', 'happy', 'superlative'],
    ['driven', 'drive', 'past_participle'],
    ['business cards', 'business card', 'plural'],
  ])('%s -> %s (%s)', (word, lemma, form) => {
    expect(formsOf(word, lemma)).toContain(form);
  });

  it('conjugates only the verb of a phrase and never drops the particle', () => {
    expect(lemmas('looking at')).toContain('look at');
    expect(lemmas('looking at')).not.toContain('look');
    expect(lemmas('shaking hands')).toContain('shake hands');
    expect(lemmas('shaking hands')).not.toContain('shake');
  });

  it('treats a phrase with an object as its own phrase', () => {
    expect(lemmas('holding a pen')).toEqual(expect.arrayContaining(['hold a pen']));
    expect(lemmas('holding a pen')).not.toContain('hold');
  });

  it.each(['ceiling', 'railing', 'news', 'process', 'business', 'meeting', 'success'])(
    'leaves %s alone (it only looks inflected)',
    word => {
      expect(lemmaCandidates(word)).toEqual([]);
    },
  );

  it('does not read -eed as a past tense', () => {
    expect(lemmas('succeed')).not.toContain('succe');
    expect(lemmas('succeed')).not.toContain('succee');
  });

  it('does not strip -s from words ending in ss, us or is', () => {
    expect(lemmas('glass')).toEqual([]);
    expect(lemmas('status')).toEqual([]);
    expect(lemmas('analysis')).toEqual([]);
  });

  it('keeps "watering can" and "filing cabinet" as compounds', () => {
    expect(lemmas('watering can')).toEqual([]);
    expect(lemmas('filing cabinet')).toEqual([]);
  });

  it('is case- and space-insensitive', () => {
    expect(lemmas('  Looking   AT ')).toContain('look at');
  });

  it('never returns the word itself', () => {
    for (const word of ['cut', 'put', 'read', 'dish', 'look at']) {
      expect(lemmas(word)).not.toContain(word);
    }
  });

  it('marks irregular forms as such', () => {
    expect(tokenCandidates('held')[0]).toEqual({ lemma: 'hold', form: 'past_or_past_participle', source: 'irregular' });
  });
});
