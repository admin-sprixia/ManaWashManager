import React from 'react';
import { StyleSheet, View } from 'react-native';
import { IconCamera, colors } from '@mana/ui';

/** The corners of a camera's view, around whatever is inside. */
export function Corners({ color = '#A9BBFF', size = 20 }: { color?: string; size?: number }) {
  const box = { width: size, height: size, borderColor: color };
  return (
    <>
      <View style={[styles.corner, box, styles.tl]} />
      <View style={[styles.corner, box, styles.tr]} />
      <View style={[styles.corner, box, styles.bl]} />
      <View style={[styles.corner, box, styles.br]} />
    </>
  );
}

/** A camera's shutter button, for the photo pop-ups. */
export function Shutter() {
  return (
    <View style={[styles.round, styles.halo]}>
      <View style={[styles.round, styles.ring]}>
        <View style={[styles.round, styles.disc]}>
          <IconCamera size={28} color={colors.indigo} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  round: { alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  halo: { width: 108, height: 108, backgroundColor: 'rgba(155,174,245,0.10)' },
  ring: { width: 80, height: 80, borderWidth: 2, borderColor: 'rgba(255,255,255,0.75)' },
  disc: { width: 66, height: 66, backgroundColor: colors.white },
  corner: { position: 'absolute' },
  tl: { left: 0, top: 0, borderLeftWidth: 3, borderTopWidth: 3, borderTopLeftRadius: 10 },
  tr: { right: 0, top: 0, borderRightWidth: 3, borderTopWidth: 3, borderTopRightRadius: 10 },
  bl: { left: 0, bottom: 0, borderLeftWidth: 3, borderBottomWidth: 3, borderBottomLeftRadius: 10 },
  br: { right: 0, bottom: 0, borderRightWidth: 3, borderBottomWidth: 3, borderBottomRightRadius: 10 },
});
