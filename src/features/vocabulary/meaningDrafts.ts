import type { DictionaryLookupResult, DictionaryMeaning } from '../../data/dictionary/types';
import type { MeaningCheck } from '../../data/repositories/VocabularyRepository';
import { clashWithSenses } from '../../domain/vocabulary/duplicates';
import {
  fromDictionaryPartOfSpeech,
  partOfSpeechLabel,
} from '../../domain/vocabulary/partOfSpeech';
import type {
  NewMeaning,
  PartOfSpeech,
  VerificationStatus,
  Vocabulary,
} from '../../domain/vocabulary/types';
import { normalizeMeaning, normalizeWord } from '../../domain/vocabulary/validation';
import type { DraftIssue } from './components/MeaningDraftCard';
import type { SuggestionState } from './components/LookupPanel';

/** A meaning about to be saved, picked from the dictionary or typed by the user. */
export interface Draft {
  key: string;
  /** The dictionary suggestion it started from; null when typed by the user. */
  suggestion: DictionaryMeaning | null;
  text: string;
  partOfSpeech: PartOfSpeech | null;
  /** The user's answer to a near-duplicate question (see SimilarEntryError). */
  resolution?: NewMeaning['resolution'];
}

export const isBlank = (draft: Draft) => draft.text.trim() === '';

export const describeEntry = (entry: Vocabulary) =>
  `${partOfSpeechLabel(entry.partOfSpeech)} · ${entry.meaning}`;

export function draftFromSuggestion(key: string, meaning: DictionaryMeaning): Draft {
  return {
    key,
    suggestion: meaning,
    text: meaning.text,
    partOfSpeech: fromDictionaryPartOfSpeech(meaning.partOfSpeech),
  };
}

/** A successful lookup, with the word it was made for. */
export interface FoundLookup {
  word: string;
  result: DictionaryLookupResult;
}

/** Records where the meaning came from; see VerificationStatus. */
export function verificationFor(
  lookup: FoundLookup | null,
  word: string,
  meaning: string,
): { status: VerificationStatus; phonetic: string | null } {
  if (!lookup || lookup.result.status !== 'found' || normalizeWord(lookup.word) !== normalizeWord(word)) {
    return { status: 'unverified', phonetic: null };
  }
  const picked = lookup.result.meanings.some(
    m => normalizeMeaning(m.text) === normalizeMeaning(meaning),
  );
  return {
    status: picked ? 'dictionary_match' : 'word_found',
    phonetic: lookup.result.phonetic,
  };
}

/** How a dictionary suggestion compares with the word's saved meanings. */
export function suggestionState(meaning: DictionaryMeaning, senses: Vocabulary[]): SuggestionState {
  const clash = clashWithSenses(
    meaning.text,
    fromDictionaryPartOfSpeech(meaning.partOfSpeech),
    senses,
  );
  if (!clash) {
    return null;
  }
  return clash.kind === 'unclassified' ? 'unclassified' : 'saved';
}

/**
 * Turns a save check into what the meaning's card should say; null when it
 * can be saved. `drafts` is every card shown (for numbering), `filled` the
 * ones that were checked, in the order given to checkMeanings.
 */
export function issueFor(
  check: MeaningCheck,
  draft: Draft,
  drafts: Draft[],
  filled: Draft[],
): DraftIssue | null {
  if (!check) {
    return null;
  }
  if (check.kind === 'repeated') {
    const other = drafts.indexOf(filled[check.of]) + 1;
    return { kind: 'error', message: `This is the same as meaning ${other}.` };
  }
  if (check.kind === 'exact') {
    return { kind: 'error', message: `Already saved: ${describeEntry(check.existing)}.` };
  }
  if (draft.resolution) {
    return null;
  }
  if (check.kind === 'unclassified') {
    return {
      kind: 'choose_classify',
      title: 'Already saved without a part of speech',
      message: `“${check.existing[0].meaning}” is in your notebook unclassified. Mark that entry as ${draft.partOfSpeech} instead of adding a second one?`,
    };
  }
  return {
    kind: 'choose_separate',
    title: 'Already saved with a part of speech',
    message: `Saved as: ${check.existing.map(describeEntry).join('; ')}. Pick a part of speech for this one, or save it unclassified anyway.`,
  };
}
