import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { BookOpenCheck, House, RotateCcw, Trophy } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RootScreenProps } from '../../../app/navigation/types';
import { colors, fonts, radii, spacing } from '../../../app/theme/tokens';
import { AppText } from '../../../shared/components/AppText';
import { Banner } from '../../../shared/components/Banner';
import { Button } from '../../../shared/components/Button';
import { Screen } from '../../../shared/components/Screen';
import { ScoreCountUp } from '../components/ScoreCountUp';
import { MODE_LABELS, summarize, wordPair } from '../resultSummary';

const PREVIEW_COUNT = 3;

function Stat({ label, value, color, testID }: { label: string; value: string; color: string; testID: string }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${label}: ${value}`} testID={testID}>
      <AppText style={[styles.statValue, { color }]}>{value}</AppText>
      <AppText variant="caption" color={colors.inkMuted}>
        {label}
      </AppText>
    </View>
  );
}

export function QuizResultsScreen({ navigation, route }: RootScreenProps<'QuizResults'>) {
  const { result, saved, source } = route.params;
  const insets = useSafeAreaInsets();
  const summary = useMemo(() => summarize(result), [result]);

  return (
    <Screen edges={['top', 'left', 'right']} testID="quiz-results-screen">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <View style={styles.trophy}>
            <Trophy size={30} color={colors.ink} strokeWidth={2.4} />
          </View>
          <AppText variant="title" color={colors.stageText} align="center" accessibilityRole="header">
            {summary.headline}
          </AppText>
          <ScoreCountUp value={result.totalScore} color={colors.highlight} style={styles.score} />
          <AppText variant="caption" color={colors.stageMuted} align="center">
            points · {MODE_LABELS[result.mode]}
          </AppText>
        </View>

        <View style={styles.stats}>
          <Stat label="Correct" value={String(summary.correct)} color={colors.success} testID="results-correct" />
          <View style={styles.divider} />
          <Stat label="Incorrect" value={String(summary.incorrect)} color={colors.danger} testID="results-incorrect" />
          <View style={styles.divider} />
          <Stat label="Accuracy" value={`${summary.accuracy}%`} color={colors.brand} testID="results-accuracy" />
        </View>

        {!saved ? (
          <Banner
            tone="warning"
            testID="results-not-saved"
            message="This result couldn't be saved to your history, but your words are safe."
          />
        ) : null}

        {summary.missed.length > 0 ? (
          <View style={styles.section}>
            <AppText variant="heading">Words to review</AppText>
            {summary.missed.slice(0, PREVIEW_COUNT).map(answer => {
              const pair = wordPair(answer);
              return (
                <View key={answer.questionId} style={styles.missedRow}>
                  <AppText variant="bodyStrong" numberOfLines={1} style={styles.missedWord}>
                    {pair.word}
                  </AppText>
                  <AppText color={colors.inkMuted} numberOfLines={1} style={styles.missedMeaning}>
                    {pair.meaning}
                  </AppText>
                </View>
              );
            })}
            {summary.missed.length > PREVIEW_COUNT ? (
              <AppText variant="caption" color={colors.inkMuted}>
                +{summary.missed.length - PREVIEW_COUNT} more
              </AppText>
            ) : null}
          </View>
        ) : (
          <Banner
            tone="success"
            testID="results-perfect"
            message="You got every word right. Nothing to review this time."
          />
        )}
      </ScrollView>

      <View style={[styles.actions, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
        {summary.missed.length > 0 ? (
          <Button
            label="Review incorrect words"
            icon={BookOpenCheck}
            variant="secondary"
            onPress={() => navigation.navigate('Review', { answers: summary.missed })}
            testID="results-review"
          />
        ) : null}
        <View style={styles.row}>
          <Button
            label="Home"
            icon={House}
            variant="ghost"
            onPress={() => navigation.popToTop()}
            style={styles.flex}
            testID="results-home"
          />
          <Button
            label="Play again"
            icon={RotateCcw}
            onPress={() =>
              navigation.replace('QuizPlay', {
                mode: result.mode,
                questionCount: result.questionCount,
                source,
              })
            }
            style={styles.flex}
            testID="results-play-again"
          />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  hero: {
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.stage,
    borderRadius: radii.lg,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
  },
  trophy: {
    width: 56,
    height: 56,
    borderRadius: radii.pill,
    backgroundColor: colors.highlight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  score: {
    fontSize: 48,
    lineHeight: 58,
  },
  stats: {
    flexDirection: 'row',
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
  statValue: {
    fontFamily: fonts.extrabold,
    fontSize: 26,
    lineHeight: 32,
  },
  divider: {
    width: 1,
    backgroundColor: colors.line,
  },
  section: {
    gap: spacing.sm,
  },
  missedRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderLeftWidth: 4,
    borderLeftColor: colors.danger,
  },
  missedWord: {
    flexShrink: 1,
  },
  missedMeaning: {
    flex: 1,
    textAlign: 'right',
  },
  actions: {
    gap: spacing.sm,
    paddingTop: spacing.md,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  flex: {
    flex: 1,
  },
});
