import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BUTTON_RADIUS, ButtonSkin, colors, spacing, typography } from '@mana/ui';
import { formatRupees } from '../../utils/format';

interface CheckoutBarProps {
  serviceCount: number;
  subtotal: number;
  discount: number;
  /** What to call the discount in the summary, e.g. "8% coupon". */
  discountLabel?: string;
  total: number;
  /** What's still missing, in plain words. Null when the wash can start. */
  missing: string | null;
  /** What the button does once nothing is missing. */
  startLabel: string;
  submitting: boolean;
  onMissing: () => void;
  onSubmit: () => void;
}

/** Pinned bill and the one main button. Until the wash can start, the button says what's missing and
 * goes there. */
export function CheckoutBar({
  serviceCount,
  subtotal,
  discount,
  discountLabel = 'discount',
  total,
  missing,
  startLabel,
  submitting,
  onMissing,
  onSubmit,
}: CheckoutBarProps) {
  const insets = useSafeAreaInsets();
  const ready = missing == null;

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      {serviceCount > 0 ? (
        <View style={styles.summary} accessible accessibilityLabel={`Total ${formatRupees(total)}`}>
          <Text style={styles.count} numberOfLines={2}>
            {discount > 0 ? `${formatRupees(subtotal)} − ${formatRupees(discount)} ${discountLabel}` : 'Total'}
          </Text>
          <Text style={styles.total}>{formatRupees(total)}</Text>
        </View>
      ) : null}
      {ready ? (
        <Pressable
          onPress={onSubmit}
          disabled={submitting}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`${startLabel}, ${formatRupees(total)}`}
        >
          <ButtonSkin />
          {submitting ? <ActivityIndicator color={colors.white} /> : null}
          <Text style={styles.buttonText}>{submitting ? 'Starting…' : startLabel}</Text>
        </Pressable>
      ) : (
        <Pressable
          onPress={onMissing}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityHint="Goes to what’s missing"
        >
          <ButtonSkin tone="light" />
          <Text style={[styles.buttonText, styles.nextText]} numberOfLines={2}>
            {missing}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: spacing.md,
    paddingTop: 12,
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.border,
  },
  summary: { minWidth: 92, maxWidth: 150, paddingLeft: 4 },
  count: { ...typography.label, fontSize: 13, letterSpacing: 0, color: colors.slateDeep },
  total: { ...typography.title, fontSize: 28, letterSpacing: -0.5, color: colors.ink },
  button: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    minHeight: 58,
    paddingHorizontal: spacing.md,
    borderRadius: BUTTON_RADIUS,
  },
  buttonText: { ...typography.bodyStrong, fontSize: 17.5, fontWeight: '600', letterSpacing: 0.1, color: colors.white },
  nextText: { flexShrink: 1, fontSize: 15.5, fontWeight: '600', textAlign: 'center', color: colors.indigoTile },
  pressed: { opacity: 0.85 },
});
