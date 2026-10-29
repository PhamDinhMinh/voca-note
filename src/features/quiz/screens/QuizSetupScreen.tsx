import React from 'react';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import type { RootScreenProps } from '../../../app/navigation/types';

export function QuizSetupScreen({ navigation }: RootScreenProps<'QuizSetup'>) {
  return (
    <Screen>
      <ScreenHeader title="Quiz" onBack={() => navigation.goBack()} />
    </Screen>
  );
}
