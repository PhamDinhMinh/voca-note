import { normalizeWord } from './validation';

/**
 * Grammatical forms a saved entry can be of another entry. Misspellings,
 * duplicates and other hidden copies are not forms; see groupingSuggestions.
 */
export const FORM_TYPES = [
  'plural',
  'third_person',
  'present_participle',
  'past',
  'past_participle',
  'comparative',
  'superlative',
] as const;

export type FormType = (typeof FORM_TYPES)[number];

/**
 * What the spelling alone can tell. "-s" may be a plural or a verb's third
 * person and "-ed" a past tense or a past participle; the base entry's word
 * class and the meaning decide later.
 */
export type FormGuess = FormType | 'plural_or_third_person' | 'past_or_past_participle';

export interface LemmaCandidate {
  /** Possible base form, normalized like Vocabulary.normalizedWord. */
  lemma: string;
  form: FormGuess;
  source: 'irregular' | 'rule';
}

type Irregular = ReadonlyArray<readonly [lemma: string, form: FormGuess]>;

/** Irregular forms common in TOEIC material. Keys and lemmas are lower case. */
const IRREGULAR: Readonly<Record<string, Irregular>> = {
  // Verbs: [past, past participle] where they differ.
  became: [['become', 'past']],
  began: [['begin', 'past']],
  begun: [['begin', 'past_participle']],
  bought: [['buy', 'past_or_past_participle']],
  broke: [['break', 'past']],
  broken: [['break', 'past_participle']],
  brought: [['bring', 'past_or_past_participle']],
  built: [['build', 'past_or_past_participle']],
  caught: [['catch', 'past_or_past_participle']],
  chose: [['choose', 'past']],
  chosen: [['choose', 'past_participle']],
  came: [['come', 'past']],
  done: [['do', 'past_participle']],
  did: [['do', 'past']],
  does: [['do', 'third_person']],
  drew: [['draw', 'past']],
  drawn: [['draw', 'past_participle']],
  drove: [['drive', 'past']],
  driven: [['drive', 'past_participle']],
  ate: [['eat', 'past']],
  eaten: [['eat', 'past_participle']],
  fell: [['fall', 'past']],
  fallen: [['fall', 'past_participle']],
  felt: [['feel', 'past_or_past_participle']],
  found: [['find', 'past_or_past_participle']],
  flew: [['fly', 'past']],
  flown: [['fly', 'past_participle']],
  forgot: [['forget', 'past']],
  forgotten: [['forget', 'past_participle']],
  gave: [['give', 'past']],
  given: [['give', 'past_participle']],
  goes: [['go', 'third_person']],
  went: [['go', 'past']],
  gone: [['go', 'past_participle']],
  got: [['get', 'past_or_past_participle']],
  gotten: [['get', 'past_participle']],
  grew: [['grow', 'past']],
  grown: [['grow', 'past_participle']],
  had: [['have', 'past_or_past_participle']],
  has: [['have', 'third_person']],
  heard: [['hear', 'past_or_past_participle']],
  held: [['hold', 'past_or_past_participle']],
  hid: [['hide', 'past']],
  hidden: [['hide', 'past_participle']],
  hung: [['hang', 'past_or_past_participle']],
  kept: [['keep', 'past_or_past_participle']],
  knew: [['know', 'past']],
  known: [['know', 'past_participle']],
  laid: [['lay', 'past_or_past_participle']],
  led: [['lead', 'past_or_past_participle']],
  left: [['leave', 'past_or_past_participle']],
  lent: [['lend', 'past_or_past_participle']],
  lost: [['lose', 'past_or_past_participle']],
  made: [['make', 'past_or_past_participle']],
  met: [['meet', 'past_or_past_participle']],
  paid: [['pay', 'past_or_past_participle']],
  ran: [['run', 'past']],
  rode: [['ride', 'past']],
  ridden: [['ride', 'past_participle']],
  rose: [['rise', 'past']],
  risen: [['rise', 'past_participle']],
  said: [['say', 'past_or_past_participle']],
  sat: [['sit', 'past_or_past_participle']],
  saw: [['see', 'past']],
  seen: [['see', 'past_participle']],
  sent: [['send', 'past_or_past_participle']],
  shook: [['shake', 'past']],
  shaken: [['shake', 'past_participle']],
  sold: [['sell', 'past_or_past_participle']],
  spent: [['spend', 'past_or_past_participle']],
  spoke: [['speak', 'past']],
  spoken: [['speak', 'past_participle']],
  stood: [['stand', 'past_or_past_participle']],
  taught: [['teach', 'past_or_past_participle']],
  thought: [['think', 'past_or_past_participle']],
  threw: [['throw', 'past']],
  thrown: [['throw', 'past_participle']],
  told: [['tell', 'past_or_past_participle']],
  took: [['take', 'past']],
  taken: [['take', 'past_participle']],
  understood: [['understand', 'past_or_past_participle']],
  wore: [['wear', 'past']],
  worn: [['wear', 'past_participle']],
  wrote: [['write', 'past']],
  written: [['write', 'past_participle']],
  // Nouns.
  children: [['child', 'plural']],
  feet: [['foot', 'plural']],
  geese: [['goose', 'plural']],
  men: [['man', 'plural']],
  mice: [['mouse', 'plural']],
  people: [['person', 'plural']],
  teeth: [['tooth', 'plural']],
  women: [['woman', 'plural']],
  // Adjectives and adverbs.
  better: [
    ['good', 'comparative'],
    ['well', 'comparative'],
  ],
  best: [
    ['good', 'superlative'],
    ['well', 'superlative'],
  ],
  worse: [['bad', 'comparative']],
  worst: [['bad', 'superlative']],
  farther: [['far', 'comparative']],
  further: [['far', 'comparative']],
  farthest: [['far', 'superlative']],
  furthest: [['far', 'superlative']],
  less: [['little', 'comparative']],
  least: [['little', 'superlative']],
};

