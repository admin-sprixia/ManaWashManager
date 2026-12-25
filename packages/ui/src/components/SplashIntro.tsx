import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type ImageSourcePropType,
} from 'react-native';
import Svg, { Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { colors } from '../theme';
import { BrandName } from './BrandName';
import { LOTUS_PAINT, LOTUS_PETALS, STARS, lotusPetal, waterLines } from './lotus';

/**
 * The opening animation, on the app icon's night indigo:
 * - stars come out and twinkle;
 * - the glass drop falls and touches the water, and rings spread from it;
 * - the lotus from the membership cards opens, petal by petal, and lifts the drop up;
 * - the drop catches the light, and the name rises under it.
 * Then it fades into the app; the sign-in screens carry on with the same colours, drop and lotus.
 * A tap skips ahead, and with "Remove animations" on it simply shows the last picture for a moment.
 *
 * Everything runs on the native driver from one clock, so it stays smooth while the app starts
 * underneath. The background is the Android launch window's too (drawable/splash_window.xml), so
 * there's no change of colour between the two.
 */

export const SPLASH_BACKGROUND = colors.nightDeep;

/** Milliseconds from the start. Each step overlaps the next so the whole thing reads as one move. */
const T = {
  fall: [60, 620],
  rings: [600, 260, 1500], // start, stagger per ring, duration per ring
  lift: [760, 1650],
  petals: [740, 110, 900], // start, stagger per pair from the middle out, duration
  glow: [500, 1700],
  water: [300, 1500],
  name: [1500, 2100],
  glint: [1850, 2450],
  // The app starts mounting underneath once the big moves are over.
  reveal: 1700,
  exitAt: 2750,
  exit: 620,
} as const;

const smooth = Easing.bezier(0.65, 0, 0.35, 1);
const settle = Easing.bezier(0.16, 1, 0.3, 1);
const open = Easing.bezier(0.22, 1.18, 0.36, 1); // opens a touch too far, then rests

/**
 * `from` → `to` across [a, b] of a clock, eased. The native driver can't take an easing function,
 * so the curve is baked into 20 straight steps.
 */
function seg(
  v: Animated.Value,
  [a, b]: readonly [number, number],
  from: number,
  to: number,
  easing: (t: number) => number = smooth,
) {
  const n = 20;
  const inputRange: number[] = [];
  const outputRange: number[] = [];
  for (let i = 0; i <= n; i++) {
    inputRange.push(a + ((b - a) * i) / n);
    outputRange.push(from + (to - from) * easing(i / n));
  }
  return v.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
}

interface SplashIntroProps {
  /** The glass drop (branding/sri-mana-wash-logo/sri-mana-wash-mark.png). */
  mark: ImageSourcePropType;
  /** Called once the big moves are over (or straight away when skipped): start rendering the app then. */
  onReveal: () => void;
  /** Called once the splash has faded out; unmount it then. */
  onDone: () => void;
}

export function SplashIntro({ mark, onReveal, onDone }: SplashIntroProps) {
  const { width, height } = useWindowDimensions();
  const clock = useRef(new Animated.Value(0)).current;
  const exit = useRef(new Animated.Value(0)).current;
  const leaving = useRef(false);
  // The app starts drawing behind the status bar just after the first frame: the splash keeps its full
  // height, measured from the bottom, so nothing is seen to move.
  const [full, setFull] = useState(0);

  const revealed = useRef(false);
  const reveal = useRef(() => {
    if (revealed.current) return;
    revealed.current = true;
    onReveal();
  }).current;

  const leave = useRef(() => {
    if (leaving.current) return;
    leaving.current = true;
    reveal();
    Animated.timing(exit, {
      toValue: 1,
      duration: T.exit,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start(() => onDone());
  }).current;

  useEffect(() => {
    let cancelled = false;
    let hold: ReturnType<typeof setTimeout> | undefined;
    let revealTimer: ReturnType<typeof setTimeout> | undefined;
    void AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduced) => {
        if (cancelled) return;
        if (reduced) {
          clock.setValue(T.exitAt);
          reveal();
          hold = setTimeout(leave, 700);
          return;
        }
        Animated.timing(clock, {
          toValue: T.exitAt,
          duration: T.exitAt,
          easing: Easing.linear,
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (finished) leave();
        });
        revealTimer = setTimeout(reveal, T.reveal);
      });
    return () => {
      cancelled = true;
      clock.stopAnimation();
      if (hold) clearTimeout(hold);
      if (revealTimer) clearTimeout(revealTimer);
    };
  }, [clock, leave, reveal]);

  /** A tap jumps to the finished picture, then leaves. */
  const skip = () => {
    if (leaving.current) return;
    clock.stopAnimation();
    Animated.timing(clock, { toValue: T.exitAt, duration: 220, useNativeDriver: true }).start(() =>
      leave(),
    );
  };

  // ─── Sizes ──────────────────────────────────────────────────────────────
  const lotus = Math.min(Math.min(width, height) * 0.78, 340); // the middle petal's height
  const dropH = lotus * 0.5;
  const dropW = dropH * 0.77;
  /** How far under its resting place the drop meets the water, at the lotus's foot. */
  const dip = lotus * 0.42;
  const ring = lotus * 1.5;
  const glow = lotus * 2;

  // ─── Movement ───────────────────────────────────────────────────────────
  const anim = useMemo(() => {
    const fade = (inputRange: number[], outputRange: number[]) =>
      clock.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
    const [petalAt, petalGap, petalFor] = T.petals;
    const [ringAt, ringGap, ringFor] = T.rings;
    return {
      dropY: Animated.add(
        seg(clock, T.fall, -(height * 0.5 + dip), 0, Easing.in(Easing.quad)),
        seg(clock, T.lift, dip, 0, settle),
      ),
      dropScale: seg(clock, T.lift, 0.5, 1, settle),
      dropOpacity: fade([T.fall[0], T.fall[0] + 120], [0, 1]),
      petals: LOTUS_PETALS.map(([angle]) => {
        // 0 for the middle petal, then 1, 2, 3 for each pair outwards.
        const order = [0, 21, 44, 66].indexOf(Math.abs(angle));
        const span = [petalAt + order * petalGap, petalAt + order * petalGap + petalFor] as const;
        return {
          rotate: seg(clock, span, 0, angle, open).interpolate({
            inputRange: [-90, 90],
            outputRange: ['-90deg', '90deg'],
          }),
          scale: seg(clock, span, 0.12, 1, settle),
          opacity: fade([span[0], span[0] + 260], [0, 1]),
        };
      }),
      rings: [0, 1, 2].map((i) => {
        const at = ringAt + i * ringGap;
        return {
          scale: seg(clock, [at, at + ringFor], 0.04, 1, Easing.out(Easing.cubic)),
          opacity: fade([at, at + 80, at + ringFor], [0, 0.55, 0]),
        };
      }),
      // Each star comes out, then dims and brightens twice, out of step with the others.
      stars: STARS.map(([, , , at]) => ({
        opacity: fade(
          [at, at + 260, at + 700, at + 1150, at + 1600, T.exitAt],
          [0, 1, 0.35, 1, 0.45, 0.8],
        ),
        scale: fade(
          [at, at + 260, at + 700, at + 1150, at + 1600, T.exitAt],
          [0.3, 1.25, 0.85, 1.25, 0.9, 1],
        ),
      })),
      glowOpacity: seg(clock, T.glow, 0, 1),
      waterOpacity: seg(clock, T.water, 0, 1),
      waterX: seg(clock, [0, T.exitAt], 0, -width * 0.1, Easing.linear),
      nameOpacity: seg(clock, T.name, 0, 1),
      nameY: seg(clock, T.name, 16, 0, settle),
      glintOpacity: fade([T.glint[0], T.glint[0] + 200, T.glint[1]], [0, 1, 0]),
      glintScale: fade([T.glint[0], T.glint[0] + 240, T.glint[1]], [0.2, 1, 0.4]),
      glintSpin: fade([T.glint[0], T.glint[1]], [-30, 60]).interpolate({
        inputRange: [-30, 60],
        outputRange: ['-30deg', '60deg'],
      }),
    };
  }, [clock, height, width, dip]);

  const water = useMemo(() => waterLines(width * 1.15, 24, 110), [width]);
  const glint = lotus * 0.13;

  // Leaving, the drop and lotus glide up to where the first sign-in screen has them (WelcomeScreen in
  // the manager's AuthScreen.tsx: a 300 px lotus, its foot 224 px above the end of a 64% header), so
  // it looks like one logo moving. Over any other screen they simply rise and fade.
  const nameWidth = Math.min(width * 0.66, 300);
  const glide = useMemo(() => {
    const tall = full || height;
    const under = lotus * 0.13 + nameWidth * 0.2022; // the name and its gap, below the foot
    const footFromMiddle = (lotus - under) / 2;
    const scale = 300 / lotus;
    const y = tall * 0.64 - 224 - tall / 2 - footFromMiddle * scale;
    return {
      y: seg(exit, [0, 0.8], 0, y),
      scale: seg(exit, [0, 0.8], 1, scale),
      name: seg(exit, [0, 0.35], 1, 0),
    };
  }, [exit, full, height, lotus, nameWidth]);

  return (
    <>
      <View
        style={styles.fill}
        pointerEvents="none"
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          setFull((was) => Math.max(was, h));
        }}
      />
      <Animated.View
        style={[styles.root, { opacity: seg(exit, [0.4, 1], 1, 0) }]}
        // Faded as one picture, not layer by layer.
        needsOffscreenAlphaCompositing
        accessible
        accessibilityLabel="Sri MANA WASH"
      >
        <Pressable
          style={[styles.stage, { height: full || undefined, top: full ? undefined : SPILL }]}
          onPress={skip}
          accessible={false}
        >
          {/* The launch window's gradient (drawable/splash_window.xml). */}
          <Svg width="100%" height="100%" style={styles.fill}>
            <Defs>
              <LinearGradient id="splashBg" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.indigo} />
                <Stop offset="0.5" stopColor={colors.nightMid} />
                <Stop offset="1" stopColor={SPLASH_BACKGROUND} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#splashBg)" />
          </Svg>

          {STARS.map(([x, y, size], i) => (
            <Animated.View
              key={i}
              pointerEvents="none"
              style={[
                styles.star,
                {
                  left: `${x * 100}%`,
                  top: `${y * 100}%`,
                  width: size,
                  height: size,
                  borderRadius: size / 2,
                },
                { opacity: anim.stars[i]!.opacity, transform: [{ scale: anim.stars[i]!.scale }] },
              ]}
            />
          ))}

          {/* The cards' water lines, drifting across the bottom. */}
          <Animated.View
            style={[
              styles.water,
              { opacity: anim.waterOpacity, transform: [{ translateX: anim.waterX }] },
            ]}
            pointerEvents="none"
          >
            <Svg width={width * 1.15} height={140}>
              <G fill="none" stroke="#9BAEF5" strokeWidth={1}>
                {water.map((l, i) => (
                  <Path key={i} d={l.d} strokeOpacity={l.opacity * 0.28} />
                ))}
              </G>
            </Svg>
          </Animated.View>

          <Animated.View
            style={[
              styles.centre,
              {
                transform: [{ translateY: glide.y }, { scale: glide.scale }],
              },
            ]}
            pointerEvents="none"
          >
            {/* The lotus's box: its foot is at the bottom centre. */}
            <View style={{ width, height: lotus }}>
              <Animated.View
                style={[
                  styles.layer,
                  {
                    width: glow,
                    height: glow,
                    left: (width - glow) / 2,
                    top: lotus * 0.55 - glow / 2,
                    opacity: anim.glowOpacity,
                  },
                ]}
              >
                <Svg width={glow} height={glow}>
                  <Defs>
                    <RadialGradient id="splashGlow" cx="0.5" cy="0.5" r="0.5">
                      <Stop offset="0" stopColor="#5468D4" stopOpacity={0.5} />
                      <Stop offset="0.5" stopColor="#3445B0" stopOpacity={0.16} />
                      <Stop offset="1" stopColor="#3445B0" stopOpacity={0} />
                    </RadialGradient>
                  </Defs>
                  <Rect width={glow} height={glow} fill="url(#splashGlow)" />
                </Svg>
              </Animated.View>

              {/* Rings on the water, seen from the side. */}
              {anim.rings.map((r, i) => (
                <View
                  key={i}
                  style={[
                    styles.layer,
                    {
                      width: ring,
                      height: ring,
                      left: (width - ring) / 2,
                      top: lotus - ring / 2,
                      transform: [{ scaleY: 0.26 }],
                    },
                  ]}
                >
                  <Animated.View
                    style={[
                      styles.ring,
                      {
                        borderRadius: ring / 2,
                        opacity: r.opacity,
                        transform: [{ scale: r.scale }],
                      },
                    ]}
                  />
                </View>
              ))}

              {/* Each petal's box is centred on the foot, so it turns and grows from there. */}
              {LOTUS_PETALS.map(([angle, l, w], i) => {
                const len = lotus * l;
                const box = lotus * w * 2 + 4;
                const move = anim.petals[i]!;
                return (
                  <Animated.View
                    key={angle}
                    style={[
                      styles.layer,
                      {
                        width: box,
                        height: len * 2 + 4,
                        left: (width - box) / 2,
                        top: lotus - len - 2,
                      },
                      {
                        opacity: move.opacity,
                        transform: [{ rotate: move.rotate }, { scale: move.scale }],
                      },
                    ]}
                  >
                    <Svg width={box} height={len * 2 + 4}>
                      <Path
                        d={lotusPetal(len, lotus * w)}
                        transform={`translate(${box / 2} ${len + 2})`}
                        strokeLinejoin="round"
                        {...LOTUS_PAINT}
                      />
                    </Svg>
                  </Animated.View>
                );
              })}

              <Animated.View
                style={[
                  styles.layer,
                  {
                    width: dropW,
                    height: dropH,
                    left: (width - dropW) / 2,
                    top: lotus * 0.58 - dropH / 2,
                  },
                  {
                    opacity: anim.dropOpacity,
                    transform: [{ translateY: anim.dropY }, { scale: anim.dropScale }],
                  },
                ]}
              >
                <Animated.Image source={mark} style={styles.mark} resizeMode="contain" />
                {/* The light it catches: a four-point star on its upper left. */}
                <Animated.View
                  style={[
                    styles.layer,
                    {
                      left: dropW * 0.3 - glint / 2,
                      top: dropH * 0.28 - glint / 2,
                      opacity: anim.glintOpacity,
                      transform: [{ scale: anim.glintScale }, { rotate: anim.glintSpin }],
                    },
                  ]}
                >
                  <Svg width={glint} height={glint} viewBox="0 0 40 40">
                    <Path
                      d="M20 0C21.2 13 27 18.8 40 20C27 21.2 21.2 27 20 40C18.8 27 13 21.2 0 20C13 18.8 18.8 13 20 0Z"
                      fill="#FFFFFF"
                    />
                  </Svg>
                </Animated.View>
              </Animated.View>
            </View>

            <Animated.View
              style={{
                marginTop: lotus * 0.13,
                opacity: anim.nameOpacity,
                transform: [{ translateY: anim.nameY }],
              }}
            >
              <Animated.View style={{ opacity: glide.name }}>
                <BrandName width={nameWidth} />
              </Animated.View>
            </Animated.View>
          </Animated.View>
        </Pressable>
      </Animated.View>
    </>
  );
}

/** The splash's colour spills over every edge, so the app can't peek out while the bars change. */
const SPILL = 120;

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -SPILL,
    bottom: -SPILL,
    backgroundColor: SPLASH_BACKGROUND,
    zIndex: 1000,
    elevation: 1000,
    shadowColor: 'transparent',
  },
  stage: { position: 'absolute', left: 0, right: 0, bottom: SPILL },
  fill: { ...StyleSheet.absoluteFillObject },
  centre: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  layer: { position: 'absolute' },
  star: { position: 'absolute', backgroundColor: '#FFFFFF' },
  ring: { flex: 1, borderWidth: 2, borderColor: '#9BAEF5' },
  water: { position: 'absolute', left: 0, bottom: 36 },
  mark: { width: '100%', height: '100%' },
});
