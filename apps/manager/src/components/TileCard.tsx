import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, spacing, typography, type IconStore } from '@mana/ui';

/** Four across, or as many as there are if fewer; three when that fills every row (6, 9). */
function columnsFor(count: number): number {
  if (count <= 4) return Math.max(1, count);
  return count % 4 !== 0 && count % 3 === 0 ? 3 : 4;
}

/** A white card of picture buttons, in even rows. */
export function TileCard({ title, children }: { title?: string; children: React.ReactNode }) {
  const tiles = React.Children.toArray(children);
  const width = `${100 / columnsFor(tiles.length)}%` as const;
  return (
    <View style={styles.card}>
      {title ? (
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      <View style={styles.grid}>
        {tiles.map((tile, i) => (
          <View key={i} style={{ width }}>
            {tile}
          </View>
        ))}
      </View>
    </View>
  );
}

/** One picture button: its icon, a word or two, and a number when something there needs a look. */
export function Tile({
  Icon,
  label,
  hint,
  badge = 0,
  danger,
  onPress,
}: {
  Icon: typeof IconStore;
  label: string;
  /** Read aloud after the label. */
  hint?: string;
  badge?: number;
  danger?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={styles.tile}
      accessibilityRole="button"
      accessibilityLabel={badge > 0 ? `${label}, ${badge}` : label}
      accessibilityHint={hint}
    >
      {({ pressed }) => (
        <>
          <View style={[styles.icon, danger && styles.iconDanger, pressed && styles.pressed]}>
            <Icon size={25} color={danger ? colors.danger : '#3446B4'} />
            {badge > 0 ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText} maxFontSizeMultiplier={1}>
                  {badge > 99 ? '99+' : badge}
                </Text>
              </View>
            ) : null}
          </View>
          <Text
            style={[styles.label, danger && styles.labelDanger]}
            numberOfLines={2}
            maxFontSizeMultiplier={1.15}
          >
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: spacing.md,
    paddingTop: 16,
    paddingBottom: 4,
    paddingHorizontal: 6,
    borderRadius: 22,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: {
    ...typography.heading,
    fontSize: 17,
    letterSpacing: -0.2,
    color: colors.ink,
    paddingHorizontal: 10,
    marginBottom: 14,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  tile: { alignItems: 'center', paddingHorizontal: 3, paddingBottom: 14 },
  icon: {
    width: 58,
    height: 58,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.indigoPale,
  },
  iconDanger: { backgroundColor: colors.dangerPale },
  pressed: { opacity: 0.75, transform: [{ scale: 0.94 }] },
  badge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 22,
    height: 22,
    paddingHorizontal: 5,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.danger,
  },
  badgeText: { fontSize: 11, lineHeight: 14, fontWeight: '800', color: colors.white },
  label: {
    ...typography.label,
    fontSize: 13,
    lineHeight: 17,
    letterSpacing: 0,
    color: colors.ink,
    textAlign: 'center',
    marginTop: 7,
  },
  labelDanger: { color: colors.danger },
});
