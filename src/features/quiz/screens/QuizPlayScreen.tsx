import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { usePreventRemove } from '@react-navigation/native';
import { Pause, Play, SearchX, X } from 'lucide-react-native';
import type { RootScreenProps } from '../../../app/navigation/types';
import { useServices } from '../../../app/services';
import { colors, fonts, radii, spacing } from '../../../app/theme/tokens';
import { generateQuiz } from '../../../domain/quiz/generateQuiz';
import { lastAnswer } from '../../../domain/quiz/quizSession';
import {
  DEFAULT_QUIZ_CONFIG,
  QuizMode,
  QuizQuestion,
  QuizResult,
} from '../../../domain/quiz/types';
import { AppText } from '../../../shared/components/AppText';
import { Button } from '../../../shared/components/Button';
import { EmptyState } from '../../../shared/components/EmptyState';
import { IconButton } from '../../../shared/components/IconButton';
import { Screen } from '../../../shared/components/Screen';
import { AnswerTile, AnswerTileState } from '../components/AnswerTile';
import { FeedbackBanner } from '../components/FeedbackBanner';
import { TimerBar } from '../components/TimerBar';
import { useQuizGame } from '../hooks/useQuizGame';
import { ALL_WORDS, loadQuizPool, QuizSource } from '../quizSource';

type SetupState =
  | { status: 'loading' }
  | { status: 'ready'; questions: QuizQuestion[] }
  | { status: 'insufficient'; nothingToAsk: boolean }
  | { status: 'error' };

function promptLabel(question: QuizQuestion): string {
  return question.type === 'en_to_vi' ? 'What does this word mean?' : 'Which English word means…';
}

function promptSize(text: string): number {
  if (text.length <= 12) {
    return 34;
  }
  if (text.length <= 28) {
    return 27;
  }
  return 21;
}

const formatScore = (n: number) => n.toLocaleString('en-US');

interface GameProps {
  mode: QuizMode;
  questions: QuizQuestion[];
  onFinished: (result: QuizResult) => void;
  onQuit: () => void;
}

