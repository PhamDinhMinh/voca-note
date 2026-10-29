import React from 'react';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import type { RootScreenProps } from '../../../app/navigation/types';

export function ReviewScreen({ navigation }: RootScreenProps<'Review'>) {
  return (
    <Screen>
      <ScreenHeader title="Review" onBack={() => navigation.goBack()} />
    </Screen>
  );
}
