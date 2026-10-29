import React from 'react';
import { StyleSheet } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { colors, radii, touchTarget } from '../../app/theme/tokens';
import { PressableScale } from './PressableScale';

export interface IconButtonProps {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  color?: string;
  background?: string;
  testID?: string;
}

export function IconButton({
  icon: Icon,
  label,
  onPress,
  color = colors.ink,
  background = colors.surface,
  testID,
}: IconButtonProps) {
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      pressedScale={0.92}
      style={[styles.button, { backgroundColor: background }]}
    >
      <Icon size={22} color={color} strokeWidth={2.4} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
