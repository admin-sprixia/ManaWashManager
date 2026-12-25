import React, { type ReactNode, useRef } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '../theme';
import { BUTTON_RADIUS, ButtonSkin } from './ButtonSkin';

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'md' | 'lg';
  disabled?: boolean;
  loading?: boolean;
  /** Optional leading icon (SVG). Kept outside the label so icons stay crisp. */
  icon?: ReactNode;
}

const TINT = { primary: colors.white, secondary: colors.ink, ghost: colors.indigoTile, danger: colors.danger } as const;

/** Shared button: it sinks a little under the finger. */
export function Button({ label, onPress, variant = 'primary', size = 'md', disabled, loading, icon }: ButtonProps) {
  const scale = useRef(new Animated.Value(1)).current;
  const off = !!disabled && !loading;
  const primary = variant === 'primary';
  const to = (toValue: number) => Animated.spring(scale, { toValue, useNativeDriver: true, speed: 45, bounciness: toValue === 1 ? 5 : 0 }).start();
  const tint = off ? '#8A94BD' : TINT[variant];

  return (
    <Animated.View style={[styles.shell, primary && !off && styles.lift, { transform: [{ scale }] }]}>
      <Pressable
        onPress={onPress}
        onPressIn={() => to(0.97)}
        onPressOut={() => to(1)}
        disabled={disabled || loading}
        style={({ pressed }) => [styles.base, { height: size === 'lg' ? 58 : 50 }, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      >
        {variant === 'ghost' ? null : <ButtonSkin tone={off ? 'off' : primary ? 'deep' : 'light'} />}
        {loading ? (
          <ActivityIndicator color={tint} />
        ) : (
          <View style={styles.row}>
            {icon}
            <Text style={[styles.label, size === 'lg' && styles.labelLg, { color: tint }]}>{label}</Text>
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  shell: { borderRadius: BUTTON_RADIUS },
  lift: {
    backgroundColor: '#18246F',
    shadowColor: '#18246F',
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  base: { borderRadius: BUTTON_RADIUS, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md },
  pressed: { opacity: 0.88 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  label: { fontSize: 16, fontWeight: '600', letterSpacing: 0.1, textAlign: 'center' },
  labelLg: { fontSize: 17 },
});
