import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Defs, LinearGradient as SvgGradient, Path, Rect, Stop } from 'react-native-svg';
import { BUTTON_RADIUS, ButtonSkin, LOTUS_PETALS, colors, lotusPetal, shadow } from '@mana/ui';
import { Corners } from '../art/PhotoFrame';
import { CardFace, TIER_LOOK } from './CardFace';
import { LogoDrop } from './LogoDrop';

const CARD = 178;
const TALL = Math.round(CARD / 1.586);
const CODE = 76;
const LOTUS = 80;
/** How tall the lotus behind the logo is: soft petals that fade out at the foot, so no lines cross the logo. */
const PETAL = 53;

/** A drawing of a QR code: the three corner squares and a fixed scatter. It holds no real code. */
const DOTS = (() => {
  const n = 21;
  const corner = (x: number, y: number) => {
    const at = (cx: number, cy: number) => {
      const dx = x - cx;
      const dy = y - cy;
      if (dx < -1 || dy < -1 || dx > 7 || dy > 7) return null;
      const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      return ring !== 2 && ring !== 4;
    };
    return at(0, 0) ?? at(n - 7, 0) ?? at(0, n - 7);
  };
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (corner(x, y) ?? (x * 7 + y * 13 + x * y * 3) % 5 < 2) d += `M${x} ${y}h1v1h-1z`;
  return d;
})();

/** The back of a card, with its code: the side to show the camera. */
function CardBack() {
  const t = TIER_LOOK.blue;
  return (
    <View style={[styles.back, shadow('lg')]}>
      <LinearGradient colors={[...t.colors]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.backFill}>
        <Svg width={LOTUS} height={TALL} style={styles.lotus}>
          <Defs>
            <SvgGradient id="cardLotus" gradientUnits="userSpaceOnUse" x1={0} y1={-PETAL} x2={0} y2={0}>
              <Stop offset="0" stopColor="#DCE6FF" stopOpacity={0.36} />
              <Stop offset="1" stopColor="#DCE6FF" stopOpacity={0} />
            </SvgGradient>
          </Defs>
          {LOTUS_PETALS.map(([angle, l, w]) => (
            <Path
              key={angle}
              d={lotusPetal(PETAL * l, PETAL * w)}
              transform={`translate(${LOTUS / 2} ${TALL / 2 + 28}) rotate(${angle})`}
              fill="url(#cardLotus)"
            />
          ))}
        </Svg>
        <LogoDrop height={48} />
        <Svg width={CODE} height={CODE} viewBox="-2 -2 25 25">
          <Rect x={-2} y={-2} width={25} height={25} rx={2.6} fill="#FFFFFF" />
          <Path d={DOTS} fill={colors.ink} />
        </Svg>
      </LinearGradient>
    </View>
  );
}

/** Our cards held out like a hand of cards, with a light passing over the code: tap to scan one. */
export function ScanStage({ busy, onPress }: { busy: boolean; onPress: () => void }) {
  const sweep = useRef(new Animated.Value(0)).current;
  const open = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(open, { toValue: 1, useNativeDriver: true, speed: 7, bounciness: 7 }).start();
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(sweep, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(sweep, { toValue: 0, duration: 1500, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [open, sweep]);

  const fan = (turn: number, x: number, y: number) => ({
    transform: [
      { translateX: open.interpolate({ inputRange: [0, 1], outputRange: [0, x] }) },
      { translateY: open.interpolate({ inputRange: [0, 1], outputRange: [0, y] }) },
      { rotate: open.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${turn}deg`] }) },
    ],
  });

  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => [styles.wrap, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel="Scan a card"
    >
      <View style={styles.stage} importantForAccessibility="no-hide-descendants">
        <Animated.View style={[styles.card, fan(-17, -66, 8)]}>
          <CardFace tier="gold" name="Smart 12" width={CARD} />
        </Animated.View>
        <Animated.View style={[styles.card, fan(17, 66, 8)]}>
          <CardFace tier="platinum" name="Premium 12" width={CARD} />
        </Animated.View>
        <Animated.View style={[styles.card, fan(0, 0, -20)]}>
          <CardFace tier="black" name="Basic 12" width={CARD} />
        </Animated.View>
        <View style={[styles.card, styles.front]}>
          <CardBack />
          <View style={styles.view}>
            <Corners color={colors.white} size={17} />
            <Animated.View
              style={[styles.beam, { transform: [{ translateY: sweep.interpolate({ inputRange: [0, 1], outputRange: [0, CODE - 2] }) }] }]}
            >
              <LinearGradient
                colors={['rgba(84,104,212,0)', 'rgba(84,104,212,0.95)', 'rgba(84,104,212,0)']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          </View>
        </View>
      </View>
      <View style={styles.button}>
        <ButtonSkin tone="light" />
        {busy ? <ActivityIndicator color={colors.indigo} /> : <Text style={styles.buttonText}>Scan a card</Text>}
      </View>
    </Pressable>
  );
}

const STAGE = TALL + 66;

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  pressed: { opacity: 0.85 },
  stage: { height: STAGE, alignItems: 'center' },
  card: { position: 'absolute', top: 26, width: CARD, height: TALL },
  front: { top: 46 },
  back: { width: CARD, height: TALL, borderRadius: 13, backgroundColor: '#1C4AA8' },
  backFill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 21.6,
    paddingRight: 18,
    borderRadius: 13,
  },
  lotus: { position: 'absolute', left: 40 - LOTUS / 2, top: 0 },
  view: { position: 'absolute', right: 11, top: (TALL - CODE) / 2 - 7, width: CODE + 14, height: CODE + 14 },
  beam: { position: 'absolute', left: 3, right: 3, top: 0, height: 16 },
  button: { height: 58, borderRadius: BUTTON_RADIUS, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 17.5, fontWeight: '600', letterSpacing: 0.1, color: colors.indigo },
});
