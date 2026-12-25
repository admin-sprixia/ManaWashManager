import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { colors, typography } from '@mana/ui';
import { formatRupees } from '../../utils/format';
import { bestBar, type TrendBar } from '../../utils/reportTrend';

const HEIGHT = 104;
const SOFT = '#B4C2FF';

/** Money over the period on the night header: the best bar is lit, and a tap reads out any other. */
export function TrendChart({ bars }: { bars: TrendBar[] }) {
  const best = bestBar(bars);
  const [picked, setPicked] = useState<string | null>(null);
  const grow = useRef(new Animated.Value(0)).current;
  // The same period refreshed keeps its bars; another one grows from the ground.
  const period = `${bars[0]?.key}/${bars.length}`;

  useEffect(() => {
    setPicked(null);
    grow.setValue(0);
    const rise = Animated.timing(grow, {
      toValue: 1,
      duration: 650,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    rise.start();
    return () => rise.stop();
  }, [grow, period]);

  const on = bars.find((b) => b.key === picked) ?? best;
  const top = Math.max(1, best?.revenue ?? 0);
  // Every word under its bar where it fits: 12 months do, 11 hours don't.
  const wordy = bars.some((b) => b.short.length > 3);
  const every = bars.length > 24 ? 5 : bars.length > (wordy ? 8 : 13) ? 2 : 1;
  const gap = bars.length > 20 ? 3 : bars.length > 10 ? 5 : 10;

  return (
    <View>
      <View style={styles.read}>
        {on ? (
          <>
            <Text style={styles.readWhen} numberOfLines={1}>
              {on === best ? 'Best: ' : ''}
              {on.long}
            </Text>
            <Text style={styles.readValue}>
              {formatRupees(on.revenue)} · {on.washes} {on.washes === 1 ? 'wash' : 'washes'}
            </Text>
          </>
        ) : (
          <Text style={styles.readWhen}>No money yet</Text>
        )}
      </View>
      <View style={[styles.bars, { gap }]}>
        {bars.map((b) => {
          const h = b.revenue > 0 ? Math.max(6, (b.revenue / top) * HEIGHT) : 3;
          const lit = b.key === on?.key;
          return (
            <Pressable
              key={b.key}
              onPress={() => setPicked(b.key)}
              style={styles.slot}
              accessibilityRole="button"
              accessibilityLabel={`${b.long}: ${formatRupees(b.revenue)}, ${b.washes} washes`}
            >
              <Animated.View
                style={[
                  styles.bar,
                  { height: h },
                  {
                    transform: [
                      { translateY: grow.interpolate({ inputRange: [0, 1], outputRange: [h, 0] }) },
                    ],
                  },
                ]}
              >
                {b.revenue === 0 ? (
                  <View style={styles.none} />
                ) : (
                  <LinearGradient
                    colors={lit ? ['#FFFFFF', '#AFC0FF'] : ['#6F84E8', '#33449F']}
                    style={styles.fill}
                  />
                )}
              </Animated.View>
            </Pressable>
          );
        })}
      </View>
      <View style={[styles.labels, { gap }]}>
        {bars.map((b, i) => (
          <View key={b.key} style={styles.labelSlot}>
            {i % every === 0 ? (
              <Text style={[styles.label, b.key === on?.key && styles.labelOn]} numberOfLines={1}>
                {b.short}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  read: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  readWhen: { ...typography.body, fontSize: 14, color: SOFT, flexShrink: 1 },
  readValue: {
    ...typography.label,
    fontSize: 14,
    letterSpacing: 0,
    fontWeight: '700',
    color: colors.white,
  },
  bars: { flexDirection: 'row', height: HEIGHT, overflow: 'hidden' },
  slot: { flex: 1, height: HEIGHT, justifyContent: 'flex-end' },
  bar: { width: '100%', maxWidth: 34, alignSelf: 'center' },
  fill: { flex: 1, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  none: { flex: 1, borderRadius: 2, backgroundColor: 'rgba(155,174,245,0.28)' },
  labels: { flexDirection: 'row', marginTop: 7, height: 17 },
  // Words may be wider than their bar.
  labelSlot: { flex: 1, alignItems: 'center', overflow: 'visible' },
  label: { fontSize: 11.5, color: SOFT, width: 44, textAlign: 'center' },
  labelOn: { color: colors.white, fontWeight: '700' },
});
