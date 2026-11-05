import type { PartOfSpeech } from './partOfSpeech';
import type { Vocabulary } from './types';
import { FormGuess, FormType, lemmaCandidates } from './lemma';
import { normalizeMeaning, normalizeWord } from './validation';

/**
 * Suggests which saved entries belong under another entry. Suggestions only:
 * nothing here changes, links or deletes an entry, and no suggestion is ever
 * applied without the user's say.
 *
 * - variant: a grammatical form of the head (dishes of dish, looking at of
 *   look at). It keeps its own meaning and stays a quiz item.
 * - duplicate: an older or less complete copy of the same entry, to be hidden.
 * - misspelling: a misspelt or ungrammatical copy (dealine, equipments), to be
 *   hidden. Never treated as a grammatical form.
 *
 * Comparing meanings without "đang", "được", "các" only ever produces a
 * suggestion; it is evidence, never a reason to delete.
 */

export type LinkType = 'variant' | 'duplicate' | 'misspelling';

/** safe: preselected for one confirmation. review: needs a look at each one. */
export type Confidence = 'safe' | 'review';

export type ReasonCode =
  | 'form_marker' // the meaning says which form it is (các, đang, được, dạng V3, hơn, nhất)
  | 'no_form_marker'
  | 'meaning_equal'
  | 'meaning_contained' // every part of the member's meaning is one of the head's
  | 'meaning_overlaps' // only partly the same wording
  | 'irregular_form'
  | 'form_ambiguous' // -s / -ed that the word class does not settle
  | 'word_class_differs' // e.g. a V3 saved as an adjective under a verb
  | 'member_unclassified'
  | 'head_unclassified'
  | 'several_heads'
  | 'unclassified_copy' // an unclassified copy of a classified entry of the same word
  | 'phrase_vs_noun'
  | 'same_entry'
  | 'one_letter_apart'
  | 'plural_of_uncountable';

export interface GroupingSuggestion {
  memberId: string;
  headId: string;
  linkType: LinkType;
  /** Only for variants. */
  formType: FormType | null;
  confidence: Confidence;
  reasons: ReasonCode[];
}

export type NoteReason =
  /** Same spelling as a form of a saved word, but the meaning or word class differs (clear / clearing). */
  | 'lookalike'
  /** One word with several meanings or word classes: one list entry, not variants. */
  | 'senses_of_one_word'
  /** Forms of a word that is not saved itself (hung on / hanging on, no "hang on"). */
  | 'same_lemma_no_base'
  /** Same word, both unclassified, different meanings. */
  | 'unclassified_senses';

export interface GroupingNote {
  reason: NoteReason;
  ids: string[];
  /** The base word for same_lemma_no_base and lookalike. */
  lemma?: string;
}

export interface GroupingReport {
  suggestions: GroupingSuggestion[];
  notes: GroupingNote[];
}

export type GroupingEntry = Pick<Vocabulary, 'id' | 'word' | 'normalizedWord' | 'meaning' | 'partOfSpeech'>;

// ---------------------------------------------------------------------------
// Meanings
// ---------------------------------------------------------------------------

const key = (s: string) => normalizeMeaning(s);

const MARKERS = {
  plural: ['các', 'những'].map(key),
  progressive: ['đang'].map(key),
  participle: ['đã được', 'được', 'bị'].map(key),
  past: ['đã'].map(key),
  comparative: ['hơn'].map(key),
  superlative: ['nhất'].map(key),
};
const V3_NOTE = key('dạng v3');
const UNCOUNTABLE_NOTE = key('không đếm được');
const UNCOUNTABLE = new Set(['equipment', 'furniture', 'information', 'luggage', 'baggage', 'advice', 'news', 'silverware', 'merchandise']);

interface Meaning {
  /** Parts split at ";" and ",", without notes in parentheses or form markers. */
  parts: string[];
  markers: Set<keyof typeof MARKERS | 'v3'>;
  uncountable: boolean;
}

