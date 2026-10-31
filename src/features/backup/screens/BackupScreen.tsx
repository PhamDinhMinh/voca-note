import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  Share,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
  Check,
  CloudDownload,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Share2,
} from 'lucide-react-native';
import type { RootScreenProps } from '../../../app/navigation/types';
import { useServices } from '../../../app/services';
import { colors, fonts, radii, spacing } from '../../../app/theme/tokens';
import type { BackupService, BackupStatus } from '../../../data/sync/CloudBackup';
import { isWellFormedRecoveryCode } from '../../../domain/backup/recoveryCode';
import { AppText } from '../../../shared/components/AppText';
import { Banner } from '../../../shared/components/Banner';
import { Button } from '../../../shared/components/Button';
import { IconButton } from '../../../shared/components/IconButton';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import { TextField } from '../../../shared/components/TextField';

type Notice = { tone: 'success' | 'error' | 'warning'; title: string; message: string };

const OFFLINE_NOTICE: Notice = {
  tone: 'error',
  title: "Couldn't reach the backup server",
  message: 'Your words are safe on this device. Check your connection and try again.',
};

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

/** Only a server-confirmed backup counts as "backed up". */
function describeSync({ lastSyncedAt, pendingChanges }: BackupStatus) {
  if (pendingChanges > 0) {
    return `${plural(pendingChanges, 'change', 'changes')} waiting to back up`;
  }
  return lastSyncedAt
    ? `All changes backed up · ${new Date(lastSyncedAt).toLocaleString()}`
    : 'Not backed up yet';
}

/** Hides all but the last group, so the code is not on screen by default. */
function maskCode(code: string) {
  return code.replace(/[0-9A-Z]/g, '•').slice(0, -4) + code.slice(-4);
}

export function BackupScreen({ navigation }: RootScreenProps<'Backup'>) {
  const { backup } = useServices();
  return (
    <Screen edges={['top', 'left', 'right', 'bottom']} testID="backup-screen">
      <ScreenHeader title="Backup & restore" onBack={() => navigation.goBack()} />
      {backup ? (
        <BackupPanel backup={backup} />
      ) : (
        <Banner
          tone="info"
          title="Cloud backup is off"
          message="This build has no backup server configured, so your words stay on this device only."
          testID="backup-off"
        />
      )}
    </Screen>
  );
}

/** Below this width (in dp, after font scaling) two buttons side by side truncate their labels. */
const NARROW_FOR_TWO_BUTTONS = 340;

