import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { colors } from '@mana/ui';

/** Typing a car's number straight onto a number plate. */
export function PlateInput({ value, onChangeText, autoFocus }: { value: string; onChangeText: (t: string) => void; autoFocus?: boolean }) {
  const input = useRef<TextInput>(null);
  useEffect(() => {
    if (!autoFocus) return;
    // Once the sheet has slid up; sooner, the keyboard doesn't open.
    const t = setTimeout(() => input.current?.focus(), 350);
    return () => clearTimeout(t);
  }, [autoFocus]);
  return (
    <View style={styles.plate} collapsable={false}>
      <View style={styles.band}>
        <Text style={styles.ind}>IND</Text>
      </View>
      <TextInput
        ref={input}
        value={value}
        onChangeText={(t) => onChangeText(t.toUpperCase())}
        placeholder="AP39AB1234"
        placeholderTextColor="#C6CDE6"
        style={styles.input}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={15}
        returnKeyType="done"
        accessibilityLabel="Car number"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  plate: { flexDirection: 'row', height: 76, borderRadius: 16, borderWidth: 2.5, borderColor: colors.ink, backgroundColor: colors.white, overflow: 'hidden' },
  band: { width: 40, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 9, backgroundColor: '#243189' },
  ind: { fontSize: 12, fontWeight: '800', letterSpacing: 0.5, color: colors.white },
  input: { flex: 1, padding: 0, paddingHorizontal: 18, fontSize: 32, fontWeight: '800', letterSpacing: 2, color: colors.ink },
});