function readMeaning(meaning: string, strip: ReadonlyArray<keyof typeof MARKERS>): Meaning {
  const markers = new Set<keyof typeof MARKERS | 'v3'>();
  let text = key(meaning);
  const uncountable = text.includes(UNCOUNTABLE_NOTE);
  if (text.includes(V3_NOTE)) {
    markers.add('v3');
  }
  text = text.replace(/\([^)]*\)/g, ' ');
  const parts = text
    .split(/\s*[;,/]\s*/)
    .map(part => {
      let p = part.replace(/\s+/g, ' ').trim();
      for (const kind of strip) {
        for (const m of MARKERS[kind]) {
          const isSuffix = kind === 'comparative' || kind === 'superlative';
          if (!isSuffix && (p === m || p.startsWith(`${m} `))) {
            p = p.slice(m.length).trim();
            markers.add(kind);
          } else if (isSuffix && p.endsWith(` ${m}`)) {
            p = p.slice(0, -m.length).trim();
            markers.add(kind);
          }
        }
      }
      return p;
    })
    .filter(Boolean);
  return { parts: [...new Set(parts)], markers, uncountable };
}

type Relation = 'equal' | 'contained' | 'overlap' | 'none';

const syllables = (part: string) => part.split(' ').filter(Boolean);

/**
 * strict: the shorter part's syllables all appear in the other, or (for parts
 * of 3+ syllables) at least two thirds do, which tolerates a typo ("sựu hợp
 * tác"). loose: half is enough; only used when the English spelling already
 * shows the entries are forms of one word ("tựa vào" / "dựa vào").
 */
type Strictness = 'strict' | 'loose';

function partsOverlap(a: string, b: string, mode: Strictness): boolean {
  const sa = [...new Set(syllables(a))];
  const sb = new Set(syllables(b));
  const shared = sa.filter(s => sb.has(s)).length;
  const shorter = Math.min(sa.length, sb.size);
  if (shared === 0) {
    return false;
  }
  if (shared === shorter) {
    return true;
  }
  return mode === 'loose' ? shared / shorter >= 0.5 : shorter >= 3 && shared / shorter >= 2 / 3;
}

/** How the member's meaning relates to the head's. */
function relate(member: string[], head: string[], mode: Strictness = 'strict'): Relation {
  if (!member.length || !head.length) {
    return 'none';
  }
  const h = new Set(head);
  if (member.length === head.length && member.every(p => h.has(p))) {
    return 'equal';
  }
  if (member.every(p => h.has(p))) {
    return 'contained';
  }
  return member.some(m => head.some(x => partsOverlap(m, x, mode))) ? 'overlap' : 'none';
}

// ---------------------------------------------------------------------------
// Variants
// ---------------------------------------------------------------------------

const VERBAL: ReadonlyArray<PartOfSpeech | null> = ['verb', 'phrase', null];
const NOMINAL: ReadonlyArray<PartOfSpeech | null> = ['noun', 'phrase', null];
const GRADABLE: ReadonlyArray<PartOfSpeech | null> = ['adjective', 'adverb', null];

function resolveForm(guess: FormGuess, member: GroupingEntry, head: GroupingEntry, meaning: Meaning): FormType | null {
  if (guess === 'plural_or_third_person') {
    const cls = head.partOfSpeech ?? member.partOfSpeech;
    if (cls === 'noun') {
      return 'plural';
    }
    if (cls === 'verb') {
      return 'third_person';
    }
    return meaning.markers.has('plural') ? 'plural' : null;
  }
  if (guess === 'past_or_past_participle') {
    if (meaning.markers.has('participle') || meaning.markers.has('v3') || member.partOfSpeech === 'adjective') {
      return 'past_participle';
    }
    return meaning.markers.has('past') ? 'past' : null;
  }
  return guess;
}

const stripFor: Record<FormType, ReadonlyArray<keyof typeof MARKERS>> = {
  plural: ['plural'],
  third_person: [],
  present_participle: ['progressive'],
  past: ['past'],
  past_participle: ['participle'],
  comparative: ['comparative'],
  superlative: ['superlative'],
};

