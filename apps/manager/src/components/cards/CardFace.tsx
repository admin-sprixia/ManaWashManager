import React from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { FOUNDER_CARDS, type CardState, type CardTier } from '@mana/domain';
import {
  BRAND_MARK,
  BRAND_MARK_BOX,
  BrandName,
  LOTUS_PETALS,
  colors,
  lotusPetal,
  radius,
  shadow,
  spacing,
  typography,
  waterLines,
} from '@mana/ui';
import { NightArt } from '../art/NightArt';
import { SOFT } from '../page/look';
import { LogoDrop } from './LogoDrop';

interface Tier {
  word: string;
  /** Top left to bottom right, as printed. */
  colors: readonly [string, string, string];
  ink: string;
  soft: string;
  /** Light lettering on it. */
  dark: boolean;
  /** How strong the light in its corner is. */
  glow: number;
}

/** Each card in its own printed colours (branding/membership-card), so it's known without reading. */
export const TIER_LOOK: Record<CardTier, Tier> = {
  blue: {
    word: 'BLUE',
    colors: ['#2A62CF', '#1C4AA8', '#123580'],
    ink: '#FFFFFF',
    soft: '#E1EBFF',
    dark: true,
    glow: 0.3,
  },
  gold: {
    word: 'GOLD',
    colors: ['#F6DC9C', '#E9C276', '#D6A65A'],
    ink: '#231603',
    soft: '#3A2808',
    dark: false,
    glow: 0.55,
  },
  black: {
    word: 'BLACK',
    colors: ['#33343B', '#222328', '#141518'],
    ink: '#FFFFFF',
    soft: '#E4E7EE',
    dark: true,
    glow: 0.16,
  },
  platinum: {
    word: 'PLATINUM',
    colors: ['#E3E6EE', '#C9CED9', '#A9B0C1'],
    ink: '#111842',
    soft: '#20284E',
    dark: false,
    glow: 0.6,
  },
};

/** The white founder card: one design, whichever plan is on it. */
const FOUNDER_LOOK: Tier = {
  word: 'FOUNDER',
  colors: ['#FFFFFF', '#F1F3FF', '#D9DFFA'],
  ink: '#141C5A',
  soft: '#3F4A86',
  dark: false,
  glow: 0,
};
const FOUNDER_PETALS = ['#8C9BE8', '#6A7BDC'] as const;

const STATE: Record<CardState, { label: string; bg: string; fg: string }> = {
  new: { label: 'New, not sold', bg: colors.white, fg: colors.indigo },
  running: { label: 'Running', bg: colors.tealPale, fg: colors.tealDeep },
  finished: { label: 'All washes used', bg: colors.amberPale, fg: colors.amberDeep },
  ended: { label: 'Ended', bg: colors.dangerPale, fg: colors.danger },
  blocked: { label: 'Blocked', bg: colors.danger, fg: colors.white },
};

export function CardStatePill({ state }: { state: CardState }) {
  const s = STATE[state];
  return (
    <View style={[styles.pill, { backgroundColor: s.bg }]}>
      <Text style={[styles.pillText, { color: s.fg }]}>{s.label}</Text>
    </View>
  );
}

/** "3 Express + 3 Basic · 6 months", as on the card. */
export function washesLine(offer: { months: number; washes: readonly { name: string; count: number }[] }): string {
  const washes = offer.washes.map((w) => `${w.count} ${w.name.replace(/ Wash$/, '')}`).join(' + ');
  return `${washes} · ${offer.months === 12 ? '1 year' : `${offer.months} months`}`;
}

