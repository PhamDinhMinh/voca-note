import React from 'react';
import { StatusBar, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Edge, SafeAreaView } from 'react-native-safe-area-context';
import { colors, spacing } from '../../app/theme/tokens';

export interface ScreenProps {
  children: React.ReactNode;
  background?: string;
  dark?: boolean;
  edges?: Edge[];
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Safe-area aware screen container with the app's side gutter. */
export function Screen({
  children,
  background = colors.paper,
  dark = false,
  edges = ['top', 'bottom', 'left', 'right'],
  style,
  testID,
}: ScreenProps) {
  return (
    <SafeAreaView
      testID={testID}
      edges={edges}
      style={[styles.safe, { backgroundColor: background }]}
    >
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <View style={[styles.content, style]}>{children}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: spacing.xl,
  },
});
