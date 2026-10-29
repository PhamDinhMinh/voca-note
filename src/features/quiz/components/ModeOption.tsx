import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { colors, radii, spacing } from '../../../app/theme/tokens';
import { AppText } from '../../../shared/components/AppText';
import { PressableScale } from '../../../shared/components/PressableScale';

export interface ModeOptionProps {
  title: string;
  description: string;
  icon: LucideIcon;
  selected: boolean;
  onPress: () => void;
  testID?: string;
}

export function ModeOption({ title, description, icon: Icon, selected, onPress, testID }: ModeOptionProps) {
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${title}. ${description}`}
      onPress={onPress}
      pressedScale={0.98}
      style={[styles.card, selected && styles.cardSelected]}
    >
      <View style={[styles.icon, selected && styles.iconSelected]}>
        <Icon size={22} color={selected ? colors.white : colors.brand} strokeWidth={2.4} />
      </View>
      <View style={styles.texts}>
        <AppText variant="bodyStrong">{title}</AppText>
        <AppText variant="caption" color={colors.inkMuted}>
          {description}
        </AppText>
      </View>
      <View style={[styles.radio, selected && styles.radioSelected]}>
        {selected ? <View style={styles.radioDot} /> : null}
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  cardSelected: {
    borderColor: colors.brand,
    backgroundColor: colors.brandSoft,
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.brandSoft,
  },
  iconSelected: {
    backgroundColor: colors.brand,
  },
  texts: {
    flex: 1,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: radii.pill,
    borderWidth: 2,
    borderColor: colors.inkFaint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioSelected: {
    borderColor: colors.brand,
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: radii.pill,
    backgroundColor: colors.brand,
  },
});
