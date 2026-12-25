import React, { forwardRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors, spacing, typography } from '@mana/ui';
import { TILE, look } from '../page/look';

interface FieldRowProps extends TextInputProps {
  label: string;
  prefix?: string;
  last?: boolean;
  trailing?: React.ReactNode;
}

/** One labelled box in a card: its name on the left, what's typed beside it. */
export const FieldRow = forwardRef<TextInput, FieldRowProps>(function FieldRow({ label, prefix, last, trailing, style, ...input }, ref) {
  return (
    <View style={[styles.field, !last && look.divider]}>
      <Text style={styles.label}>{label}</Text>
      {prefix ? <Text style={styles.prefix}>{prefix}</Text> : null}
      <TextInput ref={ref} placeholderTextColor="#A9B3D3" disableFullscreenUI style={[styles.input, style]} accessibilityLabel={label} {...input} />
      {trailing}
    </View>
  );
});

/** Something only some washes need, closed: its name, what it is now, and the word that opens it. */
export function ExtraRow({ label, value, action, onPress }: { label: string; value?: string; action: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.extra, pressed && styles.extraOn]}
      accessibilityRole="button"
      accessibilityLabel={`${action}: ${label}${value ? `, ${value}` : ''}`}
    >
      <Text style={styles.extraLabel}>{label}</Text>
      <Text style={styles.extraValue} numberOfLines={1}>
        {value ?? ''}
      </Text>
      <Text style={styles.action}>{action}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  extra: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 58, paddingHorizontal: spacing.md },
  extraOn: { backgroundColor: colors.surface },
  extraLabel: { fontSize: 16, fontWeight: '700', color: colors.ink },
  extraValue: { flex: 1, fontSize: 15, color: colors.slateDeep },
  action: { fontSize: 15, fontWeight: '700', color: TILE },
  field: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 60, paddingHorizontal: spacing.md, backgroundColor: colors.white },
  label: { ...typography.body, width: 66, fontSize: 15, color: colors.slateDeep },
  prefix: { fontSize: 18, fontWeight: '600', color: colors.slateDeep },
  input: { flex: 1, paddingVertical: 12, paddingHorizontal: 0, fontSize: 18, fontWeight: '700', color: colors.ink },
});
