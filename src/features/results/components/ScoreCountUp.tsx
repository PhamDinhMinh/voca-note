import React, { useEffect, useState } from 'react';
import { StyleProp, TextStyle } from 'react-native';
import { AppText } from '../../../shared/components/AppText';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';

const DURATION_MS = 900;
const FRAME_MS = 16;

export function ScoreCountUp({
  value,
  color,
  style,
}: {
  value: number;
  color: string;
  style?: StyleProp<TextStyle>;
}) {
  const reducedMotion = useReducedMotion();
  const [shown, setShown] = useState(reducedMotion ? value : 0);

  useEffect(() => {
    if (reducedMotion || value === 0) {
      setShown(value);
      return;
    }
    let elapsed = 0;
    const id = setInterval(() => {
      elapsed += FRAME_MS;
      const progress = Math.min(1, elapsed / DURATION_MS);
      // Ease out so the number settles gently.
      setShown(Math.round(value * (1 - Math.pow(1 - progress, 3))));
      if (progress >= 1) {
        clearInterval(id);
      }
    }, FRAME_MS);
    return () => clearInterval(id);
  }, [value, reducedMotion]);

  return (
    <AppText
      variant="display"
      color={color}
      align="center"
      style={style}
      accessibilityLabel={`${value} points`}
      testID="results-score"
    >
      {shown.toLocaleString('en-US')}
    </AppText>
  );
}
