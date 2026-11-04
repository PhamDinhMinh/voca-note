import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
  ArrowRightLeft,
  BookOpen,
  Languages,
  ListChecks,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RootScreenProps } from '../../../app/navigation/types';
import { useServices } from '../../../app/services';
import { colors, radii, spacing } from '../../../app/theme/tokens';
import { countDistinctMeanings, playableQuestionCount } from '../../../domain/quiz/generateQuiz';
import {
  DEFAULT_QUIZ_CONFIG,
  MAX_QUESTION_COUNT,
  MIN_QUESTION_COUNT,
  parseQuestionCount,
  QUESTION_COUNT_PRESETS,
  QuizMode,
  QuizVocabularyItem,
} from '../../../domain/quiz/types';
import { AppText } from '../../../shared/components/AppText';
import { Banner } from '../../../shared/components/Banner';
import { Button } from '../../../shared/components/Button';
import { Chip } from '../../../shared/components/Chip';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import { TextField } from '../../../shared/components/TextField';
import { ModeOption } from '../components/ModeOption';
import { RecentResults } from '../../results/components/RecentResults';
import type { QuizSessionSummary } from '../../../data/repositories/QuizHistoryRepository';
import { toQuizItems } from '../quizVocabulary';
import { ALL_WORDS, QuizSource, savedIds } from '../quizSource';

const MODES: Array<{ mode: QuizMode; title: string; description: string; icon: typeof Languages }> =
  [
    {
      mode: 'en_to_vi',
      title: 'English → Vietnamese',
      description: 'See a word, pick its meaning',
      icon: Languages,
    },
    {
      mode: 'vi_to_en',
      title: 'Vietnamese → English',
      description: 'See a meaning, pick the word',
      icon: ArrowRightLeft,
    },
    { mode: 'mixed', title: 'Mixed', description: 'A bit of both, shuffled', icon: Shuffle },
  ];

type Availability =
  | { status: 'loading' }
  | {
      status: 'ready';
      items: QuizVocabularyItem[];
      distinctMeanings: number;
      /** Entries whose latest answer was wrong. */
      missedIds: string[];
    }
  | { status: 'error' };

type SourceKind = QuizSource['kind'];

const wordCount = (n: number) => (n === 1 ? '1 word' : `${n} words`);

type CountChoice = (typeof QUESTION_COUNT_PRESETS)[number] | 'custom';

