import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { colors, radii, spacing } from '../../../app/theme/tokens';
import { AppText } from '../../../shared/components/AppText';
import { PressableScale } from '../../../shared/components/PressableScale';
import type { Vocabulary } from '../../../domain/vocabulary/types';
import { partOfSpeechLabel } from '../../../domain/vocabulary/partOfSpeech';

export interface WordRowProps {
  item: Vocabulary;
  onPress: (item: Vocabulary) => void;
}

export const WordRow = React.memo(function WordRowItem({ item, onPress }: WordRowProps) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${item.word}, ${partOfSpeechLabel(item.partOfSpeech)}, ${item.meaning}`}
      accessibilityHint="Opens the word to edit or delete it"
      onPress={() => onPress(item)}
      pressedScale={0.98}
      style={styles.card}
      testID={`word-row-${item.id}`}
    >
      <View style={styles.texts}>
        <View style={styles.titleLine}>
          <AppText variant="heading" numberOfLines={1} style={styles.word}>
            {item.word}
          </AppText>
          {item.phonetic ? (
            <AppText variant="caption" color={colors.inkFaint} numberOfLines={1} style={styles.phonetic}>
              {item.phonetic}
            </AppText>
          ) : null}
        </View>
        <AppText
          variant="caption"
          color={item.partOfSpeech ? colors.brand : colors.inkFaint}
          testID={`word-row-pos-${item.id}`}
        >
          {partOfSpeechLabel(item.partOfSpeech)}
        </AppText>
        <AppText color={colors.inkMuted} numberOfLines={2}>
          {item.meaning}
        </AppText>
      </View>
      <ChevronRight size={20} color={colors.inkFaint} />
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: spacing.md + 2,
    paddingHorizontal: spacing.lg,
  },
  texts: {
    flex: 1,
    gap: spacing.xxs,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm,
  },
  word: {
    flexShrink: 1,
  },
  phonetic: {
    flexShrink: 1,
  },
});
