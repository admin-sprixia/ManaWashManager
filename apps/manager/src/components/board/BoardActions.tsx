import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { ButtonSkin, IconPlus, IconTag, IconWallet, colors, spacing, typography } from '@mana/ui';

interface BoardActionsProps {
  label: string;
  onPress: () => void;
  /** Gradient of the main button; the hub's indigo unless a lane has its own. */
  tint?: readonly string[];
  /** Sell products, once the shop has any for sale. */
  onSell?: () => void;
  /** Scan or sell a membership card, once the shop sells them. */
  onCard?: () => void;
}

/** The home screen's bottom bar: one big button for a new wash, with Card and Sell beside it. */
export function BoardActions({ label, onPress, tint, onSell, onCard }: BoardActionsProps) {
  const side = [
    onCard ? { label: 'Card', Icon: IconWallet, onPress: onCard } : null,
    onSell ? { label: 'Sell', Icon: IconTag, onPress: onSell } : null,
  ].filter((a): a is NonNullable<typeof a> => a != null);
  return (
    <View style={styles.bar}>
      <View style={styles.row}>
        {side.map((a) => (
          <Pressable
            key={a.label}
            onPress={a.onPress}
            style={({ pressed }) => [styles.side, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={a.label}
          >
            <ButtonSkin tone="light" radius={20} />
            <a.Icon size={21} color={colors.indigo} />
            <Text style={styles.sideText}>{a.label}</Text>
          </Pressable>
        ))}
        <Pressable
          onPress={onPress}
          style={({ pressed }) => [styles.main, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={label}
        >
          <View style={styles.mainFill}>
            {tint ? <LinearGradient colors={[...tint]} style={[StyleSheet.absoluteFill, styles.main]} /> : <ButtonSkin radius={20} />}
            <IconPlus size={22} color={colors.white} />
            <Text style={styles.mainText} numberOfLines={1}>
              {label}
            </Text>
          </View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: spacing.md,
    paddingTop: 14,
    paddingBottom: 12,
    shadowColor: colors.indigo,
    shadowOpacity: 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: -6 },
    elevation: 18,
  },
  // Not stretched right across a tablet.
  row: { flexDirection: 'row', gap: 10, width: '100%', maxWidth: 640, alignSelf: 'center' },
  side: {
    width: 72,
    height: 60,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  sideText: {
    ...typography.label,
    fontSize: 12,
    letterSpacing: 0,
    fontWeight: '600',
    color: colors.ink,
  },
  main: { flex: 1, borderRadius: 20 },
  mainFill: {
    height: 60,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  mainText: { ...typography.bodyStrong, fontSize: 17.5, fontWeight: '600', letterSpacing: 0.1, color: colors.white },
  pressed: { opacity: 0.75 },
});
