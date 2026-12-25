import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, spacing, typography } from '@mana/ui';
import { PageHero } from './page/PageHero';
import { look } from './page/look';

export const HERO_ALERT = ['#F59E0B', '#D97706', '#92400E'] as const;
export const HERO_TEAL = ['#0F766E', '#0B4F4A', '#062B28'] as const;
export const HERO_DANGER = ['#B91C1C', '#7F1D1D', '#450A0A'] as const;

/** What a page is about, on the night under its PageHeader. */
export function ScreenHero({
  eyebrow,
  title,
  meta,
  chips,
  right,
  children,
}: {
  eyebrow: string;
  title: string;
  meta?: string;
  chips?: { label: string; value: string | number }[];
  right?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <PageHero label={eyebrow} value={title} note={meta} right={right} stats={chips}>
      {children}
    </PageHero>
  );
}

/** A row's icon: indigo on a pale tile, unless its colour says something (paused, low, failed). */
export function rowTile(icon: React.ReactNode, bg?: string) {
  const plain = bg == null || bg === colors.indigoPale;
  return (
    <View style={[look.icon, plain ? null : { backgroundColor: bg }]}>
      {plain && React.isValidElement<{ color?: string }>(icon) ? React.cloneElement(icon, { color: colors.indigo }) : icon}
    </View>
  );
}

/** White rounded card of rows. */
export function Band({ children, style }: { children: React.ReactNode; style?: object }) {
  return <View style={[bandStyles.band, style]}>{children}</View>;
}

export function BandRow({
  icon,
  iconBg,
  title,
  subtitle,
  right,
  last,
  muted,
  onPress,
}: {
  icon?: React.ReactNode;
  iconBg?: string;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  last?: boolean;
  muted?: boolean;
  onPress?: () => void;
}) {
  const body = (
    <>
      {icon != null ? rowTile(icon, iconBg) : null}
      <View style={bandStyles.copy}>
        <Text style={[bandStyles.title, muted && bandStyles.titleMuted]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={bandStyles.meta} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </>
  );

  if (!onPress) {
    return <View style={[bandStyles.row, !last && bandStyles.divider, muted && bandStyles.muted]}>{body}</View>;
  }

  return (
    <Pressable
      onPress={onPress}
      android_ripple={{ color: colors.waterPale }}
      style={({ pressed }) => [
        bandStyles.row,
        !last && bandStyles.divider,
        pressed && bandStyles.pressed,
        muted && bandStyles.muted,
      ]}
      accessibilityRole="button"
    >
      {body}
    </Pressable>
  );
}

export function SectionTitle({ children, meta }: { children: string; meta?: string }) {
  return (
    <View style={bandStyles.sectionWrap}>
      <Text style={bandStyles.section}>{children}</Text>
      {meta ? <Text style={bandStyles.sectionMeta}>{meta}</Text> : null}
    </View>
  );
}

/** Soft info / tip strip under a hero. */
export function TipBand({ children, tone = 'indigo' }: { children: string; tone?: 'indigo' | 'amber' | 'teal' }) {
  const bg = tone === 'amber' ? '#FFFBEB' : tone === 'teal' ? '#F0FDFA' : colors.indigoPale;
  const fg = tone === 'amber' ? colors.amberDeep : tone === 'teal' ? colors.tealDeep : colors.indigo;
  return (
    <View style={[tipStyles.wrap, { backgroundColor: bg }]}>
      <Text style={[tipStyles.text, { color: fg }]}>{children}</Text>
    </View>
  );
}

const bandStyles = StyleSheet.create({
  band: look.card,
  row: look.row,
  divider: look.divider,
  pressed: { backgroundColor: colors.surface },
  muted: { opacity: 0.72 },
  copy: { flex: 1, gap: 3, minWidth: 0 },
  title: look.rowTitle,
  titleMuted: { color: colors.slateDeep },
  meta: look.rowMeta,
  sectionWrap: { marginTop: spacing.sm, gap: 2 },
  section: look.section,
  sectionMeta: look.help,
});

const tipStyles = StyleSheet.create({
  wrap: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    borderRadius: 18,
  },
  text: {
    ...typography.caption,
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0,
    fontWeight: '600',
  },
});
