import React from 'react';
import { Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconChevronLeft, colors, spacing, typography, type IconStore } from '@mana/ui';
import { NightArt } from '../art/NightArt';
import { GLASS_ON, look } from './look';

/** The bar's own sky: the first shades of the night, so it runs straight into a PageHero under it. */
const SKY = [colors.indigo, '#192470', '#172069'] as const;

/** The night bar at the top of a page: back, the page's name, and maybe a button. It stays put while
 * the page scrolls. Put a PageHero straight under it, or set `foot` for a page without one. */
export function PageHeader({
  title,
  onBack,
  right,
  foot,
  children,
}: {
  title: string;
  /** Left out on a page with nowhere to go back to. */
  onBack?: () => void;
  right?: React.ReactNode;
  /** Under the name, on the night: tabs, or steps. */
  children?: React.ReactNode;
  /** Ends in the wave, for a page with no hero. */
  foot?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.bar}>
      <StatusBar barStyle="light-content" />
      {foot ? (
        <NightArt
          lotus={{ x: -96, foot: insets.top + (children ? 58 : 92), h: 104 }}
          sky={SKY}
          starsFrom={0.6}
          wave={{ color: colors.surface, depth: 0.38 }}
        />
      ) : null}
      <View style={[styles.row, { paddingTop: insets.top + spacing.sm }, foot && !children && styles.rowFoot]}>
        {onBack ? (
        <Pressable
          onPress={onBack}
          hitSlop={6}
          style={({ pressed }) => [look.headerBtn, styles.back, pressed && styles.on]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <IconChevronLeft size={21} color={colors.white} />
        </Pressable>
        ) : null}
        <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
        {right}
      </View>
      {children ? <View style={[styles.more, foot && styles.moreFoot]}>{children}</View> : null}
    </View>
  );
}

/** A button for the right of the bar: an icon, a word, or both. */
export function HeaderButton({
  Icon,
  text,
  label,
  onPress,
  disabled,
}: {
  Icon?: typeof IconStore;
  text?: string;
  /** What it does, for a screen reader. */
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      style={({ pressed }) => [look.headerBtn, pressed && styles.on, disabled && styles.off]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {Icon ? <Icon size={18} color={colors.white} /> : null}
      {text ? <Text style={look.headerBtnText}>{text}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: colors.indigo },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: spacing.md + 4,
    paddingBottom: 10,
  },
  rowFoot: { paddingBottom: 34 },
  more: { paddingHorizontal: spacing.md + 4, paddingTop: 2, paddingBottom: 10 },
  moreFoot: { paddingBottom: 36 },
  back: { width: 44, paddingHorizontal: 0 },
  on: { backgroundColor: GLASS_ON },
  off: { opacity: 0.45 },
  title: {
    ...typography.heading,
    flex: 1,
    fontSize: 21,
    letterSpacing: -0.3,
    color: colors.white,
  },
});
