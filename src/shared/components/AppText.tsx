import React from 'react';
import { StyleSheet, Text, TextProps } from 'react-native';
import { colors, typography, TypographyVariant } from '../../app/theme/tokens';

export interface AppTextProps extends TextProps {
  variant?: TypographyVariant;
  color?: string;
  align?: 'left' | 'center' | 'right';
}

export function AppText({
  variant = 'body',
  color = colors.ink,
  align,
  style,
  ...rest
}: AppTextProps) {
  return (
    <Text
      maxFontSizeMultiplier={1.4}
      {...rest}
      style={[
        typography[variant],
        styles.base,
        { color },
        align ? { textAlign: align } : null,
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  base: {
    // Bundled font files already encode weight; avoid Android synthetic bold.
    fontWeight: 'normal',
  },
});
