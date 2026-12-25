import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useIsFocused } from '@react-navigation/native';
import { colors, typography } from '@mana/ui';
import { STATUS_LABEL } from '../../utils/jobs';

/** The way through the shop. */
export const WASH_STEPS = ['waiting', 'washing', 'ready', 'paid'] as const;
const GAP = 6;
const GLINT = 44;

/**
 * How far along a wash is: a bar and a word for each step. The bars fill from the left, and on from there
 * when the wash moves on; while it's being washed, a soft shine runs along that bar.
 */
export function WashSteps({ step, night }: { step: number; /** On the night indigo. */ night?: boolean }) {
  const [width, setWidth] = useState(0);
  const [still, setStill] = useState(false);
  const focused = useIsFocused();
  const fill = useRef(new Animated.Value(0)).current;
  const glint = useRef(new Animated.Value(0)).current;
  const washing = WASH_STEPS[step] === 'washing';
  const bar = Math.max(0, (width - GAP * (WASH_STEPS.length - 1)) / WASH_STEPS.length);

  useEffect(() => {
    let gone = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => {
        if (!gone) setStill(on);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, []);

  useEffect(() => {
    if (!width) return;
    const move = Animated.timing(fill, {
      toValue: step + 1,
      duration: still ? 0 : 750,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    move.start();
    return () => move.stop();
  }, [fill, step, still, width]);

  // Only on the screen in front, so nothing keeps drawing behind another one.
  const shine = washing && focused && !still && width > 0;
  useEffect(() => {
    if (!shine) return;
    glint.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(900),
        Animated.timing(glint, {
          toValue: 1,
          duration: 1100,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [glint, shine]);

  return (
    <View style={styles.steps} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {WASH_STEPS.map((status, i) => (
        <View key={status} style={styles.step}>
          <View style={[styles.bar, night && styles.barNight]}>
            {bar > 0 ? (
              <Animated.View
                style={[
                  styles.fill,
                  night && styles.fillNight,
                  {
                    transform: [
                      {
                        translateX: fill.interpolate({
                          inputRange: [i, i + 1],
                          outputRange: [-bar - 1, 0],
                          extrapolate: 'clamp',
                        }),
                      },
                    ],
                  },
                ]}
              />
            ) : null}
            {shine && i === step ? (
              <Animated.View
                style={[
                  styles.glint,
                  {
                    transform: [
                      {
                        translateX: glint.interpolate({
                          inputRange: [0, 1],
                          outputRange: [-GLINT, bar],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <LinearGradient
                  colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.85)', 'rgba(255,255,255,0)']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.glintFill}
                />
              </Animated.View>
            ) : null}
          </View>
          <Text style={[styles.text, night && styles.textNight, i === step && (night ? styles.nowNight : styles.now)]} numberOfLines={1}>
            {STATUS_LABEL[status]}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  steps: { flexDirection: 'row', gap: GAP },
  step: { flex: 1, gap: 4 },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: '#E1E6FA' },
  fill: { ...StyleSheet.absoluteFillObject, borderRadius: 3, backgroundColor: '#3446B4' },
  glint: { position: 'absolute', top: 0, bottom: 0, left: 0, width: GLINT },
  glintFill: { flex: 1 },
  text: { ...typography.caption, fontSize: 12, letterSpacing: 0, color: colors.slate },
  barNight: { backgroundColor: 'rgba(155,174,245,0.24)' },
  fillNight: { backgroundColor: '#8FA6FF' },
  textNight: { fontSize: 13, color: '#B4C2FF' },
  nowNight: { color: colors.white, fontWeight: '800' },
  now: { color: colors.indigo, fontWeight: '800' },
});
