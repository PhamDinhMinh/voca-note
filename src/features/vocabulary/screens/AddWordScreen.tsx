import React, { useRef, useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';
import { BookSearch, Check } from 'lucide-react-native';
import type { RootScreenProps } from '../../../app/navigation/types';
import { useServices } from '../../../app/services';
import { spacing } from '../../../app/theme/tokens';
import {
  DuplicateWordError,
  VerificationStatus,
  Vocabulary,
  VocabularyValidationError,
} from '../../../domain/vocabulary/types';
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

export function AddWordScreen({ navigation }: RootScreenProps<'AddWord'>) {
  const { vocabulary } = useServices();
  const { state: lookup, lookup: runLookup, reset: resetLookup } = useDictionaryLookup();
  const wordInput = useRef<React.ComponentRef<typeof TextInput>>(null);

  const [word, setWord] = useState('');
  const [meaning, setMeaning] = useState('');
  const [selectedMeaning, setSelectedMeaning] = useState<string | null>(null);
  const [wordError, setWordError] = useState<string | null>(null);
  const [meaningError, setMeaningError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<Vocabulary | null>(null);
  const [savedWord, setSavedWord] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const onChangeWord = (text: string) => {
    setWord(text);
    setWordError(null);
    setDuplicate(null);
    setSavedWord(null);
    setSaveError(null);
    if (lookup.status !== 'idle' && normalizeWord(text) !== normalizeWord(lookup.word)) {
      resetLookup();
      setSelectedMeaning(null);
    }
  };

  const onChangeMeaning = (text: string) => {
    setMeaning(text);
    setMeaningError(null);
    setSaveError(null);
    if (selectedMeaning !== null && text !== selectedMeaning) {
      setSelectedMeaning(null);
    }
  };

  const checkDuplicate = async (value: string) => {
    const existing = await vocabulary.findByWord(value);
    setDuplicate(existing);
    return existing;
  };

  const onLookup = async () => {
    const result = validateWord(word);
    if (!result.ok) {
      setWordError(result.error);
      return;
    }
    setSavedWord(null);
    if (await checkDuplicate(result.value)) {
      return;
    }
    setSelectedMeaning(null);
    runLookup(result.value);
  };

  const onSelectMeaning = (text: string) => {
    setSelectedMeaning(text);
    setMeaning(text);
    setMeaningError(null);
  };

  const onSave = async () => {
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
      const saved = await vocabulary.add({
        word: wordResult.value,
        meaning: meaningResult.value,
        phonetic,
        verificationStatus: status,
      });
      setSavedWord(saved.word);
      setWord('');
      setMeaning('');
      setSelectedMeaning(null);
      setDuplicate(null);
      resetLookup();
      wordInput.current?.focus();
    } catch (error) {
      if (error instanceof DuplicateWordError) {
        await checkDuplicate(wordResult.value);
      } else if (error instanceof VocabularyValidationError) {
        (error.field === 'word' ? setWordError : setMeaningError)(error.message);
      } else {
        setSaveError("Couldn't save this word. Please try again.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen testID="add-word-screen">
      <FormLayout
        header={<ScreenHeader title="Add a word" onBack={() => navigation.goBack()} />}
        footer={
          <Button
            label="Save word"
            icon={Check}
            onPress={onSave}
            loading={saving}
            disabled={!word.trim() || !meaning.trim()}
            accessibilityHint="Saves the word and meaning to your notebook"
            testID="add-save"
          />
        }
      >
        {savedWord ? (
          <Banner
            tone="success"
            title={`Saved “${savedWord}”`}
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

        {duplicate ? (
          <Banner
            tone="warning"
            testID="add-duplicate"
            title={`“${duplicate.word}” is already in your notebook`}
            message={`Saved meaning: ${duplicate.meaning}`}
            action={
              <Button
                label="Edit it instead"
                variant="ghost"
                compact
                style={styles.inlineAction}
                onPress={() => navigation.replace('EditWord', { wordId: duplicate.id })}
              />
            }
          />
        ) : (
          <>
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
          </>
        )}

        <TextField
          label="Vietnamese meaning"
          placeholder="e.g. kiên cường"
          value={meaning}
          onChangeText={onChangeMeaning}
          error={meaningError}
          hint="Pick a suggestion or write your own."
          maxLength={200}
          returnKeyType="done"
          onSubmitEditing={onSave}
          testID="add-meaning-input"
        />

        {saveError ? <Banner tone="error" message={saveError} testID="add-save-error" /> : null}
      </FormLayout>
    </Screen>
  );
}

const styles = StyleSheet.create({
  inlineAction: {
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
    minHeight: 40,
    marginTop: spacing.xs,
  },
});
