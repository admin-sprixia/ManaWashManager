import React from 'react';
import { StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { colors } from '../theme';

/** Corners of a full-size button (54–60 tall), and of a small one in a row. */
export const BUTTON_RADIUS = 18;
export const BUTTON_RADIUS_SMALL = 13;
/** The hairline round a white button. */
export const BUTTON_LINE = '#D3DBF5';

const FILL = {
  deep: ['#2C3C9F', '#18246F'],
  green: ['#12705F', '#0A4A40'],
  red: ['#C93A3A', '#A02323'],
} as const;

export type ButtonTone = keyof typeof FILL | 'light' | 'off';

/** What every button in the app is made of, drawn behind its label: a deep fill with a thin line of
 * light round the edge, or plain white with a hairline. Fills its parent. */
export function ButtonSkin({ tone = 'deep', radius = BUTTON_RADIUS }: { tone?: ButtonTone; radius?: number }) {
  if (tone === 'light' || tone === 'off')
    return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius }, tone === 'light' ? styles.light : styles.off]} />;
  return (
    <LinearGradient pointerEvents="none" colors={[...FILL[tone]]} style={[StyleSheet.absoluteFill, { borderRadius: radius }]}>
      <View style={[StyleSheet.absoluteFill, styles.rim, { borderRadius: radius }]} />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  rim: { borderWidth: 1, borderColor: 'rgba(190,203,255,0.24)' },
  light: { backgroundColor: colors.white, borderWidth: 1, borderColor: BUTTON_LINE },
  off: { backgroundColor: '#EBEEF9' },
});
