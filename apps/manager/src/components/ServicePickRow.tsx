import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { colors, spacing, typography, IconCheck } from '@mana/ui';
import { look } from './page/look';

export type ServiceGroup = 'Combos' | 'Wash' | 'Interior' | 'Protect' | 'Add-ons' | 'Other';

export const GROUP_TONE: Record<
  ServiceGroup,
  { bg: string; fg: string; accent: string }
> = {
  Combos: { bg: colors.indigoPale, fg: colors.indigoTile, accent: colors.indigoTile },
  Wash: { bg: colors.indigoPale, fg: '#3446B4', accent: '#3446B4' },
  Interior: { bg: colors.tealPale, fg: '#115E59', accent: '#0D9488' },
  Protect: { bg: colors.indigoPale, fg: colors.indigoTile, accent: colors.indigoTile },
  'Add-ons': { bg: colors.amberPale, fg: '#B45309', accent: '#F59E0B' },
  Other: { bg: colors.surface, fg: '#475569', accent: '#94A3B8' },
};

function GroupIcon({ group, color }: { group: ServiceGroup; color: string }) {
  const stroke = color;
  if (group === 'Combos') {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        <Rect x="4" y="9" width="16" height="11" rx="2" stroke={stroke} strokeWidth={2} fill={stroke} fillOpacity={0.18} />
        <Path d="M4 13 H20 M12 9 V20" stroke={stroke} strokeWidth={2} />
        <Path d="M12 9 C10 5 6.5 6 8 9 M12 9 C14 5 17.5 6 16 9" stroke={stroke} strokeWidth={2} strokeLinecap="round" />
      </Svg>
    );
  }
  if (group === 'Wash') {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        <Path
          d="M12 3 C12 3 6 10 6 14.5 A6 6 0 0 0 18 14.5 C18 10 12 3 12 3 Z"
          stroke={stroke}
          strokeWidth={2}
          fill={stroke}
          fillOpacity={0.2}
        />
      </Svg>
    );
  }
  if (group === 'Interior') {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        <Path d="M4 14 L7 8 H17 L20 14" stroke={stroke} strokeWidth={2} strokeLinejoin="round" />
        <Rect x="3" y="14" width="18" height="4" rx="1.5" stroke={stroke} strokeWidth={2} />
        <Circle cx="8" cy="18.5" r="1.5" fill={stroke} />
        <Circle cx="16" cy="18.5" r="1.5" fill={stroke} />
      </Svg>
    );
  }
  if (group === 'Protect') {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        <Path
          d="M12 3 L19 6.5 V12 C19 16.5 15.5 20 12 21 C8.5 20 5 16.5 5 12 V6.5 L12 3 Z"
          stroke={stroke}
          strokeWidth={2}
          fill={stroke}
          fillOpacity={0.18}
        />
      </Svg>
    );
  }
  if (group === 'Add-ons') {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        <Path d="M12 4 L13.5 9.5 L19 11 L13.5 12.5 L12 18 L10.5 12.5 L5 11 L10.5 9.5 Z" fill={stroke} />
      </Svg>
    );
  }
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="7" stroke={stroke} strokeWidth={2} />
    </Svg>
  );
}

interface ServicePickRowProps {
  name: string;
  group: ServiceGroup;
  priceLabel: string;
  selected: boolean;
  onPress: () => void;
  /** Draw a hairline under the row (omit on the last item). */
  showDivider?: boolean;
  /** Secondary line. Defaults to the group name; pass null to hide it (e.g. under a group heading). */
  meta?: string | null;
  /** Greys the row out with this note in place of the price (e.g. "In combo"). */
  disabledNote?: string;
}

/** One service in a card: tap anywhere on it to add or remove it. */
export function ServicePickRow({
  name,
  group,
  priceLabel,
  selected,
  onPress,
  showDivider = true,
  meta,
  disabledNote,
}: ServicePickRowProps) {
  const tone = GROUP_TONE[group];
  const metaText = meta === undefined ? group : meta;
  const disabled = disabledNote != null;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected, disabled }}
      style={({ pressed }) => [
        styles.row,
        selected && styles.rowSelected,
        showDivider && styles.rowDivider,
        disabled && styles.rowDisabled,
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.check, selected && styles.checkOn]}>{selected ? <IconCheck size={15} color={colors.white} /> : null}</View>
      <View style={[styles.icon, { backgroundColor: selected ? colors.white : tone.bg }]}>
        <GroupIcon group={group} color={tone.accent} />
      </View>
      <View style={styles.copy}>
        <Text style={[styles.name, selected && styles.nameOn]} numberOfLines={2}>
          {name}
        </Text>
        {metaText ? (
          <Text style={[styles.meta, selected && styles.metaOn]} numberOfLines={2}>
            {metaText}
          </Text>
        ) : null}
      </View>
      {disabled ? (
        <View style={styles.note}>
          <Text style={styles.noteText}>{disabledNote}</Text>
        </View>
      ) : (
        <Text style={[styles.price, selected && styles.priceOn]}>{priceLabel}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: spacing.md,
    minHeight: 68,
    backgroundColor: colors.white,
  },
  rowSelected: {
    backgroundColor: colors.indigoPale,
  },
  rowDivider: look.divider,
  pressed: {
    opacity: 0.88,
  },
  rowDisabled: { opacity: 0.5 },
  note: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.indigoPale,
  },
  noteText: { ...typography.caption, fontWeight: '700', color: colors.indigoTile, letterSpacing: 0 },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  name: {
    ...typography.bodyStrong,
    color: colors.waterInk,
    fontSize: 16,
  },
  nameOn: {
    color: colors.waterInk,
  },
  meta: {
    ...typography.caption,
    fontSize: 13,
    letterSpacing: 0,
    color: colors.slateDeep,
  },
  metaOn: {
    color: colors.waterDeep,
  },
  price: { ...typography.bodyStrong, fontSize: 17, fontWeight: '800', color: colors.ink },
  priceOn: { color: colors.indigo },
  check: {
    width: 26,
    height: 26,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.indigoMist,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: {
    backgroundColor: colors.indigoTile,
    borderColor: colors.indigoTile,
  },
});
