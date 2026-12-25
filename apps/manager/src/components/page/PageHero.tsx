import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, spacing, typography } from '@mana/ui';
import { NightArt } from '../art/NightArt';
import { GLASS, SOFT } from './look';

export type HeroTone = 'plain' | 'good' | 'warn' | 'bad';

export interface HeroStat {
  label: string;
  value: string | number;
}

const TONES: Record<HeroTone, { dot: string; fg: string; bg: string }> = {
  plain: { dot: SOFT, fg: colors.white, bg: '#2B377A' },
  good: { dot: '#5CE0A0', fg: '#B9F6D5', bg: '#17475A' },
  warn: { dot: '#FFC46B', fg: '#FFD9B0', bg: '#4C3C46' },
  bad: { dot: '#FF8A8A', fg: '#FFC9C9', bg: '#532A53' },
};

/** A word or two with a coloured dot: open, closed, short, low. The colour never says it alone. */
export function HeroPill({ label, tone = 'plain' }: { label: string; tone?: HeroTone }) {
  const t = TONES[tone];
  return (
    <View style={[styles.pill, { backgroundColor: t.bg }]}>
      <View style={[styles.dot, { backgroundColor: t.dot }]} />
      <Text style={[styles.pillText, { color: t.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** A few small numbers side by side on the night. */
export function HeroStats({ items }: { items: readonly HeroStat[] }) {
  return (
    <View style={styles.stats}>
      {items.map((s, i) => (
        <View key={s.label} style={[styles.stat, i > 0 && styles.statLine]}>
          <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {s.value}
          </Text>
          <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {s.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** The night under a PageHeader: what this page is about, in one big line, then its small numbers. */
export function PageHero({
  label,
  value,
  note,
  pill,
  right,
  top,
  stats,
  art,
  children,
}: {
  label?: string;
  value?: string;
  note?: string | null;
  pill?: { label: string; tone?: HeroTone } | null;
  /** Beside the label, instead of a pill. */
  right?: React.ReactNode;
  /** Above the words: a period or a row of days. */
  top?: React.ReactNode;
  stats?: readonly HeroStat[];
  /** The page shows its own art at the top: just a glow behind it, no lotus. */
  art?: boolean;
  children?: React.ReactNode;
}) {
  // An amount is drawn big; words are drawn smaller, so they fit.
  const figure = value != null && /^[₹\d−-]/.test(value) && !/[a-z]/i.test(value) && value.length < 14;
  return (
    <View>
      <NightArt
        lotus={art ? { x: 0.5, foot: 215, h: 145 } : { x: -78, foot: -34, h: stats?.length || children || top ? 150 : 104 }}
        glowOnly={art}
        soft={!!stats?.length}
        starsTo={0.55}
        starsFrom={0.5}
        wave={{ color: colors.surface, depth: 0.62 }}
      />
      <View style={styles.hero}>
        {top}
        {label || value || pill || right ? (
          <View>
            <View style={styles.labelRow}>
              <Text style={styles.label} numberOfLines={1}>
                {label}
              </Text>
              {right ?? (pill ? <HeroPill {...pill} /> : null)}
            </View>
            {value ? (
              <Text
                style={figure ? styles.figure : styles.words}
                numberOfLines={figure ? 1 : 2}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
              >
                {value}
              </Text>
            ) : null}
            {note ? <Text style={styles.note}>{note}</Text> : null}
          </View>
        ) : null}
        {children}
        {stats && stats.length > 0 ? <HeroStats items={stats} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    paddingTop: spacing.sm + 2,
    paddingHorizontal: spacing.md + 4,
    paddingBottom: 56,
    gap: spacing.md,
  },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 28 },
  label: { ...typography.body, flex: 1, fontSize: 15, color: SOFT },
  figure: {
    fontSize: 44,
    lineHeight: 54,
    fontWeight: '800',
    letterSpacing: -1.3,
    color: colors.white,
  },
  words: {
    fontSize: 28,
    lineHeight: 36,
    fontWeight: '800',
    letterSpacing: -0.6,
    color: colors.white,
  },
  note: { ...typography.body, fontSize: 14, lineHeight: 20, color: SOFT, marginTop: 1 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 28,
    paddingHorizontal: 11,
    borderRadius: 10,
    flexShrink: 1,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { fontSize: 13, fontWeight: '700' },
  stats: { flexDirection: 'row', paddingVertical: 12, borderRadius: 18, backgroundColor: GLASS },
  stat: { flex: 1, alignItems: 'center', gap: 1, paddingHorizontal: 6 },
  statLine: { borderLeftWidth: 1, borderLeftColor: 'rgba(155,174,245,0.22)' },
  statValue: { fontSize: 18, lineHeight: 24, fontWeight: '800', letterSpacing: -0.3, color: colors.white },
  statLabel: { fontSize: 12.5, lineHeight: 17, color: SOFT },
});