/** The card's printed background: its shades, the light, the water lines and the big faint drop. */
function CardArt({ tier, founder, w, h }: { tier: CardTier; founder?: boolean; w: number; h: number }) {
  const id = React.useId().replace(/[^a-zA-Z0-9]/g, '');
  const t = founder ? FOUNDER_LOOK : TIER_LOOK[tier];
  const drop = h * 1.5;
  return (
    <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id={`c${id}`} x1="0" y1="0" x2="0.55" y2="1">
          {t.colors.map((c, i) => (
            <Stop key={c} offset={i / 2} stopColor={c} />
          ))}
        </LinearGradient>
        <RadialGradient id={`g${id}`} gradientUnits="userSpaceOnUse" cx={w * 0.92} cy={-h * 0.05} r={w * 0.72}>
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={t.glow} />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width={w} height={h} fill={`url(#c${id})`} />
      <Rect width={w} height={h} fill={`url(#g${id})`} />
      {founder ? (
        LOTUS_PETALS.map(([angle, len, wid], i) => (
          <Path
            key={angle}
            d={lotusPetal(h * 1.05 * len, h * 1.05 * wid)}
            transform={`translate(${w * 0.72} ${h * 1.1}) rotate(${angle})`}
            fill={FOUNDER_PETALS[i < 4 ? 0 : 1]}
            fillOpacity={0.17}
          />
        ))
      ) : (
        <Path
          d={BRAND_MARK.drop}
          transform={`translate(${w - drop * 0.74} ${-h * 0.06}) scale(${drop / BRAND_MARK_BOX})`}
          fill={t.ink}
          fillOpacity={0.07}
        />
      )}
      {/* Too fine to draw on a list's little card. */}
      {(w < 100 || founder ? [] : waterLines(w * 0.62, h * 0.24, h * 0.44, 6)).map((l, i) => (
        <Path
          key={i}
          d={l.d}
          transform={`translate(${w * 0.4} 0)`}
          fill="none"
          stroke={t.soft}
          strokeWidth={1}
          strokeOpacity={l.opacity * 0.2}
        />
      ))}
    </Svg>
  );
}