function QuizGame({ mode, questions, onFinished, onQuit }: GameProps) {
  const game = useQuizGame({
    mode,
    questions,
    timeLimitMs: DEFAULT_QUIZ_CONFIG.timeLimitMs,
    onFinished,
  });
  const { state } = game;
  const question = state.questions[state.currentIndex];
  const answered = lastAnswer(state);
  const total = state.questions.length;

  const tileState = (index: number): AnswerTileState => {
    if (!answered) {
      return 'idle';
    }
    if (index === question.correctIndex) {
      return 'correct';
    }
    return index === answered.selectedIndex ? 'wrong' : 'dimmed';
  };

  return (
    <View style={styles.game}>
      <View style={styles.topBar}>
        <IconButton
          icon={X}
          label="Quit quiz"
          onPress={onQuit}
          color={colors.stageText}
          background={colors.stageRaised}
          testID="quiz-quit"
        />
        <View style={styles.progress}>
          <AppText variant="label" color={colors.stageMuted} testID="quiz-progress">
            Question {state.currentIndex + 1} of {total}
          </AppText>
          <View style={styles.segments}>
            {state.questions.map((q, i) => (
              <View
                key={q.id}
                style={[
                  styles.segment,
                  i < state.answers.length && styles.segmentDone,
                  i === state.currentIndex && styles.segmentCurrent,
                ]}
              />
            ))}
          </View>
        </View>
        <View style={styles.scorePill} accessibilityLabel={`Score ${state.totalScore}`}>
          <AppText color={colors.ink} style={styles.scoreText} testID="quiz-score">
            {formatScore(state.totalScore)}
          </AppText>
        </View>
      </View>

      <TimerBar
        remainingMs={
          answered ? Math.max(0, state.timeLimitMs - answered.responseTimeMs) : game.remainingMs
        }
        totalMs={state.timeLimitMs}
      />

      <View style={styles.questionCard}>
        <AppText variant="label" color={colors.inkMuted} align="center">
          {promptLabel(question)}
        </AppText>
        <AppText
          align="center"
          numberOfLines={3}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          accessibilityRole="header"
          testID="quiz-prompt"
          style={[
            styles.prompt,
            { fontSize: promptSize(question.prompt), lineHeight: promptSize(question.prompt) * 1.25 },
          ]}
        >
          {question.prompt}
        </AppText>
        {question.partOfSpeech ? (
          <AppText
            variant="caption"
            color={colors.inkMuted}
            align="center"
            testID="quiz-prompt-pos"
          >
            {question.partOfSpeech}
          </AppText>
        ) : null}
      </View>

      <View style={styles.grid}>
        {[0, 2].map(row => (
          <View key={row} style={styles.gridRow}>
            {[row, row + 1].map(index => (
              <AnswerTile
                key={`${question.id}-${index}`}
                index={index}
                text={question.options[index]}
                state={tileState(index)}
                disabled={state.phase !== 'question'}
                onPress={game.answer}
              />
            ))}
          </View>
        ))}
      </View>

      <View style={styles.footer}>
        {answered ? (
          <FeedbackBanner key={answered.questionId} answer={answered} />
        ) : (
          <Button
            label="Pause"
            icon={Pause}
            variant="stageGhost"
            compact
            onPress={game.pause}
            style={styles.pauseButton}
            testID="quiz-pause"
          />
        )}
      </View>

      {state.phase === 'paused' ? (
        <View style={styles.overlay} testID="quiz-paused">
          <View style={styles.overlayCard}>
            <AppText variant="title" align="center">
              Paused
            </AppText>
            <AppText color={colors.inkMuted} align="center">
              Your timer is frozen at {Math.ceil(game.remainingMs / 1000)}s. Resume when you're
              ready.
            </AppText>
            <Button label="Resume" icon={Play} onPress={game.resume} testID="quiz-resume" />
            <Button label="Quit quiz" variant="ghost" onPress={onQuit} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function QuizPlayScreen({ navigation, route }: RootScreenProps<'QuizPlay'>) {
  const { vocabulary, quizHistory } = useServices();
  const { mode, questionCount, source = ALL_WORDS } = route.params;
  const [setup, setSetup] = useState<SetupState>({ status: 'loading' });
  const [finishing, setFinishing] = useState(false);
  const [outcome, setOutcome] = useState<{
    result: QuizResult;
    saved: boolean;
    source: QuizSource;
  } | null>(null);

  useEffect(() => {
    let active = true;
    loadQuizPool(source, vocabulary, quizHistory)
      .then(({ items, targetIds }) => {
        if (!active) {
          return;
        }
        const generated = generateQuiz(items, {
          ...DEFAULT_QUIZ_CONFIG,
          mode,
          questionCount,
          targetIds,
        });
        setSetup(
          generated.ok && generated.questions.length > 0
            ? { status: 'ready', questions: generated.questions }
            : { status: 'insufficient', nothingToAsk: targetIds?.length === 0 },
        );
      })
      .catch(() => active && setSetup({ status: 'error' }));
    return () => {
      active = false;
    };
    // The source is read once per visit; params don't change while mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vocabulary, quizHistory, mode, questionCount]);

  // Confirm before abandoning a quiz in progress (back button, gestures, quit).
  usePreventRemove(setup.status === 'ready' && !finishing, ({ data }) => {
    Alert.alert('Quit this quiz?', "Your progress in this round won't be saved.", [
      { text: 'Keep playing', style: 'cancel' },
      { text: 'Quit', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]);
  });

  const onFinished = useCallback(
    async (result: QuizResult) => {
      setFinishing(true);
      let saved = true;
      try {
        await quizHistory.saveResult(result);
      } catch {
        saved = false;
      }
      setOutcome({ result, saved, source });
    },
    [quizHistory, source],
  );

  // Navigate only after the render that lifted the leave-confirmation guard.
  useEffect(() => {
    if (outcome) {
      navigation.replace('QuizResults', outcome);
    }
  }, [outcome, navigation]);

  const body = useMemo(() => {
    switch (setup.status) {
      case 'loading':
        return (
          <View style={styles.center} testID="quiz-loading">
            <ActivityIndicator size="large" color={colors.highlight} />
            <AppText color={colors.stageMuted}>Shuffling your words…</AppText>
          </View>
        );
      case 'ready':
        return (
          <QuizGame
            mode={mode}
            questions={setup.questions}
            onFinished={onFinished}
            onQuit={() => navigation.goBack()}
          />
        );
      default: {
        const message =
          setup.status === 'error'
            ? 'Your words could not be loaded. Please try again.'
            : setup.nothingToAsk
            ? source.kind === 'missed'
              ? 'You have no missed words right now. Nice work!'
              : 'None of the words you picked are in your library any more.'
            : source.kind === 'all'
            ? 'You need at least 4 words with different meanings to play.'
            : 'Your library needs at least 4 words with different meanings to make choices for these words.';
        return (
          <View style={styles.centerCard} testID="quiz-unavailable">
            <EmptyState
              icon={SearchX}
              title={
                setup.status === 'error'
                  ? "Couldn't start the quiz"
                  : setup.nothingToAsk
                  ? 'Nothing to practise'
                  : 'Not enough words'
              }
              message={message}
              action={<Button label="Back" onPress={() => navigation.goBack()} />}
            />
          </View>
        );
      }
    }
  }, [setup, mode, onFinished, navigation, source]);

  return (
    <Screen background={colors.stage} dark testID="quiz-play-screen">
      {finishing ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.highlight} />
        </View>
      ) : (
        body
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  game: {
    flex: 1,
    gap: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  progress: {
    flex: 1,
    gap: spacing.xs + 2,
  },
  segments: {
    flexDirection: 'row',
    gap: 3,
  },
  segment: {
    flex: 1,
    height: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.stageRaised,
  },
  segmentDone: {
    backgroundColor: colors.stageMuted,
  },
  segmentCurrent: {
    backgroundColor: colors.highlight,
  },
  scorePill: {
    minWidth: 64,
    height: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.highlight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreText: {
    fontFamily: fonts.extrabold,
    fontSize: 16,
    lineHeight: 20,
  },
  questionCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg,
    gap: spacing.xs,
    minHeight: 120,
    justifyContent: 'center',
  },
  prompt: {
    fontFamily: fonts.extrabold,
    color: colors.ink,
  },
  grid: {
    flex: 1,
    gap: spacing.md,
    minHeight: 220,
    maxHeight: 520,
  },
  gridRow: {
    flex: 1,
    flexDirection: 'row',
    gap: spacing.md,
  },
  footer: {
    minHeight: 72,
    justifyContent: 'center',
  },
  pauseButton: {
    alignSelf: 'center',
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.scrim,
    justifyContent: 'center',
    marginHorizontal: -spacing.xl,
    paddingHorizontal: spacing.xl,
  },
  overlayCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.xxl,
    gap: spacing.md,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
  },
  centerCard: {
    flex: 1,
    justifyContent: 'center',
    backgroundColor: colors.paper,
    borderRadius: radii.lg,
    marginVertical: spacing.xxl,
  },
});
