import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { colors, gradients, radius, typography } from '@mana/ui';

interface FabProps {
  label: string;
  icon: React.ReactNode;
  onPress: () => void;
  /** Collapse to the icon only (Material "extended FAB" behaviour while scrolling). */
  collapsed?: boolean;
  bottom: number;
  /** Gradient; defaults to the brand button. */
  tint?: readonly string[];
}

const SIZE = 60;
const MINI = 48;

/** Primary screen action, pinned bottom-right within easy thumb reach. */
export function Fab({ label, icon, onPress, collapsed = false, bottom, tint }: FabProps) {
  const progress = useRef(new Animated.Value(collapsed ? 0 : 1)).current;
  // Room for the label at 16 pt bold (about 10 pt a letter) plus its left padding.
  const textWidth = Math.max(108, label.length * 10 + 14);

  useEffect(() => {
    Animated.timing(progress, { toValue: collapsed ? 0 : 1, duration: 180, useNativeDriver: false }).start();
  }, [collapsed, progress]);

  const labelWidth = progress.interpolate({ inputRange: [0, 1], outputRange: [0, textWidth] });

  return (
    <View style={[styles.wrap, { bottom }]} pointerEvents="box-none">
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => [styles.shadow, pressed && styles.pressed]}
      >
        <LinearGradient
          colors={(tint ?? gradients.fab) as unknown as string[]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.fab}
        >
          <View style={styles.icon}>{icon}</View>
          <Animated.View style={{ width: labelWidth, opacity: progress, overflow: 'hidden' }}>
            <Text style={styles.label} numberOfLines={1}>
              {label}
            </Text>
          </Animated.View>
        </LinearGradient>
      </Pressable>
    </View>
  );
}



/**
 * A smaller action stacked above the main FAB (e.g. Sell products next to New wash). Collapses to
 * its icon along with the main one.
 */
export function MiniFab({
  label,
  icon,
  onPress,
  collapsed = false,
  bottom,
  color,
}: {
  label: string;
  icon: React.ReactNode;
  onPress: () => void;
  collapsed?: boolean;
  bottom: number;
  color: string;
}) {
  const progress = useRef(new Animated.Value(collapsed ? 0 : 1)).current;
  const textWidth = Math.max(44, label.length * 9 + 10);

  useEffect(() => {
    Animated.timing(progress, { toValue: collapsed ? 0 : 1, duration: 180, useNativeDriver: false }).start();
  }, [collapsed, progress]);

  const labelWidth = progress.interpolate({ inputRange: [0, 1], outputRange: [0, textWidth] });

  return (
    <View style={[styles.wrap, styles.miniWrap, { bottom }]} pointerEvents="box-none">
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => [styles.miniShadow, { shadowColor: color }, pressed && styles.pressed]}
      >
        <View style={[styles.mini, { backgroundColor: color }]}>
          <View style={styles.icon}>{icon}</View>
          <Animated.View style={{ width: labelWidth, opacity: progress, overflow: 'hidden' }}>
            <Text style={styles.miniLabel} numberOfLines={1}>
              {label}
            </Text>
          </Animated.View>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', right: 16 },
  shadow: {
    borderRadius: radius.pill,
    shadowColor: colors.waterDeep,
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  pressed: { transform: [{ scale: 0.96 }] },
  fab: {
    height: SIZE,
    minWidth: SIZE,
    borderRadius: SIZE / 2,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
  },
  icon: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  label: { ...typography.bodyStrong, color: colors.white, fontSize: 16, paddingLeft: 10 },
  // Lines up with the centre of the main FAB above it.
  miniWrap: { right: 16 + (SIZE - MINI) / 2 },
  miniShadow: {
    borderRadius: radius.pill,
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  mini: {
    height: MINI,
    minWidth: MINI,
    borderRadius: MINI / 2,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  miniLabel: { ...typography.bodyStrong, color: colors.white, fontSize: 15, paddingLeft: 8 },
});
