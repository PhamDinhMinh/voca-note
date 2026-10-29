import React from 'react';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import type { RootScreenProps } from '../../../app/navigation/types';

export function QuizResultsScreen({ navigation }: RootScreenProps<'QuizResults'>) {
  return (
    <Screen testID="quiz-results-screen">
      <ScreenHeader title="Results" onBack={() => navigation.goBack()} />
    </Screen>
  );
}
