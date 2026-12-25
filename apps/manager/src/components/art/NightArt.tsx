import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import { LOTUS_PAINT, LOTUS_PETALS, STARS, colors, lotusPetal, waterLines } from '@mana/ui';

interface NightArtProps {
  /** The lotus: its foot across the width (0–1, or px from the right edge if negative) and down in px from
   *  the top (from the bottom if negative); and its height. */
  lotus: { x: number; foot: number; h: number };
  /** Top and bottom of the band of water lines, in px; kept clear of the words. */
  water?: readonly [number, number];
  /** How far down stars show (0–1), to keep them away from small words lower down. */
  starsTo?: number;
  /** Ends in a wave over what's below: that colour, and how deep the wave is (1 on sign-in). */
  wave?: { color: string; depth?: number };
  /** The sky, top to bottom; the splash's night indigo unless a lane has its own. */
  sky?: readonly string[];
  /** Where stars start across the width (0–1), to keep them off the words on the left. */
  starsFrom?: number;
  /** A fainter lotus, where numbers sit over it. */
  soft?: boolean;
  /** Only the lotus's glow, where the page has its own art in front. */
  glowOnly?: boolean;
}

const NIGHT = [colors.indigo, colors.nightMid, colors.nightDeep] as const;

/** The splash's night indigo with the membership cards' lotus, as a background: fills its parent. */
export function NightArt({ lotus, water, wave, sky = NIGHT, starsTo = 1, starsFrom = 0, soft, glowOnly }: NightArtProps) {
  const [{ w, h }, setBox] = useState({ w: 0, h: 0 });
  const cx = lotus.x < 0 ? w + lotus.x : lotus.x * w;
  const d = wave?.depth ?? 1;
  const foot = lotus.foot < 0 ? h + lotus.foot : lotus.foot;
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.base]}
      // Rounded up, so no hairline of the plain colour shows at the edges.
      onLayout={(e) =>
        setBox({
          w: Math.ceil(e.nativeEvent.layout.width) + 1,
          h: Math.ceil(e.nativeEvent.layout.height) + 1,
        })
      }
    >
      {w > 0 ? (
        <Svg width={w} height={h}>
          <Defs>
            <LinearGradient id="artBg" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={sky[0]} />
              <Stop offset="0.5" stopColor={sky[1]} />
              <Stop offset="1" stopColor={sky[2]} />
            </LinearGradient>
            <RadialGradient
              id="artGlow"
              gradientUnits="userSpaceOnUse"
              cx={cx}
              cy={foot - lotus.h * 0.45}
              r={lotus.h}
            >
              <Stop offset="0" stopColor="#5468D4" stopOpacity={0.45} />
              <Stop offset="0.5" stopColor="#3445B0" stopOpacity={0.15} />
              <Stop offset="1" stopColor="#3445B0" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={w} height={h} fill="url(#artBg)" />
          <Rect width={w} height={h} fill="url(#artGlow)" />
          {/* The splash's stars, still; over the wave's white they simply don't show. */}
          {STARS.filter(([x, y]) => y <= starsTo && x >= starsFrom).map(([x, y, size], i) => (
            <Circle key={i} cx={x * w} cy={y * h} r={size / 2} fill="#FFFFFF" fillOpacity={0.6} />
          ))}
          {water ? (
            <G fill="none" stroke={colors.indigoSoft} strokeWidth={1}>
              {waterLines(w, water[0], water[1]).map((l, i) => (
                <Path key={i} d={l.d} strokeOpacity={l.opacity * 0.22} />
              ))}
            </G>
          ) : null}
          {glowOnly ? null : LOTUS_PETALS.map(([angle, l, wd]) => (
            <Path
              key={angle}
              d={lotusPetal(lotus.h * l, lotus.h * wd)}
              transform={`translate(${cx} ${foot}) rotate(${angle})`}
              strokeLinejoin="round"
              opacity={soft ? 0.45 : 1}
              {...LOTUS_PAINT}
            />
          ))}
          {wave ? (
            <>
              <Path
                d={`M0 ${h - 40 * d}C${w * 0.22} ${h - 84 * d} ${w * 0.46} ${h - 62 * d} ${w * 0.62} ${h - 34 * d}S${w * 0.9} ${h - 18 * d} ${w} ${h - 58 * d}V${h}H0Z`}
                fill={colors.indigoSoft}
                fillOpacity={0.22}
              />
              <Path
                d={`M0 ${h - 20 * d}C${w * 0.2} ${h - 58 * d} ${w * 0.42} ${h - 46 * d} ${w * 0.6} ${h - 20 * d}S${w * 0.88} ${h} ${w} ${h - 34 * d}V${h + 1}H0Z`}
                fill={wave.color}
              />
            </>
          ) : null}
        </Svg>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ base: { backgroundColor: colors.nightMid } });
