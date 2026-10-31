import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { BookCheck, BookOpen, Check, CircleHelp, SearchX, Trash2 } from 'lucide-react-native';
import type { RootScreenProps } from '../../../app/navigation/types';
import { useServices } from '../../../app/services';
import { colors, radii, spacing } from '../../../app/theme/tokens';
import {
  DuplicateWordError,
  PartOfSpeech,
  SaveOptions,
  SimilarEntryError,
  VerificationStatus,
  Vocabulary,
  VocabularyValidationError,
} from '../../../domain/vocabulary/types';
import { partOfSpeechLabel } from '../../../domain/vocabulary/partOfSpeech';
import {
  cleanMeaning,
  cleanWord,
  normalizeWord,
  validateMeaning,
  validateWord,
} from '../../../domain/vocabulary/validation';
import { AppText } from '../../../shared/components/AppText';
import { Banner } from '../../../shared/components/Banner';
import { Button } from '../../../shared/components/Button';
import { EmptyState } from '../../../shared/components/EmptyState';
import { FormLayout } from '../../../shared/components/FormLayout';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import { TextField } from '../../../shared/components/TextField';
import { PartOfSpeechPicker } from '../components/PartOfSpeechPicker';

const STATUS_COPY: Record<VerificationStatus, { label: string; icon: typeof BookCheck }> = {
  dictionary_match: { label: 'Meaning picked from dictionary suggestions', icon: BookCheck },
  word_found: { label: 'Word found in dictionary · your own meaning', icon: BookOpen },
  unverified: { label: 'Added manually · not checked against the dictionary', icon: CircleHelp },
};

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; entry: Vocabulary }
  | { status: 'missing' }
  | { status: 'error' };

export function EditWordScreen({ navigation, route }: RootScreenProps<'EditWord'>) {
  const { vocabulary } = useServices();
  const { wordId } = route.params;
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [word, setWord] = useState('');
  const [meaning, setMeaning] = useState('');
  const [partOfSpeech, setPartOfSpeech] = useState<PartOfSpeech | null>(null);
  /** Entries this edit would nearly duplicate; saving needs a confirmation. */
  const [similar, setSimilar] = useState<Vocabulary[] | null>(null);
  const [wordError, setWordError] = useState<string | null>(null);
  const [meaningError, setMeaningError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    vocabulary
      .getById(wordId)
      .then(entry => {
        if (!active) {
          return;
        }
        if (!entry) {
          setState({ status: 'missing' });
          return;
        }
        setState({ status: 'ready', entry });
        setWord(entry.word);
        setMeaning(entry.meaning);
        setPartOfSpeech(entry.partOfSpeech);
      })
      .catch(() => active && setState({ status: 'error' }));
    return () => {
      active = false;
    };
  }, [vocabulary, wordId]);

  const header = <ScreenHeader title="Edit word" onBack={() => navigation.goBack()} />;

  if (state.status !== 'ready') {
    return (
      <Screen testID="edit-word-screen">
        {header}
        {state.status === 'loading' ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.brand} />
          </View>
        ) : state.status === 'missing' ? (
          <EmptyState
            icon={SearchX}
            title="Word not found"
            message="It may have been deleted."
            action={<Button label="Back to notebook" onPress={() => navigation.goBack()} />}
          />
        ) : (
          <Banner tone="error" title="Couldn't load this word" message="Please go back and try again." />
        )}
      </Screen>
    );
  }

  const { entry } = state;
  const changed =
    cleanWord(word) !== entry.word ||
    cleanMeaning(meaning) !== entry.meaning ||
    partOfSpeech !== entry.partOfSpeech;
  const status = STATUS_COPY[entry.verificationStatus];
  const StatusIcon = status.icon;

  const onSave = async (options: SaveOptions = {}) => {
    const wordResult = validateWord(word);
    const meaningResult = validateMeaning(meaning);
    setWordError(wordResult.ok ? null : wordResult.error);
    setMeaningError(meaningResult.ok ? null : meaningResult.error);
    if (!wordResult.ok || !meaningResult.ok || busy) {
      return;
    }
    setBusy(true);
    setFormError(null);
    setSimilar(null);
    try {
      await vocabulary.update(
        entry.id,
        { word: wordResult.value, meaning: meaningResult.value, partOfSpeech },
        options,
      );
      navigation.goBack();
    } catch (error) {
      if (error instanceof DuplicateWordError) {
        setWordError(
          `“${error.word}” with this meaning and part of speech is already in your notebook.`,
        );
      } else if (error instanceof SimilarEntryError) {
        setSimilar(error.existing);
      } else if (error instanceof VocabularyValidationError) {
        (error.field === 'word' ? setWordError : setMeaningError)(error.message);
      } else {
        setFormError("Couldn't save your changes. Please try again.");
      }
      setBusy(false);
    }
  };

  const onDelete = () => {
    Alert.alert(
      `Delete “${entry.word}”?`,
      'It will be removed from your notebook. Past quiz results keep their scores.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await vocabulary.remove(entry.id);
              navigation.goBack();
            } catch {
              setFormError("Couldn't delete this word. Please try again.");
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  return (
    <Screen testID="edit-word-screen">
      <FormLayout
        header={header}
        footer={
          <>
            <Button
              label="Save changes"
              icon={Check}
              onPress={() => onSave()}
              loading={busy}
              disabled={!changed}
              testID="edit-save"
            />
            <Button
              label="Delete word"
              icon={Trash2}
              variant="danger"
              onPress={onDelete}
              disabled={busy}
              testID="edit-delete"
            />
          </>
        }
      >
        <View style={styles.status}>
          <StatusIcon size={18} color={colors.brand} />
          <AppText variant="caption" color={colors.inkMuted} style={styles.statusText}>
            {status.label}
            {entry.phonetic ? ` · ${entry.phonetic}` : ''}
          </AppText>
        </View>
        <TextField
          label="English word"
          value={word}
          onChangeText={text => {
            setWord(text);
            setWordError(null);
            setSimilar(null);
          }}
          error={wordError}
          hint={
            normalizeWord(word) !== entry.normalizedWord
              ? 'Changing the word marks it as not dictionary-checked.'
              : undefined
          }
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={64}
          testID="edit-word-input"
        />
        <TextField
          label="Vietnamese meaning"
          value={meaning}
          onChangeText={text => {
            setMeaning(text);
            setMeaningError(null);
            setSimilar(null);
          }}
          error={meaningError}
          maxLength={200}
          returnKeyType="done"
          onSubmitEditing={() => onSave()}
          testID="edit-meaning-input"
        />
        <PartOfSpeechPicker
          value={partOfSpeech}
          onChange={value => {
            setPartOfSpeech(value);
            setWordError(null);
            setSimilar(null);
          }}
        />
        {similar ? (
          <Banner
            tone="info"
            testID="edit-similar"
            title="This meaning is already saved for this word"
            message={`Saved as: ${similar
              .map(e => `${partOfSpeechLabel(e.partOfSpeech)} · ${e.meaning}`)
              .join('; ')}. Save this entry as well?`}
            action={
              <Button
                label="Save anyway"
                variant="ghost"
                compact
                style={styles.inlineAction}
                onPress={() => onSave({ allowSimilar: true })}
                testID="edit-save-anyway"
              />
            }
          />
        ) : null}
        {formError ? <Banner tone="error" message={formError} testID="edit-error" /> : null}
      </FormLayout>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.brandSoft,
  },
  statusText: {
    flex: 1,
  },
  inlineAction: {
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
    minHeight: 40,
    marginTop: spacing.xs,
  },
});
