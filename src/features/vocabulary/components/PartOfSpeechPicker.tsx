import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, spacing } from '../../../app/theme/tokens';
import { AppText } from '../../../shared/components/AppText';
import { Chip } from '../../../shared/components/Chip';
import {
  PARTS_OF_SPEECH,
  PartOfSpeech,
  UNCLASSIFIED_LABEL,
} from '../../../domain/vocabulary/partOfSpeech';

export interface PartOfSpeechPickerProps {
  value: PartOfSpeech | null;
  /** Tapping the selected word class again clears it (null). */
  onChange: (value: PartOfSpeech | null) => void;
  /** Chips are `${testIDPrefix}-${pos}`; the caption is `${testIDPrefix}-current`. */
  testIDPrefix?: string;
  showLabel?: boolean;
}

/** Optional word class for an entry; leaving it empty is fine. */
export function PartOfSpeechPicker({
  value,
  onChange,
  testIDPrefix = 'pos-chip',
  showLabel = true,
}: PartOfSpeechPickerProps) {
  return (
    <View style={styles.wrap}>
      {showLabel ? (
        <AppText variant="label" color={colors.inkMuted}>
          Part of speech (optional)
        </AppText>
      ) : null}
      <View style={styles.chips} accessibilityRole="radiogroup">
        {PARTS_OF_SPEECH.map(pos => (
          <Chip
            key={pos}
            label={pos}
            dense
            selected={value === pos}
            onPress={() => onChange(value === pos ? null : pos)}
            testID={`${testIDPrefix}-${pos}`}
          />
        ))}
      </View>
      <AppText variant="caption" color={colors.inkMuted} testID={`${testIDPrefix}-current`}>
        {value ? 'Tap it again to clear.' : `${UNCLASSIFIED_LABEL}.`}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