function BackupPanel({ backup }: { backup: BackupService }) {
  const { width, fontScale } = useWindowDimensions();
  const stackCodeActions = width / fontScale < NARROW_FOR_TWO_BUTTONS;
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [busy, setBusy] = useState<'sync' | 'restore' | 'code' | 'start' | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [revealed, setRevealed] = useState(false);

  const refresh = useCallback(() => {
    let active = true;
    backup
      .getStatus()
      .then(next => active && setStatus(next))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [backup]);

  useFocusEffect(refresh);
  useEffect(() => backup.onDataChanged(refresh), [backup, refresh]);

  const run = async (kind: NonNullable<typeof busy>, work: () => Promise<void>) => {
    setBusy(kind);
    setNotice(null);
    try {
      await work();
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const syncNow = () =>
    run('sync', async () => {
      try {
        await backup.syncNow();
        const next = await backup.getStatus();
        if (!next.transferred) {
          setNotice(
            next.pendingChanges === 0
              ? { tone: 'success', title: 'Backed up', message: 'The server has every change.' }
              : OFFLINE_NOTICE,
          );
        }
      } catch {
        setNotice(OFFLINE_NOTICE);
      }
    });

  const restore = () => {
    if (!isWellFormedRecoveryCode(code)) {
      setCodeError('A recovery code has 16 letters and digits, like 7K3M-QX9T-2B8R-VN4D.');
      return;
    }
    setCodeError(null);
    return run('restore', async () => {
      try {
        const result = await backup.restore(code);
        if (result.status === 'restored') {
          setCode('');
          setNotice({
            tone: 'success',
            title: 'Notebook restored',
            message: `Added ${plural(result.words, 'word', 'words')} and ${plural(
              result.sessions,
              'quiz',
              'quizzes',
            )} from your backup. Words already on this device were kept.`,
          });
        } else if (result.status === 'invalid_code') {
          setCodeError("That code doesn't match any backup. Check it and try again.");
        } else {
          setNotice({
            tone: 'warning',
            title: 'Too many attempts',
            message: 'For your security, restoring is paused for an hour. Try again later.',
          });
        }
      } catch {
        setNotice({ ...OFFLINE_NOTICE, message: 'Nothing was changed. Check your connection and try again.' });
      }
    });
  };

  const shareCode = (recoveryCode: string) => {
    Share.share({
      message: `My VocaNote recovery code: ${recoveryCode}\nKeep it private — anyone with it can restore my notebook.`,
    })
      .then(result => {
        if (result.action === Share.sharedAction) {
          return backup.markRecoveryCodeSaved().then(refresh);
        }
      })
      .catch(() => {});
  };

  const markSaved = () => {
    backup
      .markRecoveryCodeSaved()
      .then(refresh)
      .catch(() => {});
  };

  const regenerate = () =>
    Alert.alert(
      'Get a new recovery code?',
      'Your current code will stop working right away. Use this if someone else may have seen it.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Get new code',
          style: 'destructive',
          onPress: () =>
            run('code', async () => {
              try {
                await backup.regenerateRecoveryCode();
                setRevealed(true);
                setNotice({
                  tone: 'success',
                  title: 'New recovery code',
                  message: 'The old code no longer works. Save this one somewhere safe.',
                });
              } catch {
                setNotice({ ...OFFLINE_NOTICE, message: 'Your current code still works.' });
              }
            }),
        },
      ],
    );

  const startNewBackup = () =>
    Alert.alert(
      'Start a new backup?',
      'The words on this device will be saved as a separate backup with its own recovery code. The other install keeps the old one.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Start backup',
          onPress: () =>
            run('start', async () => {
              try {
                await backup.startNewBackup();
              } catch {
                setNotice(OFFLINE_NOTICE);
              }
            }),
        },
      ],
    );

  if (!status) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {notice ? (
        <Banner
          tone={notice.tone}
          title={notice.title}
          message={notice.message}
          testID="backup-notice"
        />
      ) : null}

      {status.transferred ? (
        <Banner
          tone="warning"
          title="Backup moved to another install"
          message="Your recovery code was used on another install, which now owns your backup. Backups from this device are paused; your words here are untouched."
          action={
            <Button
              label="Start a new backup"
              icon={RotateCcw}
              variant="ghost"
              compact
              loading={busy === 'start'}
              disabled={busy !== null}
              onPress={startNewBackup}
              style={styles.inlineAction}
              testID="backup-start-new"
            />
          }
          testID="backup-transferred"
        />
      ) : (
        <View style={styles.section}>
          <AppText variant="heading">Automatic backup</AppText>
          <AppText variant="body" color={colors.inkMuted}>
            Your words and quiz history are saved online whenever you make changes. No account
            needed — this install has its own private backup.
          </AppText>
          <AppText variant="caption" color={colors.inkMuted} testID="backup-last-sync">
            {describeSync(status)}
          </AppText>
          <Button
            label="Back up now"
            icon={RefreshCw}
            variant="secondary"
            loading={busy === 'sync'}
            disabled={busy !== null}
            onPress={syncNow}
            testID="backup-sync"
          />
        </View>
      )}

      {status.transferred ? null : (
        <View style={styles.section}>
          <AppText variant="heading">Recovery code</AppText>
          {status.recoveryCode ? (
            <>
              <AppText variant="body" color={colors.inkMuted}>
                If you delete the app or get a new phone, this code brings your notebook back.
                Keep it private — anyone with it can take over your backup.
              </AppText>
              <View style={styles.codeBox}>
                <KeyRound size={20} color={colors.brand} />
                <AppText
                  selectable={revealed}
                  // One line, shrinking on narrow screens: a code broken mid-group is easy to copy wrong.
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                  style={styles.code}
                  accessibilityLabel={
                    revealed
                      ? `Recovery code ${status.recoveryCode.split('').join(' ')}`
                      : 'Recovery code hidden'
                  }
                  testID="backup-code"
                >
                  {revealed ? status.recoveryCode : maskCode(status.recoveryCode)}
                </AppText>
                <IconButton
                  icon={revealed ? EyeOff : Eye}
                  label={revealed ? 'Hide recovery code' : 'Show recovery code'}
                  onPress={() => setRevealed(value => !value)}
                  testID="backup-reveal-code"
                />
              </View>
              <View
                style={stackCodeActions ? styles.stack : styles.row}
                testID="backup-code-actions"
              >
                <Button
                  label="Save code"
                  icon={Share2}
                  variant="secondary"
                  onPress={() => shareCode(status.recoveryCode!)}
                  style={stackCodeActions ? undefined : styles.flex}
                  testID="backup-share-code"
                />
                {status.recoveryCodeSaved ? null : (
                  <Button
                    label="I've saved it"
                    icon={Check}
                    variant="ghost"
                    onPress={markSaved}
                    style={stackCodeActions ? undefined : styles.flex}
                    testID="backup-code-saved"
                  />
                )}
              </View>
              <Button
                label="Get a new code"
                variant="ghost"
                compact
                loading={busy === 'code'}
                disabled={busy !== null}
                onPress={regenerate}
                style={styles.inlineAction}
                testID="backup-regenerate-code"
              />
            </>
          ) : (
            <AppText variant="body" color={colors.inkMuted} testID="backup-code-pending">
              Your recovery code appears after the first backup reaches the server.
            </AppText>
          )}
        </View>
      )}

      <View style={styles.section}>
        <AppText variant="heading">Restore a notebook</AppText>
        <AppText variant="body" color={colors.inkMuted}>
          Enter the recovery code from your previous install. Its words and quizzes are added to
          this device; nothing here is deleted. The install that had the backup stops backing up.
        </AppText>
        <TextField
          value={code}
          onChangeText={text => {
            setCode(text);
            setCodeError(null);
          }}
          placeholder="XXXX-XXXX-XXXX-XXXX"
          // Keeps all 19 characters of a code visible on small phones with large text.
          maxFontSizeMultiplier={1.2}
          accessibilityLabel="Recovery code"
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={restore}
          maxLength={24}
          error={codeError}
          testID="backup-restore-input"
        />
        <Button
          label="Restore"
          icon={CloudDownload}
          loading={busy === 'restore'}
          disabled={busy !== null || code.trim() === ''}
          onPress={restore}
          testID="backup-restore"
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    gap: spacing.xxl,
    paddingBottom: spacing.xxl,
  },
  section: {
    gap: spacing.md,
  },
  codeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.line,
    paddingLeft: spacing.lg,
    paddingRight: spacing.xs,
    paddingVertical: spacing.xs,
  },
  code: {
    flex: 1,
    fontFamily: fonts.bold,
    fontSize: 20,
    letterSpacing: 1,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  flex: {
    flex: 1,
  },
  stack: {
    gap: spacing.sm,
  },
  inlineAction: {
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
    minHeight: 40,
  },
});
