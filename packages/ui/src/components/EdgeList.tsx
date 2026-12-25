import React, { type PropsWithChildren, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, spacing, typography } from '../theme';
import { IconChevronRight } from './Icons';

/**
 * The list surface both apps share: a heading over a white rounded card of rows.
 */

/** Heading above a group. */
export function SectionLabel({
  children,
  right,
  style,
}: PropsWithChildren<{ right?: ReactNode; style?: StyleProp<ViewStyle> }>) {
  return (
    <View style={[styles.labelRow, style]}>
      <Text style={styles.label} accessibilityRole="header">
        {children}
      </Text>
      {typeof right === 'string' || typeof right === 'number' ? <Text style={styles.labelRight}>{right}</Text> : right}
    </View>
  );
}

/** White rounded card; each child is a row with a divider under it. */
export function EdgeGroup({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={[styles.group, style]}>
      {rows.map((child, i) => (
        <View key={i} style={i < rows.length - 1 ? styles.divider : undefined}>
          {child}
        </View>
      ))}
    </View>
  );
}

/** The same card with padding, for content that isn't rows: forms, bills, photos. */
export function EdgePanel({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[styles.group, styles.panel, style]}>{children}</View>;
}

interface EdgeRowProps {
  icon?: ReactNode;
  /** Tint behind the icon, when its colour says something; the solid indigo tile otherwise. */
  iconBg?: string;
  title: string;
  subtitle?: string;
  /** Lines the title may wrap to (one by default). */
  titleLines?: number;
  right?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  tone?: 'default' | 'danger' | 'muted';
  disabled?: boolean;
}

export function EdgeRow({
  icon,
  iconBg,
  title,
  subtitle,
  titleLines = 1,
  right,
  onPress,
  chevron = Boolean(onPress),
  tone = 'default',
  disabled,
}: EdgeRowProps) {
  // Indigo on the pale tile, unless the tint says something (blocked, low).
  const plain = iconBg == null || iconBg === colors.indigoPale;
  const tileIcon =
    plain && React.isValidElement<{ color?: string }>(icon) ? React.cloneElement(icon, { color: colors.indigo }) : icon;
  const body = (
    <>
      {icon ? <View style={[styles.iconWrap, plain ? null : { backgroundColor: iconBg }]}>{tileIcon}</View> : null}
      <View style={styles.copy}>
        <Text
          style={[styles.title, tone === 'danger' && styles.titleDanger, tone === 'muted' && styles.titleMuted]}
          numberOfLines={titleLines}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
      {chevron ? <IconChevronRight size={18} /> : null}
    </>
  );

  if (!onPress) return <View style={styles.row}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      android_ripple={{ color: colors.waterPale }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.disabled]}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}
    >
      {body}
    </Pressable>
  );
}

export type PillTone = 'water' | 'amber' | 'teal' | 'slate' | 'danger';

/** Small rounded count / status pill for the right side of a row. */
export function Pill({ label, tone = 'water' }: { label: string; tone?: PillTone }) {
  const palette = PILL_TONES[tone];
  return (
    <View style={[styles.pill, { backgroundColor: palette.bg }]}>
      <Text style={[styles.pillText, { color: palette.fg }]}>{label}</Text>
    </View>
  );
}

/** Round icon button for a row's right side (call, WhatsApp). */
export function RowIconButton({
  icon,
  label,
  onPress,
}: {
  icon: ReactNode;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {icon}
    </Pressable>
  );
}

const PILL_TONES = {
  water: { bg: colors.waterPale, fg: colors.waterDeep },
  amber: { bg: '#FEF3C7', fg: colors.amberDeep },
  teal: { bg: '#CCFBF1', fg: colors.tealDeep },
  slate: { bg: '#F1F5F9', fg: colors.slateDeep },
  danger: { bg: '#FEE2E2', fg: colors.danger },
} as const;

const styles = StyleSheet.create({
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md + 4,
    marginTop: spacing.lg - 4,
    marginBottom: spacing.sm,
  },
  label: { ...typography.heading, flexShrink: 1, fontSize: 17, letterSpacing: -0.2, color: colors.ink },
  labelRight: { ...typography.label, letterSpacing: 0, color: colors.slateDeep },
  group: {
    marginHorizontal: spacing.md,
    borderRadius: 22,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  panel: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    gap: spacing.sm + 4,
  },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: '#EEF1FC',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingHorizontal: spacing.md,
    paddingVertical: 13,
    minHeight: 64,
    backgroundColor: colors.white,
  },
  pressed: { backgroundColor: colors.surface },
  disabled: { opacity: 0.5 },
  iconWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.indigoPale,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: { flex: 1, gap: 2 },
  title: { ...typography.bodyStrong, fontSize: 15.5, fontWeight: '700', color: colors.ink },
  titleDanger: { color: colors.danger },
  titleMuted: { color: colors.slate },
  subtitle: { ...typography.caption, color: colors.slateDeep, fontSize: 13, lineHeight: 18, letterSpacing: 0 },
  pill: {
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  pillText: { ...typography.caption, fontWeight: '700', fontSize: 12, letterSpacing: 0 },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
