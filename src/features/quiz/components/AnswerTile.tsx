import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Check, X } from 'lucide-react-native';
import { answerColors, answerLetters, colors, fonts, radii, spacing } from '../../../app/theme/tokens';
import { AppText } from '../../../shared/components/AppText';
import { PressableScale } from '../../../shared/components/PressableScale';

export type AnswerTileState = 'idle' | 'correct' | 'wrong' | 'dimmed';

export interface AnswerTileProps {
  index: number;
  text: string;
  state: AnswerTileState;
  disabled: boolean;
  onPress: (index: number) => void;
}

function fontSizeFor(text: string): number {
  if (text.length <= 14) {
    return 20;
  }
  if (text.length <= 28) {
    return 17;
  }
  return 15;
}

export function AnswerTile({ index, text, state, disabled, onPress }: AnswerTileProps) {
  const letter = answerLetters[index];
  const outcomeLabel = state === 'correct' ? ', correct answer' : state === 'wrong' ? ', your answer, incorrect' : '';
  return (
    <PressableScale
      testID={`answer-${index}`}
      accessibilityRole="button"
      accessibilityLabel={`${letter}: ${text}${outcomeLabel}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onPress(index)}
      pressedScale={0.95}
      style={[
        styles.tile,
        { backgroundColor: answerColors[index] },
        state === 'dimmed' && styles.dimmed,
        (state === 'correct' || state === 'wrong') && styles.highlighted,
      ]}
    >
      <View style={styles.topRow}>
        <View style={styles.badge}>
          <AppText variant="label" color={colors.white}>
            {letter}
          </AppText>
        </View>
        {state === 'correct' ? (
          <View style={[styles.result, styles.resultCorrect]} testID={`answer-${index}-correct`}>
            <Check size={18} color={colors.success} strokeWidth={3.2} />
          </View>
        ) : state === 'wrong' ? (
          <View style={[styles.result, styles.resultWrong]} testID={`answer-${index}-wrong`}>
            <X size={18} color={colors.danger} strokeWidth={3.2} />
          </View>
        ) : null}
      </View>
      <View style={styles.textWrap}>
        <AppText
          color={colors.white}
          align="center"
          numberOfLines={4}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          style={[styles.text, { fontSize: fontSizeFor(text), lineHeight: fontSizeFor(text) * 1.25 }]}
        >
          {text}
        </AppText>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 3,
    borderColor: 'transparent',
  },
  dimmed: {
    opacity: 0.3,
  },
  highlighted: {
    borderColor: colors.white,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badge: {
    width: 28,
    height: 28,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  result: {
    width: 28,
    height: 28,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  resultCorrect: {
    borderWidth: 2,
    borderColor: colors.successSoft,
  },
  resultWrong: {
    borderWidth: 2,
    borderColor: colors.dangerSoft,
  },
  textWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
    paddingBottom: spacing.sm,
  },
  text: {
    fontFamily: fonts.bold,
  },
});
