import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '@mana/ui';
import { spacedPlate } from '../utils/jobs';

/** A vehicle's number, drawn like the plate on the vehicle so it's matched at a glance. */
export function NumberPlate({ number, size = 'md' }: { number: string; size?: 'sm' | 'md' | 'lg' }) {
  const s = SIZES[size];
  return (
    <View style={[styles.plate, { borderRadius: s.radius, height: s.height }]}>
      <View style={[styles.band, { width: s.band }]} />
      <Text
        style={[styles.text, { fontSize: s.font, paddingHorizontal: s.pad, letterSpacing: s.space }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        maxFontSizeMultiplier={1.15}
      >
        {spacedPlate(number)}
      </Text>
    </View>
  );
}

const SIZES = {
  sm: { font: 12.5, height: 24, pad: 7, band: 5, radius: 6, space: 0.6 },
  md: { font: 15, height: 30, pad: 9, band: 7, radius: 7, space: 0.8 },
  lg: { font: 23, height: 46, pad: 13, band: 11, radius: 10, space: 1.2 },
} as const;

const styles = StyleSheet.create({
  plate: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    overflow: 'hidden',
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: '#C3CCEE',
  },
  band: { alignSelf: 'stretch', backgroundColor: colors.indigoTile },
  text: { flexShrink: 1, fontWeight: '800', color: colors.ink },
});
