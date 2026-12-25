import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { formatPhone } from '../format';
import { colors, radius, spacing, typography } from '../theme';
import { IconMinus, IconPlus } from './Icons';

/** Small caption above a field or a group of choices; a red * marks a must-fill field. */
export function FieldLabel({ children, required }: { children: string; required?: boolean }) {
  return (
    <Text style={styles.label}>
      {children}
      {required ? <Text style={styles.required}> *</Text> : null}
    </Text>
  );
}

/** Error in red, else a grey hint, under a field. Keeps its height so the layout doesn't jump. */
export function FieldMessage({ error, hint }: { error?: string | null; hint?: string }) {
  if (error) return <Text style={styles.error}>{error}</Text>;
  return hint ? <Text style={styles.hint}>{hint}</Text> : null;
}

interface PhoneFieldProps {
  /** Up to 10 digits, no spaces. */
  digits: string;
  onChangeDigits: (digits: string) => void;
  /** Turns raw typed text into digits (normalizePhone in @mana/domain strips +91, 0, spaces). */
  normalize: (text: string) => string;
  label?: string;
  error?: string | null;
  hint?: string;
  autoFocus?: boolean;
  editable?: boolean;
  onSubmit?: () => void;
}

/** "+91 | 98765 43210" — the one mobile number box both apps sign in with. */
/** Focus once a sheet has slid in: Android drops it when asked for while the sheet is still moving. */
function useAutoFocus(wanted: boolean | undefined) {
  const input = useRef<TextInput>(null);
  useEffect(() => {
    if (!wanted) return;
    const wait = setTimeout(() => input.current?.focus(), 350);
    return () => clearTimeout(wait);
  }, [wanted]);
  return input;
}

export function PhoneField({
  digits,
  onChangeDigits,
  normalize,
  label = 'Mobile number',
  error,
  hint,
  autoFocus,
  editable = true,
  onSubmit,
}: PhoneFieldProps) {
  const input = useAutoFocus(autoFocus);
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.group}>
      <FieldLabel>{label}</FieldLabel>
      <View collapsable={false} style={[styles.ring, focused && styles.ringOn]}>
      <View style={[styles.phoneBox, focused && styles.focused, error ? styles.errorBorder : null]}>
        <Text style={styles.countryCode}>+91</Text>
        <View style={styles.phoneDivider} />
        <TextInput
          ref={input}
          style={styles.phoneInput}
          keyboardType="phone-pad"
          placeholder="98765 43210"
          placeholderTextColor={colors.slate}
          value={formatPhone(digits)}
          onChangeText={(t) => onChangeDigits(normalize(t).slice(0, 10))}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          maxLength={11}
          editable={editable}
          returnKeyType="go"
          onSubmitEditing={onSubmit}
          disableFullscreenUI
          accessibilityLabel={label}
        />
      </View>
      </View>
      <FieldMessage error={error} hint={hint} />
    </View>
  );
}

interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  error?: string | null;
  hint?: string;
  /** Marks a field the form can go without. */
  optional?: boolean;
  /** Marks a field the form can't go without (a red *). */
  required?: boolean;
}

/** Labelled single- or multi-line text box with focus and error states. */
export const TextField = forwardRef<TextInput, TextFieldProps>(function TextField(
  { label, error, hint, optional, required, multiline, autoFocus, onFocus, onBlur, ...input },
  ref,
) {
  const box = useAutoFocus(autoFocus);
  useImperativeHandle(ref, () => box.current!, [box]);
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.group}>
      <FieldLabel required={required}>{optional ? `${label} (optional)` : label}</FieldLabel>
      <View collapsable={false} style={[styles.ring, focused && styles.ringOn]}>
      <TextInput
        ref={box}
        style={[
          styles.textBox,
          multiline && styles.multiline,
          focused && styles.focused,
          error ? styles.errorBorder : null,
        ]}
        placeholderTextColor={colors.slate}
        multiline={multiline}
        textAlignVertical={multiline ? 'top' : 'center'}
        disableFullscreenUI
        accessibilityLabel={label}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        {...input}
      />
      </View>
      <FieldMessage error={error} hint={hint} />
    </View>
  );
});

interface ChoiceChipsProps<T extends string> {
  label?: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  error?: string | null;
  required?: boolean;
}

