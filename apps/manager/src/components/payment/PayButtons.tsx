import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { ButtonSkin, IconCash, IconUpi, colors } from '@mana/ui';

export type PayWay = 'cash' | 'upi' | 'other';

/** How long a tapped button takes to fill before the money is recorded: time to stop a wrong tap. */
const FILL_MS = 500;
/** A shaky second tap this soon is the same tap, not a change of mind. */
const SAME_TAP_MS = 350;

const BIG = [
  { way: 'cash', label: 'Cash', Icon: IconCash, tone: 'green', fill: '#063A32' },
  { way: 'upi', label: 'UPI', Icon: IconUpi, tone: 'deep', fill: '#0C1442' },
] as const;

/**
 * Taking money in one tap: Cash or UPI, and it's done. The tapped button fills up for half a
 * second first; tapping it again stops it, and tapping the other one changes to that.
 */
export function PayButtons({
  onPay,
  busy,
  disabled,
  not,
  onBoth,
  other = true,
}: {
  onPay: (way: PayWay) => void;
  /** It is being saved. */
  busy?: boolean;
  disabled?: boolean;
  /** How it's already recorded, so there's no changing to it. */
  not?: PayWay | null;
  /** Part cash, part UPI. */
  onBoth?: () => void;
  other?: boolean;
}) {
  const [armed, setArmed] = useState<PayWay | null>(null);
  const [width, setWidth] = useState(0);
  const fill = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tappedAt = useRef(0);
  const sent = useRef(false);
  const pay = useRef(onPay);
  pay.current = onPay;

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    sent.current = false;
    fill.stopAnimation();
    fill.setValue(0);
    setArmed(null);
  }, [fill]);

  useEffect(() => stop, [stop]);
  // Not saved after all (or no longer allowed): ready for another tap.
  const wasBusy = useRef(false);
  useEffect(() => {
    if (disabled || (wasBusy.current && !busy)) stop();
    wasBusy.current = !!busy;
  }, [busy, disabled, stop]);

  const tap = (way: PayWay) => {
    if (busy || disabled || sent.current) return;
    const now = Date.now();
    if (armed === way) {
      if (now - tappedAt.current > SAME_TAP_MS) stop();
      return;
    }
    stop();
    tappedAt.current = now;
    setArmed(way);
    Animated.timing(fill, { toValue: 1, duration: FILL_MS, easing: Easing.linear, useNativeDriver: true }).start();
    timer.current = setTimeout(() => {
      timer.current = null;
      sent.current = true;
      pay.current(way);
    }, FILL_MS);
  };

  const quiet = [
    onBoth ? { key: 'both', label: 'Cash + UPI', on: false, press: () => (stop(), onBoth()) } : null,
    other && not !== 'other'
      ? {
          key: 'other',
          label: armed === 'other' ? (busy ? 'Saving…' : 'Tap to stop') : 'Card / other',
          on: armed === 'other',
          press: () => tap('other'),
        }
      : null,
  ].filter((q): q is NonNullable<typeof q> => q != null);

  return (
    <View style={[styles.wrap, disabled && styles.off]}>
      <View style={styles.row}>
        {BIG.filter((b) => b.way !== not).map((b) => {
          const on = armed === b.way;
          return (
            <Pressable
              key={b.way}
              onPress={() => tap(b.way)}
              onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
              disabled={disabled || busy}
              style={({ pressed }) => [styles.big, armed && !on ? styles.aside : null, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={on ? `Stop, not ${b.label}` : `Paid by ${b.label}`}
              accessibilityState={{ busy: on, disabled: !!disabled }}
            >
              <ButtonSkin tone={b.tone} radius={24} />
              {on ? (
                <Animated.View
                  style={[
                    StyleSheet.absoluteFill,
                    { backgroundColor: b.fill, transform: [{ translateX: fill.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }] },
                  ]}
                />
              ) : null}
              <View style={styles.disc}>{on && busy ? <ActivityIndicator color={colors.white} /> : <b.Icon size={24} color={colors.white} />}</View>
              <View>
                <Text style={styles.bigText}>{b.label}</Text>
                {on && !busy ? <Text style={styles.stop}>Tap to stop</Text> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      {quiet.length ? (
        <View style={styles.row}>
          {quiet.map((q) => (
            <Pressable
              key={q.key}
              onPress={q.press}
              disabled={disabled || busy}
              style={({ pressed }) => [styles.quiet, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <ButtonSkin tone="light" radius={16} />
              {q.on ? <View style={[StyleSheet.absoluteFill, styles.quietOn]} /> : null}
              <Text style={styles.quietText}>{q.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  off: { opacity: 0.4 },
  row: { flexDirection: 'row', gap: 10 },
  big: { flex: 1, height: 84, borderRadius: 24, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 11 },
  disc: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.13)' },
  aside: { opacity: 0.45 },
  bigText: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.3, color: colors.white },
  stop: { fontSize: 12.5, lineHeight: 16, fontWeight: '600', color: 'rgba(255,255,255,0.85)' },
  quiet: { flex: 1, height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  quietOn: { borderRadius: 16, backgroundColor: '#DDE4FF' },
  quietText: { fontSize: 15.5, fontWeight: '600', color: colors.ink },
  pressed: { opacity: 0.8 },
});