function hasMarker(form: FormType, m: Meaning): boolean {
  switch (form) {
    case 'plural':
      return m.markers.has('plural');
    case 'present_participle':
      return m.markers.has('progressive');
    case 'past':
      return m.markers.has('past');
    case 'past_participle':
      return m.markers.has('participle') || m.markers.has('v3');
    case 'comparative':
      return m.markers.has('comparative');
    case 'superlative':
      return m.markers.has('superlative');
    default:
      return false; // English third person has no Vietnamese marker
  }
}

function headClasses(form: FormType): ReadonlyArray<PartOfSpeech | null> {
  if (form === 'plural') {
    return NOMINAL;
  }
  return form === 'comparative' || form === 'superlative' ? GRADABLE : VERBAL;
}

interface Verdict {
  suggestion: GroupingSuggestion | null;
  /** The candidate head exists but is a different word (clear / clearing). */
  lookalike: boolean;
}

function judgeVariant(member: GroupingEntry, head: GroupingEntry, guess: FormGuess, irregular: boolean): Verdict {
  const no = { suggestion: null, lookalike: true };
  const allStrips = Object.keys(MARKERS) as Array<keyof typeof MARKERS>;
  const probe = readMeaning(member.meaning, allStrips);
  const form = resolveForm(guess, member, head, probe);
  const formForChecks: FormType =
    form ?? (guess === 'plural_or_third_person' ? 'plural' : guess === 'past_or_past_participle' ? 'past_participle' : guess);
  if (!headClasses(formForChecks).includes(head.partOfSpeech)) {
    return no;
  }
  const memberMeaning = readMeaning(member.meaning, stripFor[formForChecks]);
  const headMeaning = readMeaning(head.meaning, []);
  const relation = relate(memberMeaning.parts, headMeaning.parts, 'loose');
  if (relation === 'none') {
    return no;
  }

  const reasons: ReasonCode[] = [];
  if (irregular) {
    reasons.push('irregular_form');
  }
  reasons.push(
    relation === 'equal' ? 'meaning_equal' : relation === 'contained' ? 'meaning_contained' : 'meaning_overlaps',
  );
  const marker = hasMarker(formForChecks, memberMeaning);
  reasons.push(marker ? 'form_marker' : 'no_form_marker');
  if (!form) {
    reasons.push('form_ambiguous');
  }
  const memberClass = member.partOfSpeech;
  const classOk = memberClass === null || memberClass === head.partOfSpeech;
  if (!classOk) {
    reasons.push('word_class_differs');
  }
  if (memberClass === null) {
    reasons.push('member_unclassified');
  }
  if (head.partOfSpeech === null) {
    reasons.push('head_unclassified');
  }

  // An ungrammatical plural of an uncountable noun is a misspelling, not a form.
  if (formForChecks === 'plural' && (headMeaning.uncountable || UNCOUNTABLE.has(head.normalizedWord))) {
    return {
      lookalike: false,
      suggestion: {
        memberId: member.id,
        headId: head.id,
        linkType: 'misspelling',
        formType: null,
        confidence: 'review',
        reasons: ['plural_of_uncountable', ...reasons.filter(r => r.startsWith('meaning_'))],
      },
    };
  }

  const safe =
    form !== null &&
    marker &&
    (relation === 'equal' || relation === 'contained') &&
    classOk &&
    head.partOfSpeech !== null;
  return {
    lookalike: false,
    suggestion: {
      memberId: member.id,
      headId: head.id,
      linkType: 'variant',
      formType: formForChecks,
      confidence: safe ? 'safe' : 'review',
      reasons,
    },
  };
}

// ---------------------------------------------------------------------------
// Misspellings
// ---------------------------------------------------------------------------

/** Damerau–Levenshtein distance, capped: true when at most one edit apart. */
function oneEditApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) {
    return false;
  }
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) {
    i++;
  }
  const restA = a.slice(i);
  const restB = b.slice(i);
  return (
    restA.slice(1) === restB.slice(1) || // substitution
    restA.slice(1) === restB || // deletion from a
    restA === restB.slice(1) || // insertion into a
    (restA.length >= 2 && restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2)) // swap
  );
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