/** One answer from a few, as wrapping pills. */
export function ChoiceChips<T extends string>({ label, options, value, onChange, error, required }: ChoiceChipsProps<T>) {
  return (
    <View style={styles.group}>
      {label ? <FieldLabel required={required}>{label}</FieldLabel> : null}
      <View style={styles.chips} accessibilityRole="radiogroup">
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <Pressable
              key={o.value}
              onPress={() => onChange(o.value)}
              style={({ pressed }) => [styles.chip, selected && styles.chipSelected, pressed && styles.chipPressed]}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <FieldMessage error={error} />
    </View>
  );
}

interface CounterProps {
  label: string;
  icon?: React.ReactNode;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max: number;
}

/** A row with − value + for small counts (cars, bikes). */
export function Counter({ label, icon, value, onChange, min = 0, max }: CounterProps) {
  const step = (by: number) => onChange(Math.min(max, Math.max(min, value + by)));
  return (
    <View style={styles.counter}>
      {icon ? <View style={styles.counterIcon}>{icon}</View> : null}
      <Text style={styles.counterLabel}>{label}</Text>
      <Pressable
        onPress={() => step(-1)}
        disabled={value <= min}
        hitSlop={6}
        style={({ pressed }) => [styles.counterButton, value <= min && styles.counterDisabled, pressed && styles.chipPressed]}
        accessibilityRole="button"
        accessibilityLabel={`Fewer ${label.toLowerCase()}`}
      >
        <IconMinus size={18} color={colors.waterDeep} />
      </Pressable>
      <Text style={styles.counterValue} accessibilityLabel={`${value} ${label.toLowerCase()}`}>
        {value}
      </Text>
      <Pressable
        onPress={() => step(1)}
        disabled={value >= max}
        hitSlop={6}
        style={({ pressed }) => [styles.counterButton, value >= max && styles.counterDisabled, pressed && styles.chipPressed]}
        accessibilityRole="button"
        accessibilityLabel={`More ${label.toLowerCase()}`}
      >
        <IconPlus size={18} color={colors.waterDeep} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 7 },
  // A soft indigo halo around the focused field.
  /** Never collapsed: gaining a border on focus would rebuild the box and drop the focus it just got. */
  ring: { borderRadius: 17 },
  ringOn: { borderWidth: 3, borderColor: 'rgba(84,104,212,0.14)', margin: -3 },
  label: {
    fontSize: 13.5,
    color: colors.slateDeep,
    fontWeight: '700',
    letterSpacing: 0,
  },
  required: { color: colors.danger },
  hint: { ...typography.caption, color: colors.slate, letterSpacing: 0, lineHeight: 17 },
  error: { ...typography.label, color: colors.danger, lineHeight: 19 },
  focused: { borderColor: colors.indigo, backgroundColor: colors.white },
  errorBorder: { borderColor: '#FCA5A5', backgroundColor: '#FFF8F8' },
  phoneBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 62,
    borderWidth: 1.5,
    borderColor: '#DDE3FA',
    borderRadius: 14,
    backgroundColor: '#F7F8FF',
    paddingHorizontal: spacing.md,
  },
  countryCode: { ...typography.heading, color: colors.waterInk, fontSize: 20 },
  phoneDivider: { width: 1, height: 26, backgroundColor: colors.border, marginHorizontal: spacing.sm + 4 },
  phoneInput: {
    flex: 1,
    fontSize: 22,
    fontWeight: '700',
    color: colors.waterInk,
    letterSpacing: 1,
    paddingVertical: 0,
  },
  textBox: {
    minHeight: 54,
    borderWidth: 1.5,
    borderColor: '#DDE3FA',
    borderRadius: 14,
    backgroundColor: '#F7F8FF',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    fontSize: 16.5,
    color: colors.ink,
  },
  multiline: { minHeight: 112, paddingTop: 14, lineHeight: 23 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: colors.indigoPale,
  },
  chipSelected: {
    borderColor: colors.indigoTile,
    backgroundColor: '#DDE4FF',
  },
  chipPressed: { opacity: 0.7 },
  chipText: { fontSize: 14.5, fontWeight: '600', color: colors.slateDeep },
  chipTextSelected: { color: colors.indigo, fontWeight: '800' },
  counter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 4,
    paddingVertical: spacing.sm,
  },
  counterIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.sm + 2,
    backgroundColor: colors.waterPale,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterLabel: { ...typography.bodyStrong, color: colors.waterInk, flex: 1 },
  counterButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterDisabled: { opacity: 0.35 },
  counterValue: { ...typography.heading, color: colors.waterInk, minWidth: 28, textAlign: 'center' },
});
