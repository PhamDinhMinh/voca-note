import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, fonts, radii, spacing } from '../../../app/theme/tokens';
import type { QuizSessionSummary } from '../../../data/repositories/QuizHistoryRepository';
import { accuracyPercent } from '../../../domain/scoring/scoring';
import { AppText } from '../../../shared/components/AppText';
import { formatSessionDate, MODE_LABELS } from '../resultSummary';

export function RecentResults({ sessions }: { sessions: QuizSessionSummary[] }) {
  if (sessions.length === 0) {
    return null;
  }
  return (
    <View style={styles.section} testID="recent-results">
      <AppText variant="heading">Recent results</AppText>
      <View style={styles.card}>
        {sessions.map((session, index) => (
          <View
            key={session.id}
            style={[styles.row, index > 0 && styles.rowBorder]}
            accessible
            accessibilityLabel={`${formatSessionDate(session.completedAt)}, ${MODE_LABELS[session.mode]}, ${session.totalScore} points, ${session.correctCount} of ${session.questionCount} correct`}
          >
            <View style={styles.flex}>
              <AppText variant="label">{MODE_LABELS[session.mode]}</AppText>
              <AppText variant="caption" color={colors.inkMuted}>
                {formatSessionDate(session.completedAt)} · {session.correctCount}/
                {session.questionCount} correct ·{' '}
                {accuracyPercent(session.correctCount, session.questionCount)}%
              </AppText>
            </View>
            <AppText style={styles.score}>{session.totalScore.toLocaleString('en-US')}</AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.md,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  flex: {
    flex: 1,
  },
  score: {
    fontFamily: fonts.extrabold,
    fontSize: 18,
    lineHeight: 24,
    color: colors.brand,
  },
});