function pickHead(a: GroupingEntry, b: GroupingEntry, aQuality: number, bQuality: number): GroupingEntry {
  return aQuality === bQuality ? (a.id < b.id ? a : b) : aQuality > bQuality ? a : b;
}

const rank: Record<Confidence, number> = { safe: 2, review: 1 };

export function suggestGroups(entries: ReadonlyArray<GroupingEntry>): GroupingReport {
  const byWord = new Map<string, GroupingEntry[]>();
  for (const e of entries) {
    const w = normalizeWord(e.normalizedWord || e.word);
    byWord.set(w, [...(byWord.get(w) ?? []), e]);
  }
  const suggestions = new Map<string, GroupingSuggestion>();
  const notes: GroupingNote[] = [];
  const offer = (s: GroupingSuggestion) => {
    const current = suggestions.get(s.memberId);
    if (!current || rank[s.confidence] > rank[current.confidence]) {
      suggestions.set(s.memberId, s);
    }
  };

  // 1. Copies of the same word (duplicates) and its several senses.
  for (const rows of byWord.values()) {
    if (rows.length < 2) {
      continue;
    }
    const classified = rows.filter(r => r.partOfSpeech !== null);
    const handled = new Set<string>();
    for (const r of rows.filter(x => x.partOfSpeech === null)) {
      const meaning = readMeaning(r.meaning, []);
      let best: { head: GroupingEntry; relation: Relation } | null = null;
      for (const s of classified) {
        const relation = relate(meaning.parts, readMeaning(s.meaning, []).parts);
        const order: Relation[] = ['equal', 'contained', 'overlap'];
        const better =
          !best ||
          order.indexOf(relation) < order.indexOf(best.relation) ||
          (relation === best.relation && s.id < best.head.id);
        if (relation !== 'none' && better) {
          best = { head: s, relation };
        }
      }
      if (best) {
        handled.add(r.id);
        offer({
          memberId: r.id,
          headId: best.head.id,
          linkType: 'duplicate',
          formType: null,
          confidence: 'review',
          reasons: [
            'unclassified_copy',
            best.relation === 'equal' ? 'meaning_equal' : best.relation === 'contained' ? 'meaning_contained' : 'meaning_overlaps',
          ],
        });
      }
    }
    // Classified copies: a noun and a phrase entry for the same compound, or two equal entries.
    for (let i = 0; i < classified.length; i++) {
      for (let j = i + 1; j < classified.length; j++) {
        const a = classified[i];
        const b = classified[j];
        const relation = relate(readMeaning(a.meaning, []).parts, readMeaning(b.meaning, []).parts);
        const nounPhrase =
          a.normalizedWord.includes(' ') &&
          new Set([a.partOfSpeech, b.partOfSpeech]).has('noun') &&
          new Set([a.partOfSpeech, b.partOfSpeech]).has('phrase');
        if ((nounPhrase && relation !== 'none') || (a.partOfSpeech === b.partOfSpeech && relation === 'equal')) {
          const head = pickHead(a, b, a.partOfSpeech === 'noun' ? 1 : 0, b.partOfSpeech === 'noun' ? 1 : 0);
          const member = head === a ? b : a;
          handled.add(member.id);
          offer({
            memberId: member.id,
            headId: head.id,
            linkType: 'duplicate',
            formType: null,
            confidence: 'review',
            reasons: [nounPhrase ? 'phrase_vs_noun' : 'same_entry', relation === 'equal' ? 'meaning_equal' : 'meaning_overlaps'],
          });
        }
      }
    }
    const rest = rows.filter(r => !handled.has(r.id));
    if (rest.filter(r => r.partOfSpeech !== null).length > 1) {
      notes.push({ reason: 'senses_of_one_word', ids: rest.filter(r => r.partOfSpeech !== null).map(r => r.id) });
    }
    if (rest.filter(r => r.partOfSpeech === null).length > 1) {
      notes.push({ reason: 'unclassified_senses', ids: rest.filter(r => r.partOfSpeech === null).map(r => r.id) });
    }
  }

  // 2. Grammatical forms of another saved word, and misspelt plurals.
  const noBase = new Map<string, Set<string>>();
  for (const member of entries) {
    if (suggestions.has(member.id)) {
      continue;
    }
    let sawHead = false;
    let lookalike: GroupingNote | null = null;
    const found: GroupingSuggestion[] = [];
    for (const c of lemmaCandidates(member.normalizedWord)) {
      const heads = (byWord.get(c.lemma) ?? []).filter(h => h.id !== member.id);
      if (!heads.length) {
        if (c.source === 'irregular' || c.form === 'present_participle' || c.form === 'past_or_past_participle') {
          noBase.set(c.lemma, new Set([...(noBase.get(c.lemma) ?? []), member.id]));
        }
        continue;
      }
      sawHead = true;
      for (const head of heads) {
        const verdict = judgeVariant(member, head, c.form, c.source === 'irregular');
        if (verdict.suggestion) {
          found.push(verdict.suggestion);
        } else if (verdict.lookalike && !lookalike) {
          lookalike = { reason: 'lookalike', ids: [member.id, head.id], lemma: c.lemma };
        }
      }
    }
    if (found.length) {
      const best = found.sort((a, b) => rank[b.confidence] - rank[a.confidence])[0];
      const rivals = found.filter(f => f.headId !== best.headId && f.confidence === best.confidence);
      offer(rivals.length ? { ...best, confidence: 'review', reasons: [...best.reasons, 'several_heads'] } : best);
    } else if (sawHead && lookalike) {
      notes.push(lookalike);
    }
  }
  for (const [lemma, ids] of noBase) {
    const left = [...ids].filter(id => !suggestions.has(id));
    if (left.length > 1) {
      notes.push({ reason: 'same_lemma_no_base', ids: left, lemma });
    }
  }

  // 3. Misspellings: one letter apart with the same meaning.
  const words = [...byWord.keys()].filter(w => w.length >= 5);
  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j < words.length; j++) {
      if (!oneEditApart(words[i], words[j])) {
        continue;
      }
      for (const a of byWord.get(words[i])!) {
        for (const b of byWord.get(words[j])!) {
          const pa = readMeaning(a.meaning, []).parts;
          const pb = readMeaning(b.meaning, []).parts;
          const strong = (r: Relation) => r === 'equal' || r === 'contained';
          const ab = relate(pa, pb);
          if (!strong(ab) && !strong(relate(pb, pa))) {
            continue;
          }
          const relation: Relation = ab === 'equal' ? 'equal' : 'contained';
          const head = pickHead(a, b, a.partOfSpeech ? 1 : 0, b.partOfSpeech ? 1 : 0);
          const member = head === a ? b : a;
          if (suggestions.has(member.id) || head.partOfSpeech === null) {
            continue;
          }
          offer({
            memberId: member.id,
            headId: head.id,
            linkType: 'misspelling',
            formType: null,
            confidence: 'review',
            reasons: ['one_letter_apart', relation === 'equal' ? 'meaning_equal' : 'meaning_contained'],
          });
        }
      }
    }
  }

  // 4. One level only: a head that is itself a member hands its members to its own head.
  const result = [...suggestions.values()];
  const memberOf = new Map(result.map(s => [s.memberId, s]));
  for (const s of result) {
    const seen = new Set<string>([s.memberId]);
    let head = s.headId;
    while (memberOf.has(head) && !seen.has(head)) {
      seen.add(head);
      head = memberOf.get(head)!.headId;
    }
    s.headId = head;
  }
  // Stable output whatever the order of the input. A lookalike note keeps
  // [member, base]; other notes list their entries by id.
  const sortedNotes = notes
    .map(n => (n.reason === 'lookalike' ? n : { ...n, ids: [...n.ids].sort() }))
    .sort((a, b) => a.reason.localeCompare(b.reason) || a.ids[0].localeCompare(b.ids[0]));
  return {
    suggestions: result.filter(s => s.headId !== s.memberId).sort((a, b) => a.memberId.localeCompare(b.memberId)),
    notes: sortedNotes,
  };
}
