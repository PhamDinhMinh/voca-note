import React from 'react';
import { StyleSheet } from 'react-native';
import { Check } from 'lucide-react-native';
import { colors, radii, spacing } from '../../app/theme/tokens';
import { AppText } from './AppText';
import { PressableScale } from './PressableScale';

export interface ChipProps {
  label: string;
  selected?: boolean;
  /** Narrower padding, for long rows of chips on small screens; height stays touchable. */
  dense?: boolean;
  onPress: () => void;
  testID?: string;
}

export function Chip({ label, selected = false, dense = false, onPress, testID }: ChipProps) {
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.chip, dense && styles.dense, selected ? styles.selected : styles.idle]}
    >
      {selected ? <Check size={16} color={colors.white} strokeWidth={3} /> : null}
      <AppText variant="label" color={selected ? colors.white : colors.ink}>
        {label}
      </AppText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  dense: {
    paddingHorizontal: spacing.md,
    gap: spacing.xs,
  },
  idle: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
  },
  selected: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
});
