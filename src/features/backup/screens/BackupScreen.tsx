import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Check, CloudDownload, KeyRound, RefreshCw, Share2 } from 'lucide-react-native';
import type { RootScreenProps } from '../../../app/navigation/types';
import { useServices } from '../../../app/services';
import { colors, fonts, radii, spacing } from '../../../app/theme/tokens';
import type { BackupService, BackupStatus } from '../../../data/sync/CloudBackup';
import { isWellFormedRecoveryCode } from '../../../domain/backup/recoveryCode';
import { AppText } from '../../../shared/components/AppText';
import { Banner } from '../../../shared/components/Banner';
import { Button } from '../../../shared/components/Button';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import { TextField } from '../../../shared/components/TextField';

type Notice = { tone: 'success' | 'error' | 'warning'; title: string; message: string };

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function describeLastSync(lastSyncedAt: string | null) {
  return lastSyncedAt
    ? `Last backed up ${new Date(lastSyncedAt).toLocaleString()}`
    : 'Not backed up yet';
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

function BackupPanel({ backup }: { backup: BackupService }) {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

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

  const syncNow = async () => {
    setSyncing(true);
    setNotice(null);
    try {
      await backup.syncNow();
      setNotice({ tone: 'success', title: 'Backed up', message: 'Your notebook is saved online.' });
    } catch {
      setNotice({
        tone: 'error',
        title: "Couldn't reach the backup server",
        message: 'Your words are safe on this device. Check your connection and try again.',
      });
    } finally {
      setSyncing(false);
      refresh();
    }
  };

  const restore = async () => {
    if (!isWellFormedRecoveryCode(code)) {
      setCodeError('A recovery code has 16 letters and digits, like 7K3M-QX9T-2B8R-VN4D.');
      return;
    }
    setCodeError(null);
    setNotice(null);
    setRestoring(true);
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
      setNotice({
        tone: 'error',
        title: "Couldn't reach the backup server",
        message: 'Nothing was changed. Check your connection and try again.',
      });
    } finally {
      setRestoring(false);
      refresh();
    }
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
        <Banner tone={notice.tone} title={notice.title} message={notice.message} testID="backup-notice" />
      ) : null}

      <View style={styles.section}>
        <AppText variant="heading">Automatic backup</AppText>
        <AppText variant="body" color={colors.inkMuted}>
          Your words and quiz history are saved online whenever you make changes. No account
          needed — this install has its own private backup.
        </AppText>
        <AppText variant="caption" color={colors.inkMuted} testID="backup-last-sync">
          {describeLastSync(status.lastSyncedAt)}
        </AppText>
        <Button
          label="Back up now"
          icon={RefreshCw}
          variant="secondary"
          loading={syncing}
          disabled={restoring}
          onPress={syncNow}
          testID="backup-sync"
        />
      </View>

      <View style={styles.section}>
        <AppText variant="heading">Recovery code</AppText>
        {status.recoveryCode ? (
          <>
            <AppText variant="body" color={colors.inkMuted}>
              If you delete the app or get a new phone, this code brings your notebook back.
              Keep it somewhere safe and private — anyone with it can take over your backup.
            </AppText>
            <View style={styles.codeBox}>
              <KeyRound size={20} color={colors.brand} />
              <AppText
                selectable
                style={styles.code}
                accessibilityLabel={`Recovery code ${status.recoveryCode.split('').join(' ')}`}
                testID="backup-code"
              >
                {status.recoveryCode}
              </AppText>
            </View>
            <View style={styles.row}>
              <Button
                label="Save code"
                icon={Share2}
                variant="secondary"
                onPress={() => shareCode(status.recoveryCode!)}
                style={styles.flex}
                testID="backup-share-code"
              />
              {status.recoveryCodeSaved ? null : (
                <Button
                  label="I've saved it"
                  icon={Check}
                  variant="ghost"
                  onPress={markSaved}
                  style={styles.flex}
                  testID="backup-code-saved"
                />
              )}
            </View>
          </>
        ) : (
          <AppText variant="body" color={colors.inkMuted} testID="backup-code-pending">
            Your recovery code appears after the first backup reaches the server.
          </AppText>
        )}
      </View>

      <View style={styles.section}>
        <AppText variant="heading">Restore a notebook</AppText>
        <AppText variant="body" color={colors.inkMuted}>
          Enter the recovery code from your previous install. Its words and quizzes are added to
          this device; nothing here is deleted.
        </AppText>
        <TextField
          value={code}
          onChangeText={text => {
            setCode(text);
            setCodeError(null);
          }}
          placeholder="XXXX-XXXX-XXXX-XXXX"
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
          loading={restoring}
          disabled={syncing || code.trim() === ''}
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
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
  },
  code: {
    flex: 1,
    fontFamily: fonts.bold,
    fontSize: 20,
    letterSpacing: 1.5,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  flex: {
    flex: 1,
  },
});
