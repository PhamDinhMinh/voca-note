import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AlertTriangle, CheckCircle2, Info, WifiOff, LucideIcon } from 'lucide-react-native';
import { colors, radii, spacing } from '../../app/theme/tokens';
import { AppText } from './AppText';

export type BannerTone = 'info' | 'success' | 'warning' | 'error' | 'offline';

const tones: Record<BannerTone, { background: string; foreground: string; icon: LucideIcon }> = {
  info: { background: colors.brandSoft, foreground: colors.brand, icon: Info },
  success: { background: colors.successSoft, foreground: colors.success, icon: CheckCircle2 },
  warning: { background: colors.warningSoft, foreground: colors.warning, icon: AlertTriangle },
  error: { background: colors.dangerSoft, foreground: colors.danger, icon: AlertTriangle },
  offline: { background: colors.warningSoft, foreground: colors.warning, icon: WifiOff },
};

export interface BannerProps {
  tone: BannerTone;
  title?: string;
  message: string;
  action?: React.ReactNode;
  testID?: string;
}

export function Banner({ tone, title, message, action, testID }: BannerProps) {
  const palette = tones[tone];
  const Icon = palette.icon;
  return (
    <View
      testID={testID}
      accessibilityRole={tone === 'error' ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
      style={[styles.banner, { backgroundColor: palette.background }]}
    >
      <Icon size={20} color={palette.foreground} strokeWidth={2.4} />
      <View style={styles.texts}>
        {title ? (
          <AppText variant="bodyStrong" color={palette.foreground}>
            {title}
          </AppText>
        ) : null}
        <AppText variant="caption" color={colors.ink}>
          {message}
        </AppText>
        {action}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radii.md,
    alignItems: 'flex-start',
  },
  texts: {
    flex: 1,
    gap: spacing.xs,
  },
});
