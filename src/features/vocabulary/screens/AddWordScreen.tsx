import React from 'react';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import type { RootScreenProps } from '../../../app/navigation/types';

export function AddWordScreen({ navigation }: RootScreenProps<'AddWord'>) {
  return (
    <Screen>
      <ScreenHeader title="Add a word" onBack={() => navigation.goBack()} />
    </Screen>
  );
}
