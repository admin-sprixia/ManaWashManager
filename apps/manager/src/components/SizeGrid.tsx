import React from 'react';
import { StyleSheet, View } from 'react-native';
import { PRICE_SIZES, type PriceSizeKey } from '@mana/domain';
import { spacing, vehicleSizeKey } from '@mana/ui';
import { SizeButtons } from './newWash/WashPicker';

export interface SizeType {
  id: string;
  name: string;
  bodyKey?: string | null;
  category?: string | null;
}

export interface SizeChoice<T extends SizeType> {
  key: PriceSizeKey;
  vt: T;
}

/**
 * The sizes the menu is priced by, each with the branch's vehicle type that stands for it: the first
 * priced one, as on WhatsApp, so a tap on the size gives the same prices as picking the model.
 */
export function sizeChoicesOf<T extends SizeType>(types: readonly T[], priced?: ReadonlySet<string>): SizeChoice<T>[] {
  return PRICE_SIZES.flatMap((size) => {
    const mine = types.filter((t) => vehicleSizeKey(t) === size.key && (!priced || priced.has(t.id)));
    const rank = (t: T) => {
      const at = t.bodyKey ? size.bodyKeys.indexOf(t.bodyKey) : -1;
      return at < 0 ? size.bodyKeys.length : at;
    };
    const vt = [...mine].sort((a, b) => rank(a) - rank(b))[0];
    return vt ? [{ key: size.key, vt }] : [];
  });
}

/** Pick the size by its name, as in New Wash: four big buttons. */
export function SizeGrid<T extends SizeType>({
  choices,
  value,
  onPick,
}: {
  choices: readonly SizeChoice<T>[];
  value: PriceSizeKey | null;
  onPick: (vt: T, key: PriceSizeKey) => void;
}) {
  return (
    <View style={styles.bleed}>
      <SizeButtons choices={choices} value={value} onPick={(vt) => onPick(vt, choices.find((c) => c.vt === vt)!.key)} />
    </View>
  );
}

// The buttons keep a page's side margin; forms and sheets have their own already.
const styles = StyleSheet.create({ bleed: { marginHorizontal: -spacing.md } });
