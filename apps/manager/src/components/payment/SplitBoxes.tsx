import React from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { colors } from '@mana/ui';

/** Part in cash, part by UPI: type either and the other fills itself, so they always add up to the bill. */
export function SplitBoxes({
  amount,
  upi,
  cash,
  onChange,
  onTyping,
}: {
  amount: number;
  /** What's in each box, in whole rupees as typed. */
  upi: string;
  cash: string;
  onChange: (next: { upi: string; cash: string }) => void;
  /** A box is being typed in, so there's little room for anything else. */
  onTyping: (typing: boolean) => void;
}) {
  const rest = (typed: string) => {
    const left = amount / 100 - Number(typed);
    return typed && left > 0 ? String(left) : '';
  };
  const box = (label: string, value: string, set: (t: string) => void, first = false) => (
    <View style={styles.box}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.line}>
        <Text style={styles.rupee}>₹</Text>
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={(t) => set(t.replace(/[^\d]/g, ''))}
          placeholder="0"
          placeholderTextColor="#A9B3D3"
          keyboardType="number-pad"
          maxLength={6}
          selectTextOnFocus
          autoFocus={first}
          onFocus={() => onTyping(true)}
          accessibilityLabel={`${label} part in rupees`}
        />
      </View>
    </View>
  );
  return (
    <View style={styles.wrap}>
      {box('Cash', cash, (t) => onChange({ cash: t, upi: rest(t) }), true)}
      <Text style={styles.plus}>+</Text>
      {box('UPI', upi, (t) => onChange({ upi: t, cash: rest(t) }))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingTop: 8 },
  box: {
    flex: 1,
    paddingTop: 11,
    paddingBottom: 7,
    paddingHorizontal: 15,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  label: { fontSize: 14, fontWeight: '600', color: colors.slateDeep },
  line: { flexDirection: 'row', alignItems: 'center' },
  rupee: { fontSize: 25, fontWeight: '800', color: colors.ink },
  input: { flex: 1, height: 44, paddingVertical: 0, paddingHorizontal: 3, fontSize: 27, fontWeight: '800', letterSpacing: -0.6, color: colors.ink },
  plus: { fontSize: 22, fontWeight: '700', color: colors.slate },
});
