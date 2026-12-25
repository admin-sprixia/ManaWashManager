import React, { memo } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { IconPhone, VehicleArt, colors, showToast, spacing, typography } from '@mana/ui';
import { NumberPlate } from '../NumberPlate';
import { tenDigits } from './customerApi';
import type { SizeType } from '../SizeGrid';

export interface Person {
  id: string;
  name: string;
  phone: string | null;
  plates: string[];
  /** The type of the vehicle that came last, for its picture. */
  typeId: string;
  visits: number;
  last: string | null;
  /** Everything it's found by, in small letters. */
  find: string;
}

function call(phone: string) {
  Linking.openURL(`tel:+91${tenDigits(phone)}`).catch(() => showToast('Couldn’t start a call on this phone.', 'error'));
}

/** One customer: their vehicle, name and plate, and a button that calls them. */
export const CustomerRow = memo(function CustomerRow({
  person: p,
  type,
  when,
  onOpen,
}: {
  person: Person;
  type?: SizeType;
  /** The day they last came, where the heading above doesn't say it. */
  when: string | null;
  onOpen: (id: string) => void;
}) {
  const name = p.name || 'No name';
  const more = p.plates.length - 1;
  const visits = p.visits === 0 ? 'New' : p.visits === 1 ? '1 visit' : `${p.visits} visits`;
  return (
    <Pressable
      onPress={() => onOpen(p.id)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${p.plates.join(', ')}, ${visits}`}
    >
      <VehicleArt name={type?.name ?? ''} bodyKey={type?.bodyKey} category={type?.category} style={styles.art} />
      <View style={styles.copy}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        {p.plates[0] ? (
          <View style={styles.line}>
            <NumberPlate number={p.plates[0]} size="sm" />
            {more > 0 ? <Text style={styles.meta}>+{more}</Text> : null}
          </View>
        ) : null}
        <Text style={styles.meta} numberOfLines={1}>
          {when ? `${visits}  ·  ${when}` : visits}
        </Text>
      </View>
      {p.phone ? (
        <Pressable
          onPress={() => call(p.phone!)}
          hitSlop={8}
          style={({ pressed }) => [styles.call, pressed && styles.callOn]}
          accessibilityRole="button"
          accessibilityLabel={`Call ${name}`}
        >
          <IconPhone size={20} color={colors.indigo} />
        </Pressable>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginHorizontal: spacing.md,
    marginBottom: 10,
    padding: 12,
    borderRadius: 22,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pressed: { backgroundColor: colors.surface },
  art: { width: 84, height: 76, borderRadius: 16 },
  copy: { flex: 1, minWidth: 0, gap: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  name: { ...typography.heading, fontSize: 17, letterSpacing: -0.2, color: colors.ink },
  meta: { fontSize: 13, color: colors.slateDeep },
  call: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#D3DBF5',
    backgroundColor: colors.white,
  },
  callOn: { backgroundColor: colors.indigoPale },
});
