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
}

/** Optional word class for an entry; leaving it empty is fine. */
export function PartOfSpeechPicker({ value, onChange }: PartOfSpeechPickerProps) {
  return (
    <View style={styles.wrap}>
      <AppText variant="label" color={colors.inkMuted}>
        Part of speech (optional)
      </AppText>
      <View style={styles.chips} accessibilityRole="radiogroup">
        {PARTS_OF_SPEECH.map(pos => (
          <Chip
            key={pos}
            label={pos}
            selected={value === pos}
            onPress={() => onChange(value === pos ? null : pos)}
            testID={`pos-chip-${pos}`}
          />
        ))}
      </View>
      <AppText variant="caption" color={colors.inkMuted} testID="pos-current">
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
