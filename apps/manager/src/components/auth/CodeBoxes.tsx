import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { colors } from '@mana/ui';
import { onNight } from './AuthScreen';

/** The WhatsApp code, one box a digit. One invisible field lies over them, so pasting and autofill work. */
export function CodeBoxes({
  value,
  length,
  onChange,
  error,
  disabled,
}: {
  value: string;
  length: number;
  onChange: (code: string) => void;
  error?: boolean;
  disabled?: boolean;
}) {
  const input = useRef<TextInput>(null);
  // Focused once the step before has gone: Android hides the keyboard when a focused field
  // unmounts, which would undo an autoFocus made in the same frame.
  useEffect(() => {
    const timer = setTimeout(() => input.current?.focus(), 250);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View style={styles.row}>
      {Array.from({ length }, (_, i) => (
        <View
          key={i}
          style={[
            styles.box,
            i < value.length && styles.filled,
            i === value.length && styles.next,
            error && styles.wrong,
          ]}
        >
          <Text style={styles.digit}>{value[i] ?? ''}</Text>
        </View>
      ))}
      <TextInput
        ref={input}
        style={styles.input}
        value={value}
        onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, length))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={length}
        caretHidden
        selectionColor="transparent"
        underlineColorAndroid="transparent"
        editable={!disabled}
        accessibilityLabel="WhatsApp code"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 9 },
  box: {
    flex: 1,
    height: 60,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(155,174,245,0.22)',
    backgroundColor: 'rgba(155,174,245,0.10)',
  },
  filled: { borderColor: 'rgba(155,174,245,0.5)' },
  next: { borderColor: onNight.link },
  wrong: { borderColor: onNight.error },
  digit: { fontSize: 26, fontWeight: '700', color: colors.white },
  input: {
    ...StyleSheet.absoluteFillObject,
    color: 'transparent',
    backgroundColor: 'transparent',
    fontSize: 20,
    padding: 0,
  },
});
