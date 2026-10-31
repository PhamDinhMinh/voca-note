import React, { useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { BookSearch, Check, Plus } from 'lucide-react-native';
import type { RootScreenProps } from '../../../app/navigation/types';
import { useServices } from '../../../app/services';
import { colors, spacing } from '../../../app/theme/tokens';
import type { DictionaryMeaning } from '../../../data/dictionary/types';
import {
  DuplicateWordError,
  MeaningBatchError,
  NewMeaning,
  PartOfSpeech,
  SavedMeanings,
  SimilarEntryError,
  VerificationStatus,
  Vocabulary,
  VocabularyValidationError,
} from '../../../domain/vocabulary/types';
import {
  fromDictionaryPartOfSpeech,
  partOfSpeechLabel,
} from '../../../domain/vocabulary/partOfSpeech';
import { clashWithSenses } from '../../../domain/vocabulary/duplicates';
import {
  cleanMeaning,
  normalizeMeaning,
  normalizeWord,
  validateMeaning,
  validateWord,
} from '../../../domain/vocabulary/validation';
import type { MeaningCheck } from '../../../data/repositories/VocabularyRepository';
import { AppText } from '../../../shared/components/AppText';
import { Banner } from '../../../shared/components/Banner';
import { Button } from '../../../shared/components/Button';
import { FormLayout } from '../../../shared/components/FormLayout';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import { TextField } from '../../../shared/components/TextField';
import { LookupPanel, SuggestionState } from '../components/LookupPanel';
import { DraftIssue, MeaningDraftCard } from '../components/MeaningDraftCard';
import { LookupState, useDictionaryLookup } from '../hooks/useDictionaryLookup';

/** Records where the meaning came from; see VerificationStatus. */
function verificationFor(
  lookup: LookupState,
  word: string,
  meaning: string,
): { status: VerificationStatus; phonetic: string | null } {
  if (
    lookup.status !== 'done' ||
    lookup.result.status !== 'found' ||
    normalizeWord(lookup.word) !== normalizeWord(word)
  ) {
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

/** A meaning about to be saved, picked from the dictionary or typed by the user. */
interface Draft {
  key: string;
  /** The dictionary suggestion it started from; null when typed by the user. */
  suggestion: DictionaryMeaning | null;
  text: string;
  partOfSpeech: PartOfSpeech | null;
  /** The user's answer to a near-duplicate question (see SimilarEntryError). */
  resolution?: NewMeaning['resolution'];
}

const describeEntry = (entry: Vocabulary) =>
  `${partOfSpeechLabel(entry.partOfSpeech)} · ${entry.meaning}`;

const isBlank = (draft: Draft) => draft.text.trim() === '';

/** Turns a save check into what the meaning's card should say; null when it can be saved. */
function issueFor(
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

function savedTitle(word: string, saved: SavedMeanings): string {
  const { added, classified } = saved;
  if (classified.length === 1 && added.length === 0) {
    const [entry] = classified;
    return `Marked “${entry.word}” · ${entry.meaning} as ${entry.partOfSpeech}`;
  }
  if (added.length === 1 && classified.length === 0) {
    return `Saved “${added[0].word}”`;
  }
  const count = added.length + classified.length;
  return `Saved ${count} meanings of “${word}”`;
}

export function AddWordScreen({ navigation }: RootScreenProps<'AddWord'>) {
  const { vocabulary } = useServices();
  const { state: lookup, lookup: runLookup, reset: resetLookup } = useDictionaryLookup();
  const wordInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const nextKey = useRef(0);
  const blankDraft = (): Draft => ({
    key: `draft-${nextKey.current++}`,
    suggestion: null,
    text: '',
    partOfSpeech: null,
  });

  const [word, setWord] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>(() => [blankDraft()]);
  const [issues, setIssues] = useState<Record<string, DraftIssue>>({});
  const [wordError, setWordError] = useState<string | null>(null);
  /** Meanings of the looked-up word already in the notebook. */
  const [senses, setSenses] = useState<Vocabulary[]>([]);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const filledCount = drafts.filter(d => !isBlank(d)).length;

  const changeDrafts = (next: Draft[]) => {
    setDrafts(next.length ? next : [blankDraft()]);
    setIssues({});
    setSaveError(null);
  };

  const updateDraft = (key: string, patch: Partial<Draft>) =>
    // Any edit invalidates an earlier answer to a near-duplicate question.
    changeDrafts(drafts.map(d => (d.key === key ? { ...d, ...patch, resolution: undefined } : d)));

  const onChangeWord = (text: string) => {
    setWord(text);
    setWordError(null);
    setSavedMessage(null);
    if (lookup.status !== 'idle' && normalizeWord(text) !== normalizeWord(lookup.word)) {
      // Suggestions belong to the old word; what the user typed stays.
      resetLookup();
      setSenses([]);
      changeDrafts(drafts.filter(d => d.suggestion === null));
    } else {
      setIssues({});
    }
  };

  const onLookup = async () => {
    const result = validateWord(word);
    if (!result.ok) {
      setWordError(result.error);
      return;
    }
    setSavedMessage(null);
    changeDrafts(drafts.filter(d => d.suggestion === null));
    // Saved meanings are shown for reference; adding other ones is fine.
    setSenses(await vocabulary.findSenses(result.value));
    runLookup(result.value);
  };

  const isPicked = (meaning: DictionaryMeaning) =>
    drafts.some(d => d.suggestion?.text === meaning.text);

  const stateOf = (meaning: DictionaryMeaning): SuggestionState => {
    const clash = clashWithSenses(
      meaning.text,
      fromDictionaryPartOfSpeech(meaning.partOfSpeech),
      senses,
    );
    if (!clash) {
      return null;
    }
    return clash.kind === 'unclassified' ? 'unclassified' : 'saved';
  };

  const onToggleMeaning = (meaning: DictionaryMeaning) => {
    if (isPicked(meaning)) {
      changeDrafts(drafts.filter(d => d.suggestion?.text !== meaning.text));
      return;
    }
    changeDrafts([
      // An empty "type your own" box is replaced by the first pick.
      ...drafts.filter(d => !(d.suggestion === null && isBlank(d))),
      {
        key: `draft-${nextKey.current++}`,
        suggestion: meaning,
        text: meaning.text,
        partOfSpeech: fromDictionaryPartOfSpeech(meaning.partOfSpeech),
      },
    ]);
  };

  const finish = (message: string) => {
    setSavedMessage(message);
    setWord('');
    setSenses([]);
    resetLookup();
    changeDrafts([]);
    wordInput.current?.focus();
  };

  const save = async (current: Draft[] = drafts) => {
    const wordResult = validateWord(word);
    setWordError(wordResult.ok ? null : wordResult.error);
    const filled = current.filter(d => !isBlank(d));
    const found: Record<string, DraftIssue> = {};
    if (filled.length === 0) {
      found[current[0].key] = { kind: 'error', message: 'Add a Vietnamese meaning.' };
    }
    for (const draft of filled) {
      const result = validateMeaning(draft.text);
      if (!result.ok) {
        found[draft.key] = { kind: 'error', message: result.error };
      }
    }
    setIssues(found);
    if (!wordResult.ok || Object.keys(found).length > 0 || saving) {
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      const meanings = filled.map(d => ({ meaning: cleanMeaning(d.text), partOfSpeech: d.partOfSpeech }));
      // Show every problem at once instead of failing on the first.
      const checks = await vocabulary.checkMeanings(wordResult.value, meanings);
      checks.forEach((check, i) => {
        const issue = issueFor(check, filled[i], current, filled);
        if (issue) {
          found[filled[i].key] = issue;
        }
      });
      if (Object.keys(found).length > 0) {
        setIssues(found);
        return;
      }
      const phonetic = verificationFor(lookup, wordResult.value, meanings[0].meaning).phonetic;
      const saved = await vocabulary.addMeanings({
        word: wordResult.value,
        phonetic,
        meanings: filled.map((d, i) => ({
          ...meanings[i],
          verificationStatus: verificationFor(lookup, wordResult.value, meanings[i].meaning).status,
          resolution: d.resolution,
        })),
      });
      finish(savedTitle(wordResult.value, saved));
    } catch (error) {
      if (error instanceof MeaningBatchError) {
        // Something changed since the check; nothing was saved.
        const draft = filled[error.index];
        const { cause } = error;
        const issue =
          cause instanceof SimilarEntryError
            ? issueFor({ kind: cause.kind, existing: cause.existing }, draft, current, filled)
            : cause instanceof DuplicateWordError
              ? ({ kind: 'error', message: 'Already saved.' } as const)
              : ({ kind: 'error', message: cause.message } as const);
        setIssues(issue ? { [draft.key]: issue } : {});
      } else if (error instanceof VocabularyValidationError && error.field === 'word') {
        setWordError(error.message);
      } else {
        setSaveError("Couldn't save. Nothing was saved; please try again.");
      }
    } finally {
      setSaving(false);
    }
  };

  const onResolve = (key: string, resolution: NonNullable<Draft['resolution']>) => {
    const next = drafts.map(d => (d.key === key ? { ...d, resolution } : d));
    setDrafts(next);
    const rest = { ...issues };
    delete rest[key];
    setIssues(rest);
    // Answering the last open question saves, as tapping Save would.
    if (!Object.values(rest).some(Boolean)) {
      save(next);
    }
  };

  const lookupDone = lookup.status === 'done' && lookup.result.status === 'found';

  return (
    <Screen testID="add-word-screen">
      <FormLayout
        header={<ScreenHeader title="Add a word" onBack={() => navigation.goBack()} />}
        footer={
          <Button
            label={filledCount > 1 ? `Save ${filledCount} meanings` : 'Save word'}
            icon={Check}
            onPress={() => save()}
            loading={saving}
            disabled={!word.trim() || filledCount === 0}
            accessibilityHint="Saves the word and every listed meaning to your notebook"
            testID="add-save"
          />
        }
      >
        {savedMessage ? (
          <Banner
            tone="success"
            title={savedMessage}
            message="Ready for the next word."
            testID="add-saved"
          />
        ) : null}

        <TextField
          ref={wordInput}
          label="English word"
          placeholder="e.g. resilient"
          value={word}
          onChangeText={onChangeWord}
          error={wordError}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          maxLength={64}
          returnKeyType="search"
          onSubmitEditing={onLookup}
          submitBehavior="submit"
          testID="add-word-input"
        />

        {senses.length > 0 ? (
          <Banner
            tone="info"
            testID="add-existing-senses"
            title={`“${senses[0].word}” is already in your notebook`}
            message={`Saved meanings: ${senses.map(describeEntry).join('; ')}. You can add other meanings.`}
          />
        ) : null}

        <Button
          label={lookup.status === 'loading' ? 'Looking up…' : 'Look up meanings'}
          icon={BookSearch}
          variant="secondary"
          compact
          onPress={onLookup}
          disabled={!word.trim() || lookup.status === 'loading'}
          testID="add-lookup"
        />
        <LookupPanel
          state={lookup}
          isPicked={isPicked}
          stateOf={stateOf}
          onToggleMeaning={onToggleMeaning}
          onRetry={onLookup}
        />

        <View style={styles.section}>
          <AppText variant="heading">Meanings to save</AppText>
          <AppText variant="caption" color={colors.inkMuted}>
            {lookupDone
              ? 'Picked suggestions appear here; edit them or add your own.'
              : 'Type a meaning, or look the word up for suggestions.'}
          </AppText>
        </View>
        {drafts.map((draft, index) => (
          <MeaningDraftCard
            key={draft.key}
            index={index}
            sourceLabel={draft.suggestion ? 'from the dictionary' : 'your own'}
            text={draft.text}
            partOfSpeech={draft.partOfSpeech}
            issue={issues[draft.key] ?? null}
            onRemove={drafts.length > 1 || draft.suggestion ? () => changeDrafts(drafts.filter(d => d.key !== draft.key)) : undefined}
            onChangeText={text => updateDraft(draft.key, { text })}
            onChangePartOfSpeech={partOfSpeech => updateDraft(draft.key, { partOfSpeech })}
            onResolve={resolution => onResolve(draft.key, resolution)}
            onSubmitEditing={() => save()}
          />
        ))}
        <Button
          label="Add a meaning yourself"
          icon={Plus}
          variant="ghost"
          compact
          style={styles.inlineAction}
          onPress={() => changeDrafts([...drafts, blankDraft()])}
          testID="add-manual-meaning"
        />

        {saveError ? <Banner tone="error" message={saveError} testID="add-save-error" /> : null}
      </FormLayout>
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.xs,
  },
  inlineAction: {
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
    minHeight: 44,
  },
});
