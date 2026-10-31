import React from 'react';
import { Alert, Share, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import App from '../../src/app/App';
import {
  createTestServices,
  FakeBackupService,
  TestServices,
} from '../../src/test-utils/testServices';

// Lets a test pretend to be a small phone with large text.
const mockWindow = { width: 750, height: 1334, scale: 2, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

async function renderApp(services: TestServices) {
  await render(<App createServices={async () => services} />);
  await screen.findByTestId('library-screen');
}

async function withBackup(seed: Array<[string, string]> = []) {
  const services = await createTestServices(seed);
  const backup = new FakeBackupService();
  return { services: { ...services, backup }, backup };
}

afterEach(() => jest.restoreAllMocks());

describe('recovery code on small screens', () => {
  afterEach(() => Object.assign(mockWindow, { width: 750, height: 1334, fontScale: 1 }));

  const layoutOf = async (width: number, fontScale: number) => {
    Object.assign(mockWindow, { width, height: 640, fontScale });
    const { services } = await withBackup([['house', 'ngôi nhà']]);
    await renderApp(services);
    await fireEvent.press(await screen.findByTestId('library-save-code'));
    const row = await screen.findByTestId('backup-code-actions');
    return StyleSheet.flatten(row.props.style);
  };

  it('keeps the two code buttons side by side when they fit', async () => {
    expect(await layoutOf(375, 1)).toMatchObject({ flexDirection: 'row' });
  });

  it('stacks them on a 360 dp phone with large text, so neither label is cut off', async () => {
    expect((await layoutOf(360, 1.3)).flexDirection).not.toBe('row');
  });
});

describe('backup entry points', () => {
  it('hides backup when no server is configured', async () => {
    await renderApp(await createTestServices([['house', 'ngôi nhà']]));
    expect(screen.queryByTestId('library-backup')).toBeNull();
    expect(screen.queryByTestId('library-code-reminder')).toBeNull();
  });

  it('offers a restore from the empty library', async () => {
    const { services } = await withBackup();
    await renderApp(services);
    await fireEvent.press(await screen.findByTestId('library-restore'));
    expect(await screen.findByTestId('backup-screen')).toBeTruthy();
  });

  it('reminds people to save their recovery code until they do', async () => {
    const { services } = await withBackup([['house', 'ngôi nhà']]);
    await renderApp(services);
    await fireEvent.press(await screen.findByTestId('library-save-code'));

    // Hidden until asked for, so it is not shown to anyone looking at the screen.
    expect(await screen.findByTestId('backup-code')).toHaveTextContent('••••-••••-••••-VN4D');
    await fireEvent.press(screen.getByTestId('backup-reveal-code'));
    expect(screen.getByTestId('backup-code')).toHaveTextContent('7K3M-QX9T-2B8R-VN4D');
    await fireEvent.press(screen.getByTestId('backup-code-saved'));
    await screen.findByTestId('backup-share-code');
    expect(screen.queryByTestId('backup-code-saved')).toBeNull();

    await fireEvent.press(screen.getByTestId('header-back'));
    await screen.findByTestId('library-screen');
    expect(screen.queryByTestId('library-code-reminder')).toBeNull();
  });

  it('counts sharing the code as saving it', async () => {
    const { services, backup } = await withBackup([['house', 'ngôi nhà']]);
    jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    await renderApp(services);
    await fireEvent.press(screen.getByTestId('library-backup'));
    await fireEvent.press(await screen.findByTestId('backup-share-code'));
    expect(Share.share).toHaveBeenCalledWith({
      message: expect.stringContaining('7K3M-QX9T-2B8R-VN4D'),
    });
    expect(backup.status.recoveryCodeSaved).toBe(true);
  });
});

describe('library refresh', () => {
  it('shows words that arrive from the backup without leaving the screen', async () => {
    const { services, backup } = await withBackup([['house', 'ngôi nhà']]);
    await renderApp(services);
    await services.vocabulary.add({ word: 'river', meaning: 'dòng sông', verificationStatus: 'unverified' });
    expect(screen.queryByText('river')).toBeNull();
    await act(async () => backup.listeners.forEach(listener => listener()));
    expect(await screen.findByText('river')).toBeTruthy();
  });
});

describe('backup screen', () => {
  async function openBackup(backup?: (b: FakeBackupService) => void) {
    const { services, backup: fake } = await withBackup([['house', 'ngôi nhà']]);
    backup?.(fake);
    await renderApp(services);
    await fireEvent.press(screen.getByTestId('library-backup'));
    await screen.findByTestId('backup-restore-input');
    return fake;
  }

  it('backs up on demand and only then reports everything as backed up', async () => {
    await openBackup();
    expect(screen.getByTestId('backup-last-sync')).toHaveTextContent('1 change waiting to back up');
    await fireEvent.press(screen.getByTestId('backup-sync'));
    expect(await screen.findByText('Backed up')).toBeTruthy();
    expect(screen.getByTestId('backup-last-sync')).toHaveTextContent(/All changes backed up/);
  });

  it('replaces the recovery code after confirmation', async () => {
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find(b => b.style === 'destructive')?.onPress?.();
    });
    await openBackup();
    await fireEvent.press(screen.getByTestId('backup-regenerate-code'));
    expect(Alert.alert).toHaveBeenCalledWith('Get a new recovery code?', expect.any(String), expect.any(Array));
    expect(await screen.findByText('New recovery code')).toBeTruthy();
    expect(screen.getByTestId('backup-code')).toHaveTextContent('NEWC-0DE0-0000-0001');
  });

  it('explains a backup moved to another install and can start a new one', async () => {
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      buttons?.find(b => b.text === 'Start backup')?.onPress?.();
    });
    await openBackup(b => (b.status.transferred = true));
    expect(screen.getByTestId('backup-transferred')).toBeTruthy();
    expect(screen.queryByTestId('backup-sync')).toBeNull();
    expect(screen.queryByTestId('backup-code')).toBeNull();
    await fireEvent.press(screen.getByTestId('backup-start-new'));
    expect(await screen.findByTestId('backup-sync')).toBeTruthy();
    expect(screen.queryByTestId('backup-transferred')).toBeNull();
  });

  it('explains a failed backup without alarming', async () => {
    await openBackup(b => (b.syncError = new Error('offline')));
    await fireEvent.press(screen.getByTestId('backup-sync'));
    expect(await screen.findByText("Couldn't reach the backup server")).toBeTruthy();
    expect(screen.getByText(/Your words are safe on this device/)).toBeTruthy();
  });

  it('shows where the code will appear before the first backup', async () => {
    await openBackup(b => (b.status.recoveryCode = null));
    expect(screen.getByTestId('backup-code-pending')).toBeTruthy();
    expect(screen.queryByTestId('backup-share-code')).toBeNull();
  });

  it('checks the code format before contacting the server', async () => {
    const backup = await openBackup();
    expect(screen.getByTestId('backup-restore')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('backup-restore-input'), 'abc');
    await fireEvent.press(screen.getByTestId('backup-restore'));
    expect(screen.getByText(/A recovery code has 16 letters and digits/)).toBeTruthy();
    expect(backup.restored).toEqual([]);
  });

  it('restores from a recovery code', async () => {
    const backup = await openBackup();
    await fireEvent.changeText(screen.getByTestId('backup-restore-input'), '7k3m qx9t 2b8r vn4d');
    await fireEvent.press(screen.getByTestId('backup-restore'));
    expect(await screen.findByText('Notebook restored')).toBeTruthy();
    expect(screen.getByText(/Added 2 words and 1 quiz from your backup/)).toBeTruthy();
    expect(backup.restored).toEqual(['7k3m qx9t 2b8r vn4d']);
  });

  it('reports an unknown code and rate limiting', async () => {
    const backup = await openBackup(b => (b.restoreResult = { status: 'invalid_code' }));
    await fireEvent.changeText(screen.getByTestId('backup-restore-input'), '7K3M-QX9T-2B8R-VN4D');
    await fireEvent.press(screen.getByTestId('backup-restore'));
    expect(await screen.findByText(/doesn't match any backup/)).toBeTruthy();

    backup.restoreResult = { status: 'rate_limited' };
    await fireEvent.press(screen.getByTestId('backup-restore'));
    expect(await screen.findByText('Too many attempts')).toBeTruthy();
  });
});