/** The plastic card as the customer holds it: its colours, logo, plan and number, and the washes left. */
export function CardFace({
  tier,
  name,
  label,
  detail,
  state,
  holder,
  left,
  total,
  width,
  founder,
}: {
  tier: CardTier;
  name: string;
  /** Its number, "MW 1001"; none on a sample. */
  label?: string;
  /** What's in it: "3 Express + 3 Basic · 6 months". */
  detail?: string;
  state?: CardState;
  /** Whose it is, printed on it. */
  holder?: string;
  left?: number;
  total?: number;
  width?: number;
  /** A founder card: its place of the 50, or true on a sample. */
  founder?: number | true | null;
}) {
  const win = useWindowDimensions();
  const w = width ?? win.width - spacing.md * 2;
  // A bank card's shape.
  const h = Math.round(w / 1.586);
  const t = founder ? FOUNDER_LOOK : TIER_LOOK[tier];
  const word = typeof founder === 'number' ? `${String(founder).padStart(2, '0')} OF ${FOUNDER_CARDS}` : t.word;
  const k = w / 370;
  return (
    <View style={[{ width: w, height: h, borderRadius: 20 * k, backgroundColor: t.colors[1] }, shadow('md')]}>
      <View style={[styles.face, { borderRadius: 20 * k, padding: 20 * k }]}>
        <CardArt tier={tier} founder={!!founder} w={w} h={h} />
        <View style={styles.line}>
          <View style={[styles.brand, { gap: 4 * k, marginVertical: -4 * k, marginLeft: -5 * k }]}>
            <LogoDrop height={38 * k} />
            <BrandName width={142 * k} ink={t.dark ? undefined : '#1B2878'} />
          </View>
          <Text style={{ fontSize: 12.5 * k, fontWeight: '800', letterSpacing: 2.4 * k, color: t.ink }}>{word}</Text>
        </View>
        <View>
          <Text
            style={{ fontSize: 31 * k, lineHeight: 38 * k, fontWeight: '800', letterSpacing: 0.3, color: t.ink }}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {name.toUpperCase()}
          </Text>
          {detail ? <Text style={{ fontSize: 14.5 * k, fontWeight: '600', color: t.soft }}>{detail}</Text> : null}
        </View>
        <View style={[styles.line, styles.bottom]}>
          {label ? (
            <View>
              <Text style={{ fontSize: 10.5 * k, fontWeight: '600', letterSpacing: 1.6 * k, color: t.soft }}>
                MEMBER NO.
              </Text>
              <Text
                style={{
                  fontSize: 21 * k,
                  lineHeight: 27 * k,
                  fontWeight: '800',
                  letterSpacing: 2.4 * k,
                  color: t.ink,
                }}
              >
                {label}
              </Text>
            </View>
          ) : (
            <Text style={{ fontSize: 13.5 * k, fontWeight: '500', color: t.soft }}>Pay once. Shine every time.</Text>
          )}
          {left != null && total != null && state === 'running' ? (
            <View style={styles.count} accessible accessibilityLabel={`${left} of ${total} washes left`}>
              <Text
                style={{ fontSize: 46 * k, lineHeight: 50 * k, fontWeight: '800', letterSpacing: -1, color: t.ink }}
              >
                {left}
              </Text>
              <Text style={{ fontSize: 13 * k, fontWeight: '700', color: t.soft }}>of {total} left</Text>
            </View>
          ) : holder ? (
            <Text style={[styles.holder, { fontSize: 17 * k, lineHeight: 24 * k, color: t.ink }]} numberOfLines={1}>
              {holder}
            </Text>
          ) : state ? (
            <CardStatePill state={state} />
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** The card lying on the night, at the top of its page. */
export function CardStage({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.stage}>
      <NightArt lotus={{ x: -60, foot: -20, h: 190 }} starsTo={0.5} soft wave={{ color: colors.surface, depth: 0.7 }} />
      {children}
    </View>
  );
}

/** A small card for lists. */
export function CardChip({ tier, founder }: { tier: CardTier; founder?: boolean }) {
  return (
    <View style={[styles.chip, founder && styles.chipLine]}>
      <CardArt tier={tier} founder={founder} w={62} h={40} />
      <LogoDrop height={24} />
    </View>
  );
}

/** The washes on the night under the card: the logo's drop for each, a faint print once it's used. */
export function WashDrops({ washes }: { washes: readonly { key: string; name: string; left: number; total: number }[] }) {
  // Drops on a line: a year of one kind takes the width, two even kinds share it, a lone extra needs little.
  const most = Math.max(...washes.map((w) => w.total));
  const rows = most > 3 ? 2 : 1;
  return (
    <View style={styles.kinds}>
      {washes.map((w, i) => {
        const across = Math.ceil(w.total / rows);
        return (
          <View key={w.key} style={[styles.kind, { flex: Math.max(across, 1.6) }, i > 0 && styles.kindLine]} accessible accessibilityLabel={`${w.name}: ${w.left} of ${w.total} left`}>
            <Text style={styles.kindName} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              <Text style={styles.kindLeft}>{w.left}</Text> {w.name.replace(/ Wash$/, '')}
            </Text>
            <View style={styles.drops}>
              {Array.from({ length: w.total }, (_, n) => (
                <View key={n} style={[styles.drop, { width: `${100 / across}%` }, n >= w.left && styles.dropUsed]}>
                  <LogoDrop height={42} />
                </View>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  face: { flex: 1, overflow: 'hidden', justifyContent: 'space-between' },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  bottom: { alignItems: 'flex-end' },
  brand: { flexDirection: 'row', alignItems: 'center', marginLeft: -4 },
  count: { alignItems: 'flex-end' },
  holder: { flexShrink: 1, fontWeight: '700', textAlign: 'right' },
  stage: { alignItems: 'center', paddingTop: 8, paddingBottom: 44 },
  pill: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: radius.pill, alignSelf: 'flex-end' },
  pillText: { ...typography.caption, fontSize: 12.5, fontWeight: '800', letterSpacing: 0 },
  chip: {
    width: 62,
    height: 40,
    borderRadius: 8,
    overflow: 'hidden',
    alignItems: 'flex-start',
    justifyContent: 'center',
    paddingLeft: 5,
  },
  // White on white needs an edge.
  chipLine: { borderWidth: 1, borderColor: '#C9D2F4' },
  kinds: { flexDirection: 'row', alignSelf: 'stretch', marginTop: 20, marginHorizontal: 12 },
  kind: { paddingHorizontal: 6, gap: 9 },
  kindLine: { borderLeftWidth: 1, borderLeftColor: 'rgba(155,174,245,0.25)' },
  kindName: { textAlign: 'center', fontSize: 15, lineHeight: 26, fontWeight: '600', color: SOFT },
  kindLeft: { fontSize: 21, fontWeight: '800', color: colors.white },
  drops: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
  drop: { alignItems: 'center' },
  dropUsed: { opacity: 0.2 },
});
