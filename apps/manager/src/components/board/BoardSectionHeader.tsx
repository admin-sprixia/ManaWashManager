import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, spacing, typography } from '@mana/ui';

/** The heading over each list on the home board ("Ready for pickup  3"). */
export function BoardSectionHeader({
  title,
  count,
  tone = 'default',
  action,
}: {
  title: string;
  count?: number;
  /** `alert`: something here needs someone. */
  tone?: 'default' | 'alert';
  action?: { label: string; onPress: () => void };
}) {
  const alert = tone === 'alert';
  return (
    <View style={styles.row}>
      {alert ? <View style={styles.alertDot} /> : null}
      <Text style={[styles.title, alert && styles.titleAlert]}>{title}</Text>
      {count != null ? (
        <Text style={[styles.count, alert && styles.countAlert]}>{count}</Text>
      ) : null}
      {action ? (
        <Pressable
          onPress={action.onPress}
          hitSlop={10}
          style={styles.action}
          accessibilityRole="button"
        >
          <Text style={styles.actionText}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md + 4,
    paddingBottom: spacing.sm + 2,
  },
  alertDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.amber },
  title: { ...typography.heading, fontSize: 16.5, letterSpacing: -0.2, color: colors.ink },
  titleAlert: { color: colors.amberDeep },
  count: {
    ...typography.label,
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: 0,
    color: colors.indigo,
    backgroundColor: colors.indigoPale,
    borderRadius: 10,
    minWidth: 22,
    paddingHorizontal: 7,
    paddingVertical: 2,
    textAlign: 'center',
    overflow: 'hidden',
  },
  countAlert: { color: colors.amberDeep, backgroundColor: colors.amberPale },
  action: { marginLeft: 'auto' },
  actionText: { ...typography.label, fontSize: 13, color: colors.tealDeep, fontWeight: '700' },
});
