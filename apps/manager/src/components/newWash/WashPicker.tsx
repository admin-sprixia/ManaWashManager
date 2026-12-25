import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { PRICE_SIZES, type PriceSizeKey } from '@mana/domain';
import { colors, spacing, typography } from '@mana/ui';
import type { ServiceGroup } from '../ServicePickRow';

/** The sizes the menu is priced by, in words, with two cars everyone knows. */
export function SizeButtons<T>({
  choices,
  value,
  onPick,
}: {
  choices: readonly { key: PriceSizeKey; vt: T }[];
  value: PriceSizeKey | null;
  onPick: (vt: T) => void;
}) {
  // Three can't sit in pairs: a line each.
  const lines = choices.length === 3;
  return (
    <View style={styles.grid} accessibilityRole="radiogroup">
      {choices.map(({ key, vt }) => {
        const size = PRICE_SIZES.find((s) => s.key === key)!;
        const on = key === value;
        return (
          <Pressable
            key={key}
            onPress={() => onPick(vt)}
            style={({ pressed }) => [styles.box, styles.size, lines && styles.sizeLine, on && styles.boxOn, pressed && styles.pressed]}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${size.name}, like ${size.examples}`}
          >
            <Text style={[styles.sizeName, on && styles.textOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              {size.name}
            </Text>
            <Text style={[styles.small, on && styles.smallOn]} numberOfLines={1}>
              {size.examples.split(', ').filter((_, i) => i % 2 === 0).join(', ')}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface PickItem {
  id: string;
  name: string;
  price: string;
  /** "Last time", "Popular" or what a combo holds. */
  note: string | null;
  /** Already inside the combo that's picked. */
  covered?: boolean;
}

/** "Bike Express Wash" → "Express": the page already says bike and wash. */
const shortName = (name: string) => name.replace(/^Bike /, '').replace(/ Wash$/, '') || name;

/** The menu for this size: washes side by side, anything else in rows under them. */
export function WashPicker({
  groups,
  selected,
  onToggle,
}: {
  groups: readonly { group: ServiceGroup; items: PickItem[] }[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
}) {
  return (
    <View style={styles.groups}>
      {groups.map(({ group, items }) => {
        const side = group === 'Wash';
        return (
          <View key={group} style={styles.group}>
            {groups.length > 1 && !side ? <Text style={styles.groupName}>{group}</Text> : null}
            <View style={side ? styles.grid : styles.rows}>
              {items.map((s) => {
                const on = selected.has(s.id);
                return (
                  <Pressable
                    key={s.id}
                    onPress={() => onToggle(s.id)}
                    disabled={s.covered}
                    style={({ pressed }) => [
                      styles.box,
                      side ? styles.wash : styles.row,
                      on && styles.boxOn,
                      s.covered && styles.off,
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on, disabled: s.covered }}
                    accessibilityLabel={`${s.name}, ${s.price}`}
                  >
                    <View style={side ? styles.middle : styles.copy}>
                      <Text style={[styles.washName, on && styles.textOn]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>
                        {side ? shortName(s.name) : s.name}
                      </Text>
                      {!side && s.note ? <Text style={[styles.small, on && styles.smallOn]}>{s.note}</Text> : null}
                    </View>
                    <Text style={[styles.price, on && styles.textOn]} numberOfLines={1} adjustsFontSizeToFit>
                      {s.covered ? 'In combo' : s.price}
                    </Text>
                    {side ? (
                      <Text style={[styles.small, on && styles.smallOn]} numberOfLines={1}>
                        {s.note ?? ' '}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** Small extras on top of a wash: tap to add, tap again to take off. */
export function AddonButtons({
  addons,
  selected,
  onToggle,
}: {
  addons: readonly { id: string; name: string; price: string | null }[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
}) {
  return (
    <View style={styles.grid}>
      {addons.map((a) => {
        const on = selected.has(a.id);
        return (
          <Pressable
            key={a.id}
            onPress={() => onToggle(a.id)}
            disabled={a.price == null}
            style={({ pressed }) => [styles.box, styles.addon, on && styles.boxOn, a.price == null && styles.off, pressed && styles.pressed]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on, disabled: a.price == null }}
          >
            <Text style={[styles.addonText, on && styles.textOn]}>
              {a.name} {a.price ? `+${a.price}` : ''}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, paddingHorizontal: spacing.md },
  box: { borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  boxOn: { backgroundColor: '#243189', borderColor: '#243189' },
  off: { opacity: 0.5 },
  pressed: { opacity: 0.75 },
  size: { flexBasis: '46%', flexGrow: 1, minHeight: 62, paddingHorizontal: 14, justifyContent: 'center' },
  sizeLine: { flexBasis: '100%', minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  sizeName: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.ink },
  small: { fontSize: 12.5, lineHeight: 17, color: colors.slateDeep },
  smallOn: { color: '#D5DCFF' },
  textOn: { color: colors.white },
  groups: { gap: 14 },
  group: { gap: 8 },
  groupName: { ...typography.label, fontSize: 14, letterSpacing: 0, color: colors.slateDeep, marginHorizontal: spacing.md + 4 },
  rows: { gap: 9, paddingHorizontal: spacing.md },
  wash: { flexBasis: '30%', flexGrow: 1, minHeight: 104, paddingHorizontal: 6, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  middle: { alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: spacing.md, paddingVertical: 10 },
  copy: { flex: 1, minWidth: 0 },
  washName: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.ink },
  price: { fontSize: 22, lineHeight: 29, fontWeight: '800', letterSpacing: -0.5, color: colors.ink },
  addon: { minHeight: 46, paddingHorizontal: 15, justifyContent: 'center' },
  addonText: { fontSize: 15, fontWeight: '700', color: colors.ink },
});
