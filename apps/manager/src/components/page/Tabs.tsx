import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors, spacing, type IconStore } from '@mana/ui';
import { SOFT, TILE } from './look';

export interface TabItem<K extends string> {
  key: K;
  label: string;
  /** A small number after the word; none at 0. */
  count?: number;
  /** The number needs someone, so it's amber. */
  alert?: boolean;
  Icon?: typeof IconStore;
}

const WAVE = 30;
type Box = { x: number; w: number };

/**
 * The app's one kind of tab: just the words, with a little wave of water that glides under the
 * picked one. `night` is for the dark top of a page; `scroll` for more than fit side by side.
 */
export function Tabs<K extends string>({
  items,
  value,
  onChange,
  night,
  scroll,
  inset,
  label,
  style,
}: {
  items: readonly TabItem<K>[];
  value: K | null;
  /** Also called when the picked one is tapped again. */
  onChange: (key: K) => void;
  night?: boolean;
  scroll?: boolean;
  /** Lines up with the page's cards, for tabs that sit straight on a page. */
  inset?: boolean;
  /** What is being picked, for a screen reader. */
  label?: string;
  style?: ViewStyle;
}) {
  const [boxes, setBoxes] = useState<Partial<Record<K, Box>>>({});
  const x = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);
  const scroller = useRef<ScrollView>(null);
  const box = value == null ? undefined : boxes[value];

  useEffect(() => {
    if (!box) return;
    const to = box.x + (box.w - WAVE) / 2;
    if (placed.current) Animated.spring(x, { toValue: to, useNativeDriver: true, speed: 18, bounciness: 7 }).start();
    else x.setValue(to);
    placed.current = true;
    scroller.current?.scrollTo({ x: Math.max(0, box.x - 90), animated: true });
  }, [box, x]);

  const on = night ? colors.white : colors.ink;
  const off = night ? SOFT : colors.slateDeep;
  const row = (
    <View style={styles.row} accessibilityRole="tablist" accessibilityLabel={label}>
      {items.map((t) => {
        const picked = t.key === value;
        const tint = picked ? on : off;
        return (
          <Pressable
            key={t.key}
            onPress={() => onChange(t.key)}
            onLayout={(e) => {
              const { x: left, width: w } = e.nativeEvent.layout;
              setBoxes((b) => (b[t.key]?.x === left && b[t.key]?.w === w ? b : { ...b, [t.key]: { x: left, w } }));
            }}
            style={({ pressed }) => [styles.tab, scroll ? styles.tabScroll : styles.tabFill, pressed && styles.pressed]}
            accessibilityRole="tab"
            accessibilityState={{ selected: picked }}
            accessibilityLabel={t.count ? `${t.label}, ${t.count}` : t.label}
          >
            {t.Icon ? <t.Icon size={17} color={tint} /> : null}
            <Text style={[styles.text, items.length > 4 && !scroll && styles.small, { color: tint }, picked && styles.textOn]} numberOfLines={1}>
              {t.label}
            </Text>
            {t.count ? (
              <View style={[styles.count, night && styles.countNight, t.alert && styles.countAlert]}>
                <Text style={[styles.countText, night && styles.countTextNight, t.alert && styles.countTextAlert]}>
                  {t.count > 99 ? '99+' : t.count}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
      {box ? (
        <Animated.View pointerEvents="none" style={[styles.wave, { transform: [{ translateX: x }] }]}>
          <Svg width={WAVE} height={8} viewBox="0 0 30 8">
            <Path
              d="M2 5C5 1.6 8 1.6 11 4S17 7 20 4 25.6 1.8 28 3.4"
              stroke={night ? '#9FB1FF' : TILE}
              strokeWidth={3.2}
              strokeLinecap="round"
              fill="none"
            />
          </Svg>
        </Animated.View>
      ) : null}
    </View>
  );

  if (!scroll) return <View style={[inset && styles.inset, style]}>{row}</View>;
  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[styles.scroll, style]}
      contentContainerStyle={inset ? styles.scrollInset : null}
      keyboardShouldPersistTaps="handled"
    >
      {row}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  inset: { marginHorizontal: spacing.md },
  scroll: { flexGrow: 0 },
  scrollInset: { paddingHorizontal: spacing.sm },
  row: { flexDirection: 'row', height: 50 },
  tab: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44 },
  tabFill: { flexGrow: 1, flexShrink: 1, paddingHorizontal: 4 },
  tabScroll: { paddingHorizontal: 13 },
  pressed: { opacity: 0.55 },
  text: { flexShrink: 1, fontSize: 16, fontWeight: '600' },
  textOn: { fontWeight: '800' },
  small: { fontSize: 14 },
  count: {
    minWidth: 21,
    height: 21,
    paddingHorizontal: 6,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#DDE4FF',
  },
  countNight: { backgroundColor: 'rgba(155,174,245,0.28)' },
  countAlert: { backgroundColor: colors.amber },
  countText: { fontSize: 12, fontWeight: '800', color: TILE },
  countTextNight: { color: colors.white },
  countTextAlert: { color: colors.ink },
  wave: { position: 'absolute', left: 0, bottom: 2, width: WAVE, height: 8 },
});
