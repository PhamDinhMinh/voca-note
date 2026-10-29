import React from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing } from '../../app/theme/tokens';

export interface FormLayoutProps {
  header: React.ReactNode;
  children: React.ReactNode;
  /** Actions pinned to the bottom, kept above the keyboard. */
  footer?: React.ReactNode;
}

/** Scrollable form body with a footer that stays reachable when typing. */
export function FormLayout({ header, children, footer }: FormLayoutProps) {
  const insets = useSafeAreaInsets();
  return (
    // The view sits below the status bar inset; tell it so the footer clears the keyboard.
    <KeyboardAvoidingView
      style={styles.flex}
      behavior="padding"
      keyboardVerticalOffset={insets.top}
    >
      {header}
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    gap: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  footer: {
    gap: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    backgroundColor: colors.paper,
  },
});
