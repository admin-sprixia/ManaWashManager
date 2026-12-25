import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { IconChevronRight, colors, spacing, typography, type IconStore } from '@mana/ui';
import { formatRupees } from '../../utils/format';

type IconType = typeof IconStore;

/** A white card with its title, and a way on when there's more to see. */
export function ReportCard({
  title,
  link,
  onLink,
  children,
}: {
  title: string;
  link?: string;
  onLink?: () => void;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.title}>{title}</Text>
        {link && onLink ? (
          <Pressable
            onPress={onLink}
            hitSlop={12}
            style={styles.linkRow}
            accessibilityRole="button"
            accessibilityLabel={`${title}: ${link}`}
          >
            <Text style={styles.link}>{link}</Text>
            <IconChevronRight size={14} color={colors.indigoBright} />
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** One line of a card: what, how much, and maybe a note under it. */
export function ReportLine({
  Icon,
  label,
  note,
  value,
  valueColor,
  strong,
  first,
  onPress,
}: {
  Icon?: IconType;
  label: string;
  note?: string;
  value: string;
  valueColor?: string;
  strong?: boolean;
  first?: boolean;
  onPress?: () => void;
}) {
  const body = (
    <>
      {Icon ? (
        <View style={styles.icon}>
          <Icon size={18} color={colors.indigo} />
        </View>
      ) : null}
      <View style={styles.flex}>
        <Text style={[styles.label, strong && styles.labelStrong]}>{label}</Text>
        {note ? <Text style={styles.note}>{note}</Text> : null}
      </View>
      <Text
        style={[
          styles.value,
          strong && styles.valueStrong,
          valueColor ? { color: valueColor } : null,
        ]}
      >
        {value}
      </Text>
      {onPress ? <IconChevronRight size={15} color={colors.slate} /> : null}
    </>
  );
  const look = [styles.line, !first && styles.divider];
  return onPress ? (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [look, pressed && styles.pressed]}
      accessibilityRole="button"
    >
      {body}
    </Pressable>
  ) : (
    <View style={look}>{body}</View>
  );
}

interface Slice {
  label: string;
  value: number;
  color: string;
}

const RING = 118;
const STROKE = 17;

/** A ring split between the ways money came in, with the biggest share in the middle. */
function PayRing({ slices }: { slices: Slice[] }) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const top = slices.reduce<Slice | null>((a, b) => (!a || b.value > a.value ? b : a), null);
  const r = (RING - STROKE) / 2;
  const round = 2 * Math.PI * r;
  const shown = slices.filter((s) => s.value > 0);
  const gap = shown.length > 1 ? 3 : 0;
  let at = 0;
  return (
    <View style={styles.ring}>
      <Svg width={RING} height={RING}>
        <G rotation={-90} origin={`${RING / 2}, ${RING / 2}`}>
          <Circle
            cx={RING / 2}
            cy={RING / 2}
            r={r}
            stroke="#E8ECFF"
            strokeWidth={STROKE}
            fill="none"
          />
          {total > 0
            ? shown.map((s) => {
                const len = (s.value / total) * round;
                const from = at;
                at += len;
                return (
                  <Circle
                    key={s.label}
                    cx={RING / 2}
                    cy={RING / 2}
                    r={r}
                    stroke={s.color}
                    strokeWidth={STROKE}
                    fill="none"
                    strokeDasharray={[Math.max(1, len - gap), round]}
                    strokeDashoffset={-from}
                  />
                );
              })
            : null}
        </G>
      </Svg>
      <View style={styles.ringText}>
        <Text style={styles.ringValue}>
          {total > 0 && top ? `${Math.round((top.value / total) * 100)}%` : '–'}
        </Text>
        {total > 0 && top ? <Text style={styles.ringLabel}>{top.label}</Text> : null}
      </View>
    </View>
  );
}

/** Cash, UPI and anything else: the ring, with each amount beside it. */
export function PaySplit({ cash, upi, other }: { cash: number; upi: number; other: number }) {
  const slices: Slice[] = [
    { label: 'Cash', value: cash, color: '#3446B4' },
    { label: 'UPI', value: upi, color: '#8FA3F5' },
    ...(other > 0 ? [{ label: 'Other', value: other, color: '#C9CFE6' }] : []),
  ];
  const total = cash + upi + other;
  return (
    <View style={styles.pay}>
      <PayRing slices={slices} />
      <View style={styles.legend}>
        {slices.map((s) => (
          <View key={s.label} style={styles.legendRow}>
            <View style={[styles.dot, { backgroundColor: s.color }]} />
            <View style={styles.flex}>
              <Text style={styles.legendLabel}>{s.label}</Text>
              <Text style={styles.legendValue}>{formatRupees(s.value)}</Text>
            </View>
            <Text style={styles.legendPct}>
              {total > 0 ? Math.round((s.value / total) * 100) : 0}%
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** A big number with its picture and name. */
export function ReportTile({
  Icon,
  value,
  label,
  note,
}: {
  Icon: IconType;
  value: string;
  label: string;
  note?: string;
}) {
  return (
    <View
      style={styles.tile}
      accessible
      accessibilityLabel={`${label}: ${value}${note ? `, ${note}` : ''}`}
    >
      <View style={styles.tileTop}>
        <Text style={styles.tileValue}>{value}</Text>
        <View style={styles.icon}>
          <Icon size={19} color={colors.indigo} />
        </View>
      </View>
      <Text style={styles.tileLabel}>{label}</Text>
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  card: {
    marginHorizontal: spacing.md,
    paddingHorizontal: spacing.md,
    paddingTop: 15,
    paddingBottom: 8,
    borderRadius: 22,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  title: { ...typography.heading, fontSize: 17, letterSpacing: -0.2, color: colors.ink },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  link: {
    ...typography.label,
    fontSize: 14,
    letterSpacing: 0,
    color: colors.indigoBright,
    fontWeight: '700',
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 52, paddingVertical: 8 },
  divider: { borderTopWidth: 1, borderTopColor: '#EEF1FC' },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.indigoPale,
  },
  label: { ...typography.body, fontSize: 15, color: colors.ink },
  labelStrong: { fontWeight: '700' },
  note: {
    ...typography.caption,
    fontSize: 12.5,
    letterSpacing: 0,
    color: colors.slateDeep,
    marginTop: 1,
  },
  value: { ...typography.bodyStrong, fontSize: 15.5, fontWeight: '700', color: colors.ink },
  valueStrong: { fontSize: 20, fontWeight: '800', letterSpacing: -0.4 },
  ring: { width: RING, height: RING },
  ringText: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  ringValue: { ...typography.heading, fontSize: 22, letterSpacing: -0.5, color: colors.ink },
  ringLabel: { ...typography.caption, fontSize: 12.5, letterSpacing: 0, color: colors.slateDeep },
  pay: { flexDirection: 'row', alignItems: 'center', gap: 20, paddingTop: 8, paddingBottom: 10 },
  legend: { flex: 1, gap: 12 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 11, height: 11, borderRadius: 4 },
  legendLabel: { ...typography.body, fontSize: 13.5, color: colors.slateDeep },
  legendValue: { ...typography.heading, fontSize: 17, letterSpacing: -0.2, color: colors.ink },
  legendPct: { ...typography.label, fontSize: 14, letterSpacing: 0, color: colors.slateDeep },
  tile: {
    flexBasis: '47%',
    flexGrow: 1,
    padding: 14,
    borderRadius: 20,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  tileValue: {
    fontSize: 29,
    lineHeight: 36,
    fontWeight: '800',
    letterSpacing: -0.8,
    color: colors.ink,
  },
  tileLabel: { ...typography.body, fontSize: 14.5, color: colors.ink },
});
