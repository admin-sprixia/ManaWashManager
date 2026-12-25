import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { PriceSizeKey } from '@mana/domain';
import {
  IconCarSide,
  IconChevronRight,
  VehiclePicture,
  colors,
  spacing,
  typography,
  type IconStore,
} from '@mana/ui';
import { NightArt } from '../art/NightArt';
import { NumberPlate } from '../NumberPlate';
import { SOFT, TILE, look } from '../page/look';

/**
 * The top of a wash: the vehicle, drawn big, with its number plate and how far along it is. Sits
 * straight under a PageHeader.
 */
export function JobHero({
  size,
  title,
  plate,
  note,
  children,
}: {
  /** Its size's picture; null for one that has none (a van, a truck). */
  size: PriceSizeKey | null;
  title: string;
  /** Null for a walk-in. */
  plate: string | null;
  note: string;
  /** Under it, on the night: the steps. */
  children?: React.ReactNode;
}) {
  return (
    <View>
      <NightArt lotus={{ x: -78, foot: -34, h: 170 }} starsFrom={0.5} starsTo={0.55} wave={{ color: colors.surface, depth: 0.5 }} />
      <View style={hero.wrap}>
        <View style={hero.vehicle}>
          <View style={hero.copy}>
            <Text style={hero.title} numberOfLines={2}>
              {title}
            </Text>
            {plate ? <NumberPlate number={plate} size="lg" /> : null}
            <Text style={hero.note}>{note}</Text>
          </View>
          {size ? (
            <VehiclePicture size={size} width={142} tone="dark" behind="#1A2468" />
          ) : (
            <IconCarSide size={76} color={colors.white} />
          )}
        </View>
        {children}
      </View>
    </View>
  );
}

/** A white card, with its name at the top. */
export function JobCard({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <View style={parts.card}>
      {title ? (
        <Text style={parts.title} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

/** One fact as label and value; tappable ones get a chevron. */
export function FactRow({
  label,
  value,
  note,
  tone,
  first,
  onPress,
}: {
  label: string;
  value: string;
  note?: string;
  tone?: 'default' | 'good' | 'warn';
  /** No line above it. */
  first?: boolean;
  onPress?: () => void;
}) {
  const body = (
    <>
      <Text style={parts.factLabel}>{label}</Text>
      <View style={parts.factValueWrap}>
        <Text
          style={[parts.factValue, tone === 'good' && parts.good, tone === 'warn' && parts.warn]}
          numberOfLines={2}
        >
          {value}
        </Text>
        {note ? <Text style={parts.factNote}>{note}</Text> : null}
      </View>
      {onPress ? <IconChevronRight size={16} color={TILE} /> : null}
    </>
  );
  const box = [parts.fact, !first && look.dividerTop];
  if (!onPress) return <View style={box}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [box, pressed && parts.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
    >
      {body}
    </Pressable>
  );
}

/** Something to do about this wash: an icon, what it does and a few words. */
export function ActionRow({
  Icon,
  label,
  note,
  danger,
  first,
  onPress,
}: {
  Icon: typeof IconStore;
  label: string;
  note?: string;
  danger?: boolean;
  first?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [parts.action, !first && look.dividerTop, pressed && parts.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={note}
    >
      <View style={[parts.actionIcon, danger && parts.actionIconDanger]}>
        <Icon size={20} color={danger ? colors.danger : TILE} />
      </View>
      <View style={parts.actionCopy}>
        <Text style={[look.rowTitle, danger && parts.danger]}>{label}</Text>
        {note ? <Text style={look.rowMeta}>{note}</Text> : null}
      </View>
      <IconChevronRight size={16} color={danger ? colors.danger : TILE} />
    </Pressable>
  );
}

const hero = StyleSheet.create({
  wrap: { paddingTop: spacing.sm + 2, paddingHorizontal: spacing.md + 4, paddingBottom: 46, gap: 18 },
  vehicle: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  copy: { flex: 1, minWidth: 0, gap: 10 },
  title: { flex: 1, fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.4, color: colors.white },
  note: { ...typography.body, fontSize: 14.5, color: SOFT },
});

const parts = StyleSheet.create({
  card: { ...look.card, paddingHorizontal: spacing.md, paddingVertical: 6 },
  title: {
    ...typography.heading,
    fontSize: 17,
    letterSpacing: -0.2,
    color: colors.ink,
    paddingTop: 10,
    paddingBottom: 4,
  },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 13 },
  pressed: { opacity: 0.55 },
  factLabel: { ...typography.body, color: colors.slateDeep, fontSize: 14.5, width: 108 },
  factValueWrap: { flex: 1, alignItems: 'flex-end', gap: 2 },
  factValue: {
    ...typography.bodyStrong,
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'right',
  },
  factNote: {
    ...typography.caption,
    color: colors.slateDeep,
    fontSize: 12.5,
    letterSpacing: 0,
    textAlign: 'right',
  },
  good: { color: colors.tealDeep },
  warn: { color: colors.amberDeep },
  action: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 12 },
  actionIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.indigoPale,
  },
  actionIconDanger: { backgroundColor: colors.dangerPale },
  actionCopy: { flex: 1, gap: 1 },
  danger: { color: colors.danger },
});
