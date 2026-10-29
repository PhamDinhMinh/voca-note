import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowRightLeft, Languages, Play, Plus, Shuffle } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RootScreenProps } from '../../../app/navigation/types';
import { useServices } from '../../../app/services';
import { colors, radii, spacing } from '../../../app/theme/tokens';
import { countDistinctMeanings, playableQuestionCount } from '../../../domain/quiz/generateQuiz';
import { DEFAULT_QUIZ_CONFIG, QuizMode } from '../../../domain/quiz/types';
import { AppText } from '../../../shared/components/AppText';
import { Banner } from '../../../shared/components/Banner';
import { Button } from '../../../shared/components/Button';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import { ModeOption } from '../components/ModeOption';
import { RecentResults } from '../../results/components/RecentResults';
import type { QuizSessionSummary } from '../../../data/repositories/QuizHistoryRepository';
import { toQuizItems } from '../quizVocabulary';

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
  | { status: 'ready'; questionCount: number; distinctMeanings: number }
  | { status: 'error' };

export function QuizSetupScreen({ navigation }: RootScreenProps<'QuizSetup'>) {
  const { vocabulary, quizHistory } = useServices();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<QuizMode>('en_to_vi');
  const [availability, setAvailability] = useState<Availability>({ status: 'loading' });
  const [recent, setRecent] = useState<QuizSessionSummary[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      vocabulary
        .list()
        .then(words => {
          if (!active) {
            return;
          }
          const items = toQuizItems(words);
          setAvailability({
            status: 'ready',
            questionCount: playableQuestionCount(items, DEFAULT_QUIZ_CONFIG),
            distinctMeanings: countDistinctMeanings(items),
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

  const playable = availability.status === 'ready' && availability.questionCount > 0;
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
    if (availability.questionCount === 0) {
      const missing = DEFAULT_QUIZ_CONFIG.optionCount - availability.distinctMeanings;
      return (
        <Banner
          testID="quiz-insufficient"
          tone="warning"
          title="Add a few more words first"
          message={`Each question has ${DEFAULT_QUIZ_CONFIG.optionCount} choices, so you need at least ${DEFAULT_QUIZ_CONFIG.optionCount} words with different meanings. Add ${missing} more to start playing.`}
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
          <AppText variant="title">{availability.questionCount}</AppText>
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
        availability.questionCount < DEFAULT_QUIZ_CONFIG.questionCount ? (
          <AppText variant="caption" color={colors.inkMuted} testID="quiz-short-round">
            Your notebook has enough for {availability.questionCount} questions. Add more words
            for a full {DEFAULT_QUIZ_CONFIG.questionCount}-question round.
          </AppText>
        ) : null}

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
          disabled={!playable}
          onPress={() => navigation.navigate('QuizPlay', { mode })}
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
  inlineAction: {
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
    minHeight: 40,
  },
  footer: {
    paddingTop: spacing.md,
  },
});
