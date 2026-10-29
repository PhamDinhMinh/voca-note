import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { colors, radii, spacing } from '../../app/theme/tokens';
import { AppText } from './AppText';

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  message: string;
  action?: React.ReactNode;
  testID?: string;
}

export function EmptyState({ icon: Icon, title, message, action, testID }: EmptyStateProps) {
  return (
    <View style={styles.container} testID={testID}>
      <View style={styles.iconWrap}>
        <Icon size={34} color={colors.brand} strokeWidth={2.2} />
      </View>
      <View style={styles.texts}>
        <View style={styles.highlightWrap}>
          <View style={styles.highlight} />
          <AppText variant="heading" align="center">
            {title}
          </AppText>
        </View>
        <AppText color={colors.inkMuted} align="center">
          {message}
        </AppText>
      </View>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xl,
    paddingVertical: spacing.xxxl,
    paddingHorizontal: spacing.lg,
  },
  iconWrap: {
    width: 76,
    height: 76,
    borderRadius: radii.lg,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '-4deg' }],
  },
  texts: {
    gap: spacing.sm,
    alignItems: 'center',
  },
  highlightWrap: {
    alignSelf: 'center',
  },
  highlight: {
    position: 'absolute',
    left: -4,
    right: -4,
    bottom: 2,
    height: 10,
    borderRadius: 3,
    backgroundColor: colors.highlight,
  },
});
