import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomSheet, Button, IconClose, IconPlus, colors, radius, spacing, typography } from '@mana/ui';
import { GROUP_TONE, ServicePickRow } from '../ServicePickRow';

export interface AddonChoice {
  id: string;
  name: string;
  description?: string | null;
  /** For this vehicle; null = not priced (can't be picked). */
  price: number | null;
}

const TONE = GROUP_TONE['Add-ons'];

/**
 * New Wash's add-ons (windshield washer liquid, tyre shine…): kept apart from the washes behind
 * one button, picked in a sheet, and listed under it with their prices. An add-on only goes with
 * a wash, so the button waits until one is picked.
 */
export function AddonsPicker({
  addons,
  selected,
  onToggle,
  hasWash,
  formatMoney,
}: {
  addons: AddonChoice[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  hasWash: boolean;
  formatMoney: (paise: number) => string;
}) {
  const [open, setOpen] = useState(false);
  const picked = addons.filter((a) => selected.has(a.id));
  const total = picked.reduce((sum, a) => sum + (a.price ?? 0), 0);
  const disabled = !hasWash && picked.length === 0;

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => setOpen(true)}
        disabled={disabled}
        style={({ pressed }) => [styles.button, disabled && styles.buttonOff, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={picked.length ? `Add-ons, ${picked.length} added` : 'Add-ons'}
        accessibilityHint={disabled ? 'Pick a wash first' : 'Opens the list of add-ons'}
        accessibilityState={{ disabled }}
      >
        <View style={[styles.plus, disabled && styles.plusOff]}>
          <IconPlus size={16} color={colors.white} />
        </View>
        <View style={styles.buttonCopy}>
          <Text style={[styles.buttonTitle, disabled && styles.textOff]}>
            {picked.length ? 'Add more add-ons' : 'Add-ons'}
          </Text>
          <Text style={[styles.buttonMeta, disabled && styles.textOff]} numberOfLines={1}>
            {disabled
              ? 'Pick a wash first'
              : picked.length
                ? `${picked.length} added · ${formatMoney(total)}`
                : `${addons.length} available · ${addons.slice(0, 2).map((a) => a.name).join(', ')}${addons.length > 2 ? '…' : ''}`}
          </Text>
        </View>
        {!disabled ? <Text style={styles.open}>Open</Text> : null}
      </Pressable>

      {picked.length ? (
        <View style={styles.list}>
          {picked.map((a, i) => (
            <View key={a.id} style={[styles.chosen, i < picked.length - 1 && styles.chosenDivider]}>
              <View style={styles.dot} />
              <Text style={styles.chosenName} numberOfLines={1}>
                {a.name}
              </Text>
              <Text style={styles.chosenPrice}>{a.price != null ? formatMoney(a.price) : '—'}</Text>
              <Pressable
                onPress={() => onToggle(a.id)}
                hitSlop={10}
                style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${a.name}`}
              >
                <IconClose size={10} color={colors.white} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      <BottomSheet
        visible={open}
        onClose={() => setOpen(false)}
        title="Add-ons"
        subtitle="Goes on top of the wash. Tap to add or remove."
        footer={
          <Button
            label={picked.length ? `Done · ${picked.length} added · ${formatMoney(total)}` : 'Done'}
            onPress={() => setOpen(false)}
          />
        }
      >
        <View style={styles.sheetList}>
          {addons.map((a, i) => (
            <ServicePickRow
              key={a.id}
              name={a.name}
              group="Add-ons"
              meta={a.description?.trim() || null}
              priceLabel={a.price != null ? `+${formatMoney(a.price)}` : 'No price'}
              selected={selected.has(a.id)}
              onPress={() => onToggle(a.id)}
              showDivider={i < addons.length - 1}
              disabledNote={a.price == null ? 'No price' : undefined}
            />
          ))}
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: spacing.md, marginHorizontal: spacing.md },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm + 4,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: TONE.accent,
    backgroundColor: TONE.bg,
    minHeight: 60,
  },
  buttonOff: { borderColor: colors.border, backgroundColor: '#F1F5F9' },
  pressed: { opacity: 0.75 },
  plus: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: TONE.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusOff: { backgroundColor: colors.slate },
  buttonCopy: { flex: 1, minWidth: 0 },
  buttonTitle: { ...typography.label, fontSize: 15, color: TONE.fg, fontWeight: '800' },
  buttonMeta: { ...typography.caption, fontSize: 12.5, color: TONE.fg, letterSpacing: 0, marginTop: 1 },
  textOff: { color: colors.slateDeep },
  open: { ...typography.caption, fontSize: 13, color: TONE.fg, fontWeight: '800', letterSpacing: 0 },
  list: {
    marginTop: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  chosen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
    minHeight: 48,
  },
  chosenDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: TONE.accent },
  chosenName: { ...typography.body, flex: 1, fontSize: 14.5, color: colors.ink, fontWeight: '600' },
  chosenPrice: { ...typography.label, fontSize: 14, color: colors.ink, fontWeight: '800' },
  remove: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.slate,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: spacing.xs,
  },
  sheetList: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});
