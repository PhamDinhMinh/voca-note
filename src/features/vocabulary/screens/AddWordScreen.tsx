import React, { useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { BookSearch, Check } from 'lucide-react-native';
import type { RootScreenProps } from '../../../app/navigation/types';
import { useServices } from '../../../app/services';
import { spacing } from '../../../app/theme/tokens';
import type { DictionaryMeaning } from '../../../data/dictionary/types';
import {
  DuplicateWordError,
  PartOfSpeech,
  SaveOptions,
  SimilarEntryError,
  VerificationStatus,
  Vocabulary,
  VocabularyValidationError,
} from '../../../domain/vocabulary/types';
import {
  fromDictionaryPartOfSpeech,
  partOfSpeechLabel,
} from '../../../domain/vocabulary/partOfSpeech';
import {
  normalizeMeaning,
  normalizeWord,
  validateMeaning,
  validateWord,
} from '../../../domain/vocabulary/validation';
import { Banner } from '../../../shared/components/Banner';
import { Button } from '../../../shared/components/Button';
import { FormLayout } from '../../../shared/components/FormLayout';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import { TextField } from '../../../shared/components/TextField';
import { LookupPanel } from '../components/LookupPanel';
import { PartOfSpeechPicker } from '../components/PartOfSpeechPicker';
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

/** Why the last save attempt did not create an entry. */
type Conflict =
  | { kind: 'exact'; existing: Vocabulary }
  | { kind: 'unclassified' | 'classified'; existing: Vocabulary[] };

const describeEntry = (entry: Vocabulary) =>
  `${partOfSpeechLabel(entry.partOfSpeech)} · ${entry.meaning}`;

export function AddWordScreen({ navigation }: RootScreenProps<'AddWord'>) {
  const { vocabulary } = useServices();
  const { state: lookup, lookup: runLookup, reset: resetLookup } = useDictionaryLookup();
  const wordInput = useRef<React.ComponentRef<typeof TextInput>>(null);

  const [word, setWord] = useState('');
  const [meaning, setMeaning] = useState('');
  const [partOfSpeech, setPartOfSpeech] = useState<PartOfSpeech | null>(null);
  const [selectedMeaning, setSelectedMeaning] = useState<string | null>(null);
  const [wordError, setWordError] = useState<string | null>(null);
  const [meaningError, setMeaningError] = useState<string | null>(null);
  /** Meanings of the typed word already in the notebook (another one may be added). */
  const [senses, setSenses] = useState<Vocabulary[]>([]);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [savedTitle, setSavedTitle] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const onChangeWord = (text: string) => {
    setWord(text);
    setWordError(null);
    setSenses([]);
    setConflict(null);
    setSavedTitle(null);
    setSaveError(null);
    if (lookup.status !== 'idle' && normalizeWord(text) !== normalizeWord(lookup.word)) {
      resetLookup();
      setSelectedMeaning(null);
    }
  };

  const onChangeMeaning = (text: string) => {
    setMeaning(text);
    setMeaningError(null);
    setConflict(null);
    setSaveError(null);
    if (selectedMeaning !== null && text !== selectedMeaning) {
      setSelectedMeaning(null);
    }
  };

  const onChangePartOfSpeech = (value: PartOfSpeech | null) => {
    setPartOfSpeech(value);
    setConflict(null);
  };

  const onLookup = async () => {
    const result = validateWord(word);
    if (!result.ok) {
      setWordError(result.error);
      return;
    }
    setSavedTitle(null);
    setConflict(null);
    setSelectedMeaning(null);
    // Saved meanings are shown for reference; adding another one is fine.
    setSenses(await vocabulary.findSenses(result.value));
    runLookup(result.value);
  };

  const onSelectMeaning = (suggestion: DictionaryMeaning) => {
    setSelectedMeaning(suggestion.text);
    setMeaning(suggestion.text);
    setMeaningError(null);
    setConflict(null);
    // Fill in the dictionary's word class when it has one; the user can change it.
    const suggested = fromDictionaryPartOfSpeech(suggestion.partOfSpeech);
    if (suggested) {
      setPartOfSpeech(suggested);
    }
  };

  const finish = (title: string) => {
    setSavedTitle(title);
    setWord('');
    setMeaning('');
    setPartOfSpeech(null);
    setSelectedMeaning(null);
    setSenses([]);
    setConflict(null);
    resetLookup();
    wordInput.current?.focus();
  };

  const save = async (options: SaveOptions = {}) => {
    const wordResult = validateWord(word);
    const meaningResult = validateMeaning(meaning);
    setWordError(wordResult.ok ? null : wordResult.error);
    setMeaningError(meaningResult.ok ? null : meaningResult.error);
    if (!wordResult.ok || !meaningResult.ok || saving) {
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const { status, phonetic } = verificationFor(lookup, wordResult.value, meaningResult.value);
      const saved = await vocabulary.add(
        {
          word: wordResult.value,
          meaning: meaningResult.value,
          partOfSpeech,
          phonetic,
          verificationStatus: status,
        },
        options,
      );
      finish(`Saved “${saved.word}”`);
    } catch (error) {
      if (error instanceof DuplicateWordError) {
        const existing = await vocabulary.getById(error.existingId);
        setConflict(existing ? { kind: 'exact', existing } : null);
      } else if (error instanceof SimilarEntryError) {
        setConflict({ kind: error.kind, existing: error.existing });
      } else if (error instanceof VocabularyValidationError) {
        (error.field === 'word' ? setWordError : setMeaningError)(error.message);
      } else {
        setSaveError("Couldn't save this word. Please try again.");
      }
    } finally {
      setSaving(false);
    }
  };

  /** Gives the saved, unclassified entry the chosen word class instead of adding another. */
  const classifyExisting = async (entry: Vocabulary) => {
    if (!partOfSpeech || saving) {
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await vocabulary.update(entry.id, { partOfSpeech });
      finish(`Marked “${updated.word}” · ${updated.meaning} as ${partOfSpeech}`);
    } catch {
      setSaveError("Couldn't update the saved word. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const editInstead = (entry: Vocabulary) => navigation.replace('EditWord', { wordId: entry.id });

  const renderConflict = () => {
    if (!conflict) {
      return null;
    }
    if (conflict.kind === 'exact') {
      const { existing } = conflict;
      return (
        <Banner
          tone="warning"
          testID="add-duplicate"
          title={`“${existing.word}” with this meaning is already in your notebook`}
          message={`Saved as: ${describeEntry(existing)}`}
          action={
            <Button
              label="Edit it instead"
              variant="ghost"
              compact
              style={styles.inlineAction}
              onPress={() => editInstead(existing)}
            />
          }
        />
      );
    }
    const [first] = conflict.existing;
    if (conflict.kind === 'unclassified') {
      return (
        <Banner
          tone="info"
          testID="add-classify-existing"
          title={`“${first.word}” · ${first.meaning} is already saved without a part of speech`}
          message={`Mark the saved entry as ${partOfSpeech} instead of adding a second one?`}
          action={
            <View style={styles.actions}>
              <Button
                label={`Mark it as ${partOfSpeech}`}
                variant="ghost"
                compact
                style={styles.inlineAction}
                onPress={() => classifyExisting(first)}
                testID="add-classify"
              />
              <Button
                label="Save as a separate entry"
                variant="ghost"
                compact
                style={styles.inlineAction}
                onPress={() => save({ allowSimilar: true })}
                testID="add-save-separate"
              />
            </View>
          }
        />
      );
    }
    return (
      <Banner
        tone="info"
        testID="add-similar"
        title={`“${first.word}” with this meaning is already saved`}
        message={`Saved as: ${conflict.existing.map(describeEntry).join('; ')}. Pick a part of speech to add another word class, or save it unclassified anyway.`}
        action={
          <View style={styles.actions}>
            <Button
              label="Save anyway"
              variant="ghost"
              compact
              style={styles.inlineAction}
              onPress={() => save({ allowSimilar: true })}
              testID="add-save-anyway"
            />
            <Button
              label="Edit it instead"
              variant="ghost"
              compact
              style={styles.inlineAction}
              onPress={() => editInstead(first)}
            />
          </View>
        }
      />
    );
  };

  return (
    <Screen testID="add-word-screen">
      <FormLayout
        header={<ScreenHeader title="Add a word" onBack={() => navigation.goBack()} />}
        footer={
          <Button
            label="Save word"
            icon={Check}
            onPress={() => save()}
            loading={saving}
            disabled={!word.trim() || !meaning.trim()}
            accessibilityHint="Saves the word and meaning to your notebook"
            testID="add-save"
          />
        }
      >
        {savedTitle ? (
          <Banner
            tone="success"
            title={savedTitle}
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

        {senses.length > 0 && !conflict ? (
          <Banner
            tone="info"
            testID="add-existing-senses"
            title={`“${senses[0].word}” is already in your notebook`}
            message={`Saved meanings: ${senses.map(describeEntry).join('; ')}. You can add another meaning.`}
          />
        ) : null}

        <Button
          label={lookup.status === 'loading' ? 'Looking up…' : 'Look up meaning'}
          icon={BookSearch}
          variant="secondary"
          compact
          onPress={onLookup}
          disabled={!word.trim() || lookup.status === 'loading'}
          testID="add-lookup"
        />
        <LookupPanel
          state={lookup}
          selectedMeaning={selectedMeaning}
          onSelectMeaning={onSelectMeaning}
          onRetry={onLookup}
        />

        <TextField
          label="Vietnamese meaning"
          placeholder="e.g. kiên cường"
          value={meaning}
          onChangeText={onChangeMeaning}
          error={meaningError}
          hint="Pick a suggestion or write your own."
          maxLength={200}
          returnKeyType="done"
          onSubmitEditing={() => save()}
          testID="add-meaning-input"
        />

        <PartOfSpeechPicker value={partOfSpeech} onChange={onChangePartOfSpeech} />

        {renderConflict()}

        {saveError ? <Banner tone="error" message={saveError} testID="add-save-error" /> : null}
      </FormLayout>
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: spacing.lg,
  },
  inlineAction: {
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
    minHeight: 40,
    marginTop: spacing.xs,
  },
});
