import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';
import { CheckCircle2, Clock3, XCircle } from 'lucide-react-native';
import { colors, fonts, radii, spacing } from '../../../app/theme/tokens';
import { AppText } from '../../../shared/components/AppText';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import type { QuizAnswer } from '../../../domain/quiz/types';

const COPY = {
  correct: { title: 'Correct!', icon: CheckCircle2, color: colors.success },
  incorrect: { title: 'Not quite', icon: XCircle, color: colors.danger },
  timeout: { title: "Time's up", icon: Clock3, color: colors.warning },
} as const;

export function FeedbackBanner({ answer }: { answer: QuizAnswer }) {
  const reducedMotion = useReducedMotion();
  const enter = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const copy = COPY[answer.outcome];
  const Icon = copy.icon;
  const detail =
    answer.outcome === 'correct' ? `+${answer.points} points` : `Answer: ${answer.correctAnswer}`;

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(`${copy.title} ${detail}`);
    if (reducedMotion) {
      enter.setValue(1);
      return;
    }
    Animated.spring(enter, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 8 }).start();
  }, [copy.title, detail, enter, reducedMotion]);

  return (
    <Animated.View
      testID={`feedback-${answer.outcome}`}
      style={[
        styles.banner,
        {
          opacity: enter,
          transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
        },
      ]}
    >
      <Icon size={26} color={copy.color} strokeWidth={2.6} />
      <View style={styles.texts}>
        <AppText variant="heading" color={copy.color}>
          {copy.title}
        </AppText>
        <AppText
          color={colors.ink}
          numberOfLines={2}
          style={answer.outcome === 'correct' ? styles.points : undefined}
        >
          {detail}
        </AppText>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  texts: {
    flex: 1,
  },
  points: {
    fontFamily: fonts.bold,
  },
});
