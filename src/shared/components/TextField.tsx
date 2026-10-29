import React, { useState } from 'react';
import { StyleSheet, TextInput, TextInputProps, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { colors, fonts, radii, spacing } from '../../app/theme/tokens';
import { AppText } from './AppText';

export interface TextFieldProps extends TextInputProps {
  label?: string;
  error?: string | null;
  hint?: string;
  icon?: LucideIcon;
  trailing?: React.ReactNode;
  ref?: React.Ref<React.ComponentRef<typeof TextInput>>;
}

export function TextField({
  label,
  error,
  hint,
  icon: Icon,
  trailing,
  style,
  onFocus,
  onBlur,
  multiline,
  ref,
  ...rest
}: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  const borderColor = error ? colors.danger : focused ? colors.brand : colors.line;

  return (
    <View style={styles.wrapper}>
      {label ? (
        <AppText variant="label" color={colors.inkMuted}>
          {label}
        </AppText>
      ) : null}
      <View style={[styles.box, multiline && styles.boxMultiline, { borderColor }]}>
        {Icon ? <Icon size={20} color={colors.inkMuted} /> : null}
        <TextInput
          ref={ref}
          accessibilityLabel={label ?? rest.placeholder}
          placeholderTextColor={colors.inkFaint}
          selectionColor={colors.brand}
          maxFontSizeMultiplier={1.4}
          multiline={multiline}
          {...rest}
          onFocus={e => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={e => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[styles.input, multiline && styles.inputMultiline, style]}
        />
        {trailing}
      </View>
      {error ? (
        <AppText variant="caption" color={colors.danger} accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="caption" color={colors.inkMuted}>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: spacing.sm,
  },
  box: {
    minHeight: 54,
    borderRadius: radii.md,
    borderWidth: 1.5,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  boxMultiline: {
    alignItems: 'flex-start',
    paddingVertical: spacing.sm,
  },
  input: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 17,
    color: colors.ink,
    paddingVertical: spacing.md,
  },
  inputMultiline: {
    minHeight: 72,
    textAlignVertical: 'top',
  },
});