export function QuizSetupScreen({ navigation, route }: RootScreenProps<'QuizSetup'>) {
  const { vocabulary, quizHistory } = useServices();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<QuizMode>('en_to_vi');
  const [countChoice, setCountChoice] = useState<CountChoice>(QUESTION_COUNT_PRESETS[0]);
  const [customCount, setCustomCount] = useState('');
  const [availability, setAvailability] = useState<Availability>({ status: 'loading' });
  const [recent, setRecent] = useState<QuizSessionSummary[]>([]);
  const [sourceKind, setSourceKind] = useState<SourceKind>('all');
  const [chosenIds, setChosenIds] = useState<string[]>([]);

  // The word picker returns its selection through the route.
  const returned = route.params?.chosenWordIds;
  useEffect(() => {
    if (returned) {
      setChosenIds(returned);
      setSourceKind('chosen');
    }
  }, [returned]);

  const openPicker = useCallback(
    () => navigation.navigate('QuizWordPicker', { selectedIds: chosenIds }),
    [navigation, chosenIds],
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      Promise.all([
        vocabulary.list(),
        // Without history there are no missed words; the rest still works.
        quizHistory.listMissedWordIds().catch(() => [] as string[]),
      ])
        .then(([words, missed]) => {
          if (!active) {
            return;
          }
          const items = toQuizItems(words);
          setAvailability({
            status: 'ready',
            items,
            distinctMeanings: countDistinctMeanings(items),
            missedIds: savedIds(missed, items),
          });
        })
        .catch(() => active && setAvailability({ status: 'error' }));
      quizHistory
        .listRecent(5)
        .then(sessions => active && setRecent(sessions))
        // History is a nice-to-have here; the quiz still works without it.
        .catch(() => {});
      return () => {
        active = false;
      };
    }, [vocabulary, quizHistory]),
  );

  // The entries a round may ask about: every word, the missed ones, or the
  // picked ones that are still saved.
  const targetIds = useMemo(() => {
    if (availability.status !== 'ready' || sourceKind === 'all') {
      return undefined;
    }
    return sourceKind === 'missed'
      ? availability.missedIds
      : savedIds(chosenIds, availability.items);
  }, [availability, sourceKind, chosenIds]);

  // The longest round the notebook can fill in this mode: a word whose
  // meanings are all its own may work one way round but not the other.
  const [libraryMax, maxQuestions] = useMemo(() => {
    if (availability.status !== 'ready') {
      return [0, 0];
    }
    const config = { ...DEFAULT_QUIZ_CONFIG, mode, questionCount: Infinity };
    return [
      playableQuestionCount(availability.items, config),
      playableQuestionCount(availability.items, { ...config, targetIds }),
    ];
  }, [availability, mode, targetIds]);

  const chosenCount =
    availability.status === 'ready'
      ? savedIds(chosenIds, availability.items).length
      : chosenIds.length;

  const source: QuizSource =
    sourceKind === 'all'
      ? ALL_WORDS
      : sourceKind === 'missed'
      ? { kind: 'missed' }
      : { kind: 'chosen', wordIds: targetIds ?? [] };

  const chooseSource = (kind: SourceKind) => {
    setSourceKind(kind);
    if (kind === 'chosen' && chosenIds.length === 0) {
      openPicker();
    }
  };

  const requestedCount = countChoice === 'custom' ? parseQuestionCount(customCount) : countChoice;
  const customError =
    countChoice === 'custom' && customCount.trim() !== '' && requestedCount === null
      ? `Enter a whole number from ${MIN_QUESTION_COUNT} to ${MAX_QUESTION_COUNT}.`
      : null;
  const playable = availability.status === 'ready' && maxQuestions > 0;
  const roundLength =
    availability.status === 'ready' && requestedCount !== null
      ? Math.min(requestedCount, maxQuestions)
      : null;
  const seconds = DEFAULT_QUIZ_CONFIG.timeLimitMs / 1000;

  const renderAvailability = () => {
    if (availability.status === 'loading') {
      return <ActivityIndicator color={colors.brand} />;
    }
    if (availability.status === 'error') {
      return (
        <Banner tone="error" title="Couldn't load your words" message="Please go back and try again." />
      );
    }
    if (maxQuestions === 0 && libraryMax > 0) {
      if (!targetIds?.length) {
        return sourceKind === 'missed' ? (
          <Banner
            testID="quiz-no-missed"
            tone="info"
            title="No missed words right now"
            message="Words you answer wrong or run out of time on show up here until you get them right."
          />
        ) : (
          <Banner
            testID="quiz-none-chosen"
            tone="info"
            title="Choose the words to practise"
            message="Pick one or more words from your library for this round."
            action={
              <Button
                label="Choose words"
                icon={ListChecks}
                variant="ghost"
                compact
                style={styles.inlineAction}
                onPress={openPicker}
              />
            }
          />
        );
      }
      return (
        <Banner
          testID="quiz-chosen-unplayable"
          tone="warning"
          title="These words can't be asked this way"
          message={`Each question has ${DEFAULT_QUIZ_CONFIG.optionCount} choices and only one may be right. In this mode your library can't give these words ${DEFAULT_QUIZ_CONFIG.optionCount - 1} wrong answers that are clearly wrong, so try another question type or pick other words.`}
        />
      );
    }
    if (maxQuestions === 0) {
      const missing = DEFAULT_QUIZ_CONFIG.optionCount - availability.distinctMeanings;
      return (
        <Banner
          testID="quiz-insufficient"
          tone="warning"
          title="Add a few more words first"
          message={
            missing > 0
              ? `Each question has ${DEFAULT_QUIZ_CONFIG.optionCount} choices, so you need at least ${DEFAULT_QUIZ_CONFIG.optionCount} words with different meanings. Add ${missing} more to start playing.`
              : `Each question has ${DEFAULT_QUIZ_CONFIG.optionCount} choices and only one may be right. Your meanings belong to too few words for this mode, so add a few different words or try another mode.`
          }
          action={
            <Button
              label="Add words"
              icon={Plus}
              variant="ghost"
              compact
              style={styles.inlineAction}
              onPress={() => navigation.navigate('AddWord')}
            />
          }
        />
      );
    }
    return (
      <View style={styles.summary} testID="quiz-summary">
        <View style={styles.stat}>
          <AppText variant="title" testID="quiz-question-total">
            {roundLength ?? '–'}
          </AppText>
          <AppText variant="caption" color={colors.inkMuted}>
            questions
          </AppText>
        </View>
        <View style={styles.divider} />
        <View style={styles.stat}>
          <AppText variant="title">{seconds}s</AppText>
          <AppText variant="caption" color={colors.inkMuted}>
            per question
          </AppText>
        </View>
        <View style={styles.divider} />
        <View style={styles.stat}>
          <AppText variant="title">1000</AppText>
          <AppText variant="caption" color={colors.inkMuted}>
            max points
          </AppText>
        </View>
      </View>
    );
  };

  return (
    <Screen edges={['top', 'left', 'right']} testID="quiz-setup-screen">
      <ScreenHeader title="Quiz time" onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {renderAvailability()}
        {availability.status === 'ready' &&
        playable &&
        requestedCount !== null &&
        requestedCount > maxQuestions ? (
          <AppText variant="caption" color={colors.inkMuted} testID="quiz-short-round">
            {sourceKind === 'all'
              ? `Your notebook has enough for ${maxQuestions} questions. Add more words for a full ${requestedCount}-question round.`
              : `${
                  sourceKind === 'missed' ? 'Your missed words are' : 'The words you picked are'
                } enough for ${maxQuestions} ${
                  maxQuestions === 1 ? 'question' : 'questions'
                }, so this round is shorter than ${requestedCount}.`}
          </AppText>
        ) : null}

        <View style={styles.section} accessibilityRole="radiogroup">
          <AppText variant="heading">Words</AppText>
          <ModeOption
            title="All words"
            description={
              availability.status === 'ready'
                ? `Every word in your library (${availability.items.length})`
                : 'Every word in your library'
            }
            icon={BookOpen}
            selected={sourceKind === 'all'}
            onPress={() => chooseSource('all')}
            testID="source-all"
          />
          <ModeOption
            title="Missed words"
            description={
              availability.status === 'ready' && availability.missedIds.length > 0
                ? `${wordCount(availability.missedIds.length)} you got wrong last time`
                : 'Words you got wrong last time'
            }
            icon={RotateCcw}
            selected={sourceKind === 'missed'}
            onPress={() => chooseSource('missed')}
            testID="source-missed"
          />
          <ModeOption
            title="Choose words"
            description={
              chosenCount > 0 ? `${wordCount(chosenCount)} selected` : 'Pick the words to practise'
            }
            icon={ListChecks}
            selected={sourceKind === 'chosen'}
            onPress={() => chooseSource('chosen')}
            testID="source-chosen"
          />
          {sourceKind === 'chosen' ? (
            <Button
              label={chosenIds.length > 0 ? 'Change words' : 'Choose words'}
              icon={ListChecks}
              variant="secondary"
              compact
              onPress={openPicker}
              testID="quiz-choose-words"
            />
          ) : null}
          {sourceKind !== 'all' ? (
            <AppText variant="caption" color={colors.inkMuted}>
              Only these words are asked. Wrong answers can come from any word in your library.
            </AppText>
          ) : null}
        </View>

        <View style={styles.section}>
          <AppText variant="heading">Number of questions</AppText>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {QUESTION_COUNT_PRESETS.map(count => (
              <Chip
                key={count}
                label={String(count)}
                selected={countChoice === count}
                onPress={() => setCountChoice(count)}
                testID={`count-${count}`}
              />
            ))}
            <Chip
              label="Custom"
              selected={countChoice === 'custom'}
              onPress={() => setCountChoice('custom')}
              testID="count-custom"
            />
          </View>
          {countChoice === 'custom' ? (
            <TextField
              value={customCount}
              onChangeText={setCustomCount}
              placeholder={`${MIN_QUESTION_COUNT}–${MAX_QUESTION_COUNT}`}
              accessibilityLabel="Number of questions"
              keyboardType="number-pad"
              returnKeyType="done"
              maxLength={3}
              autoFocus
              error={customError}
              testID="count-custom-input"
            />
          ) : null}
        </View>

        <View style={styles.section} accessibilityRole="radiogroup">
          <AppText variant="heading">Question type</AppText>
          {MODES.map(option => (
            <ModeOption
              key={option.mode}
              title={option.title}
              description={option.description}
              icon={option.icon}
              selected={mode === option.mode}
              onPress={() => setMode(option.mode)}
              testID={`mode-${option.mode}`}
            />
          ))}
        </View>

        <AppText variant="caption" color={colors.inkMuted}>
          Answer fast: a correct answer earns 500–1000 points depending on how much time is left.
        </AppText>

        <RecentResults sessions={recent} />
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
        <Button
          label="Start quiz"
          icon={Play}
          disabled={!playable || requestedCount === null}
          onPress={() =>
            requestedCount !== null &&
            navigation.navigate('QuizPlay', { mode, questionCount: requestedCount, source })
          }
          testID="quiz-start"
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: spacing.lg,
  },
  stat: {
    flex: 1,
    alignItems: 'center',
  },
  divider: {
    width: 1,
    alignSelf: 'stretch',
    backgroundColor: colors.line,
  },
  section: {
    gap: spacing.md,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  inlineAction: {
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
    minHeight: 40,
  },
  footer: {
    paddingTop: spacing.md,
  },
});
