import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, fonts, radii, spacing } from '../../../app/theme/tokens';
import { AppText } from '../../../shared/components/AppText';

export interface TimerBarProps {
  remainingMs: number;
  totalMs: number;
}

export function TimerBar({ remainingMs, totalMs }: TimerBarProps) {
  const fraction = totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;
  const seconds = Math.ceil(remainingMs / 1000);
  const urgent = seconds <= 5;
  const fill = urgent ? '#FF6B6B' : colors.highlight;
  return (
    <View
      style={styles.row}
      accessibilityRole="timer"
      accessibilityLabel={`${seconds} seconds left`}
      testID="quiz-timer"
    >
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${fraction * 100}%`, backgroundColor: fill }]} />
      </View>
      <View style={[styles.bubble, { borderColor: fill }]}>
        <AppText color={colors.stageText} style={styles.seconds} testID="quiz-seconds">
          {seconds}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  track: {
    flex: 1,
    height: 10,
    borderRadius: radii.pill,
    backgroundColor: colors.stageRaised,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: radii.pill,
  },
  bubble: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.stageRaised,
  },
  seconds: {
    fontFamily: fonts.extrabold,
    fontSize: 17,
    lineHeight: 22,
  },
});
