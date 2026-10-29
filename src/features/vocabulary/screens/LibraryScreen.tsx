import React from 'react';
import { Screen } from '../../../shared/components/Screen';
import { ScreenHeader } from '../../../shared/components/ScreenHeader';
import type { RootScreenProps } from '../../../app/navigation/types';

export function LibraryScreen(_props: RootScreenProps<'Library'>) {
  return (
    <Screen>
      <ScreenHeader title="VocaNote" />
    </Screen>
  );
}
