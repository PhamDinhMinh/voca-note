import React from 'react';
import { ActivityIndicator, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { colors, radii, spacing } from '../../app/theme/tokens';
import { AppText } from './AppText';
import { PressableScale } from './PressableScale';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'stageGhost';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  icon?: LucideIcon;
  disabled?: boolean;
  loading?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
  testID?: string;
}

const variantStyles: Record<
  ButtonVariant,
  { background: string; foreground: string; border?: string }
> = {
  primary: { background: colors.brand, foreground: colors.white },
  secondary: { background: colors.surface, foreground: colors.brand, border: colors.line },
  danger: { background: colors.dangerSoft, foreground: colors.danger },
  ghost: { background: 'transparent', foreground: colors.brand },
  stageGhost: { background: 'transparent', foreground: colors.stageText },
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon: Icon,
  disabled = false,
  loading = false,
  compact = false,
  style,
  accessibilityHint,
  testID,
}: ButtonProps) {
  const palette = variantStyles[variant];
  const inactive = disabled || loading;

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={[
        styles.base,
        compact && styles.compact,
        { backgroundColor: palette.background, borderColor: palette.border ?? 'transparent' },
        disabled && styles.disabled,
        style,
      ]}
    >
      <View style={styles.content}>
        {loading ? (
          <ActivityIndicator color={palette.foreground} />
        ) : Icon ? (
          <Icon size={compact ? 18 : 20} color={palette.foreground} strokeWidth={2.4} />
        ) : null}
        <AppText variant="button" color={palette.foreground} numberOfLines={1}>
          {label}
        </AppText>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 56,
    borderRadius: radii.md,
    borderWidth: 2,
    paddingHorizontal: spacing.xl,
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.45,
  },
  compact: {
    minHeight: 48,
    paddingHorizontal: spacing.lg,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
});