/**
 * Words that only look inflected. They are entries of their own even when the
 * "base" is saved too (ceiling is not a form of ceil, news not of new).
 */
const LEXICALIZED = new Set([
  'building',
  'ceiling',
  'clothing',
  'evening',
  'filing',
  'meeting',
  'morning',
  'railing',
  'watering',
  'news',
  'series',
  'species',
  'business',
  'process',
  'success',
  'always',
  'perhaps',
]);

/** Plural "-s" never ends these words. */
const NO_PLURAL_ENDINGS = ['ss', 'us', 'is', 'ous'];

const VOWELS = 'aeiou';

function undoubled(stem: string): string | null {
  const n = stem.length;
  return n >= 3 && stem[n - 1] === stem[n - 2] && !VOWELS.includes(stem[n - 1]) ? stem.slice(0, -1) : null;
}

function add(out: LemmaCandidate[], lemma: string | null, form: FormGuess, source: LemmaCandidate['source']) {
  if (lemma && lemma.length >= 2 && !out.some(c => c.lemma === lemma && c.form === form)) {
    out.push({ lemma, form, source });
  }
}

/** Base forms one token may be an inflection of, most likely first. */
export function tokenCandidates(token: string): LemmaCandidate[] {
  const t = token.toLowerCase();
  const out: LemmaCandidate[] = [];
  if (LEXICALIZED.has(t)) {
    return out;
  }
  for (const [lemma, form] of IRREGULAR[t] ?? []) {
    add(out, lemma, form, 'irregular');
  }
  // Nouns: -ies, -ves, -es, -s.
  if (t.endsWith('ies') && t.length > 4) {
    add(out, `${t.slice(0, -3)}y`, 'plural_or_third_person', 'rule');
  } else if (t.endsWith('ves') && t.length > 4) {
    add(out, `${t.slice(0, -3)}f`, 'plural', 'rule');
    add(out, `${t.slice(0, -3)}fe`, 'plural', 'rule');
  }
  if (/(s|x|z|ch|sh|o)es$/.test(t)) {
    add(out, t.slice(0, -2), 'plural_or_third_person', 'rule');
  }
  if (t.endsWith('s') && t.length > 3 && !NO_PLURAL_ENDINGS.some(e => t.endsWith(e))) {
    add(out, t.slice(0, -1), 'plural_or_third_person', 'rule');
  }
  // Verbs: -ing.
  if (t.endsWith('ing') && t.length > 4) {
    const stem = t.slice(0, -3);
    if (stem.endsWith('y') && t.endsWith('ying') && stem.length <= 2) {
      add(out, `${stem.slice(0, -1)}ie`, 'present_participle', 'rule'); // lying -> lie
    }
    add(out, undoubled(stem), 'present_participle', 'rule'); // sitting -> sit
    add(out, stem, 'present_participle', 'rule'); // looking -> look
    add(out, `${stem}e`, 'present_participle', 'rule'); // arranging -> arrange
  }
  // Verbs: -ed (not -eed: need, succeed, proceed).
  if (t.endsWith('ied') && t.length > 4) {
    add(out, `${t.slice(0, -3)}y`, 'past_or_past_participle', 'rule'); // qualified -> qualify
  } else if (t.endsWith('ed') && !t.endsWith('eed') && t.length > 3) {
    const stem = t.slice(0, -2);
    add(out, undoubled(stem), 'past_or_past_participle', 'rule'); // planned -> plan
    add(out, stem, 'past_or_past_participle', 'rule'); // planted -> plant
    add(out, t.slice(0, -1), 'past_or_past_participle', 'rule'); // arranged -> arrange
  }
  // Adjectives: -ier/-iest, -er/-est.
  if (t.endsWith('iest') && t.length > 5) {
    add(out, `${t.slice(0, -4)}y`, 'superlative', 'rule');
  } else if (t.endsWith('est') && t.length > 5) {
    const stem = t.slice(0, -3);
    add(out, undoubled(stem), 'superlative', 'rule');
    add(out, stem, 'superlative', 'rule');
    add(out, `${stem}e`, 'superlative', 'rule');
  }
  if (t.endsWith('ier') && t.length > 4) {
    add(out, `${t.slice(0, -3)}y`, 'comparative', 'rule');
  } else if (t.endsWith('er') && t.length > 4) {
    const stem = t.slice(0, -2);
    add(out, undoubled(stem), 'comparative', 'rule');
    add(out, stem, 'comparative', 'rule');
    add(out, `${stem}e`, 'comparative', 'rule');
  }
  return out.filter(c => c.lemma !== t);
}

/**
 * Base forms a word or phrase may be an inflection of. In a phrase only the
 * first word is conjugated (looking at -> look at, shaking hands -> shake
 * hands) and only the last word is pluralised (business cards -> business
 * card). A phrase never collapses to its verb: "look at" is not "look".
 */
export function lemmaCandidates(word: string): LemmaCandidate[] {
  const tokens = normalizeWord(word).split(' ');
  const out: LemmaCandidate[] = [];
  const replace = (index: number, value: string) =>
    tokens.map((t, i) => (i === index ? value : t)).join(' ');
  for (const c of tokenCandidates(tokens[0])) {
    add(out, replace(0, c.lemma), c.form, c.source);
  }
  if (tokens.length > 1) {
    for (const c of tokenCandidates(tokens[tokens.length - 1])) {
      if (c.form === 'plural' || c.form === 'plural_or_third_person') {
        add(out, replace(tokens.length - 1, c.lemma), 'plural', c.source);
      }
    }
  }
  return out;
}
