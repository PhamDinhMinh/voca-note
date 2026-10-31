import React from 'react';
import { StyleSheet, View } from 'react-native';
import { spacing } from '../../../app/theme/tokens';
import { Chip } from '../../../shared/components/Chip';

export type AddMode = 'single' | 'bulk';

/** Switches the Add screen between one word and a list of words. */
export function AddModeSwitch({ mode, onChange }: { mode: AddMode; onChange: (mode: AddMode) => void }) {
  return (
    <View style={styles.row} accessibilityRole="radiogroup">
      <Chip
        label="One word"
        dense
        selected={mode === 'single'}
        onPress={() => onChange('single')}
        testID="add-mode-single"
      />
      <Chip
        label="Several words"
        dense
        selected={mode === 'bulk'}
        onPress={() => onChange('bulk')}
        testID="add-mode-bulk"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
