import React from 'react';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import type { RootScreenProps } from '../../../app/navigation/types';

export function EditWordScreen({ navigation }: RootScreenProps<'EditWord'>) {
  return (
    <Screen>
      <ScreenHeader title="Edit word" onBack={() => navigation.goBack()} />
    </Screen>
  );
}
