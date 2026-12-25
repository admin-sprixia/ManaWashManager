import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { NO_NAME, PRICE_SIZES, isFullPlate, isValidRegistration, normalizeRegistration } from '@mana/domain';
import { BottomSheet, Button, colors, typography, vehicleSizeKey } from '@mana/ui';
import { useAuth } from '../../api/auth';
import { useDirectory } from '../../offline/DirectoryProvider';
import { useVehicleTypes } from '../customers/VehicleFields';
import { NumberPlate } from '../NumberPlate';
import { PlateInput } from '../PlateInput';
import { SizeGrid, sizeChoicesOf, type SizeType } from '../SizeGrid';
import { vehicleSizeName } from '../../utils/jobs';
import type { PickedCar } from './cardApi';

const rank = (t: SizeType) => PRICE_SIZES.findIndex((s) => s.key === vehicleSizeKey(t));

/**
 * A car for a membership card: its plate, and its size when we haven't washed it before. A car
 * saved under someone else is asked about once: a family car stays theirs, a bought one moves.
 */
export function CardCarSheet({
  visible,
  taken,
  buyerId,
  edit,
  plate: startPlate,
  onClose,
  onPicked,
}: {
  visible: boolean;
  taken: readonly string[];
  /** The customer the card is for, when they're saved. */
  buyerId?: string | null;
  /** Correcting this car's size, instead of adding one. */
  edit?: PickedCar | null;
  /** Already typed somewhere else. */
  plate?: string;
  onClose: () => void;
  onPicked: (car: PickedCar) => void;
}) {
  const directory = useDirectory();
  const { canManageTeam } = useAuth();
  const { types } = useVehicleTypes();
  const [plate, setPlate] = useState('');
  const [typeId, setTypeId] = useState<string | null>(null);
  const [fixing, setFixing] = useState(false);
  const [whose, setWhose] = useState<'family' | 'bought' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setPlate(startPlate ?? '');
    setTypeId(null);
    setFixing(false);
    setWhose(null);
    setError(null);
  }, [visible, startPlate]);

  const reg = edit?.registrationNumber ?? normalizeRegistration(plate);
  // Letters and digits: a mobile number typed here by mistake isn't a plate.
  const plateOk = isValidRegistration(reg) && /[A-Z]/.test(reg) && /\d/.test(reg);
  const saved = useMemo(
    () => (plateOk ? directory.entries.find((e) => e.registrationNumber === reg) ?? null : null),
    [plateOk, directory.entries, reg],
  );
  const savedType = types.find((t) => t.id === (saved?.vehicleTypeId ?? edit?.vehicleTypeId)) ?? null;
  const choices = useMemo(() => sizeChoicesOf(types.filter((t) => t.category === 'car')), [types]);
  const picked = types.find((t) => t.id === typeId) ?? (edit && !typeId ? types.find((t) => t.id === edit.vehicleTypeId) : null) ?? savedType;
  const others = !edit && !!saved && saved.customerId !== buyerId;
  const owner = saved?.customerName?.trim() && saved.customerName !== NO_NAME ? saved.customerName.trim() : null;
  const showSizes = !!edit || !savedType || fixing;

  /** One tap finishes it: the size, or whose car it is, is the last thing asked. */
  const done = (size: SizeType | null, owned = whose) => {
    if (!plateOk) return setError('Type the car number first.');
    if (!edit && taken.includes(reg)) return setError('This car is already there.');
    if (others && !owned) return setError('Family car, or bought?');
    const pick = size ?? picked;
    if (!pick) return setError(null);
    if (pick.category !== 'car') return setError('Membership cards are for cars only.');
    const changed = savedType != null && vehicleSizeKey(pick) !== vehicleSizeKey(savedType);
    if (changed && saved && savedType.category === 'car' && rank(pick) < rank(savedType) && !canManageTeam) {
      return setError('Only the owner or manager can make it smaller.');
    }
    const type = changed ? pick : (savedType ?? pick);
    onPicked({
      registrationNumber: reg,
      vehicleTypeId: type.id,
      vehicleName: type.name,
      ...(changed ? { fixSize: true } : {}),
      ...(owned === 'bought' || edit?.bought ? { bought: true } : {}),
    });
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={edit ? 'Which size?' : 'Add a car'}
      subtitle={edit ? undefined : 'No taxis or company cars.'}
      footer={
        !edit && savedType && !others && !fixing ? <Button label="Add this car" size="lg" onPress={() => done(null)} /> : undefined
      }
    >
      <View style={styles.form}>
        {edit ? (
          <NumberPlate number={edit.registrationNumber} size="lg" />
        ) : (
          <PlateInput
            value={plate}
            onChangeText={(t) => {
              setPlate(t);
              // The whole number is there: room for the size and the rest.
              const typed = normalizeRegistration(t);
              if (/BH/.test(typed) ? /BH\d{4}[A-Z]{2}$/.test(typed) : isFullPlate(typed)) Keyboard.dismiss();
              setTypeId(null);
              setFixing(false);
              setWhose(null);
              setError(null);
            }}
            autoFocus={visible && !startPlate}
          />
        )}
        {!edit && savedType ? (
          <View style={styles.known}>
            <View style={styles.copy}>
              <Text style={styles.name}>{vehicleSizeName(savedType)}</Text>
              {others ? (
                <Text style={styles.meta} numberOfLines={1}>
                  {owner ? `${owner}’s car` : 'Another customer’s car'}
                </Text>
              ) : null}
            </View>
            {fixing ? null : (
              <Pressable onPress={() => setFixing(true)} hitSlop={12} accessibilityRole="button">
                <Text style={styles.link}>Wrong size?</Text>
              </Pressable>
            )}
          </View>
        ) : null}
        {others ? (
          <View style={styles.pair} accessibilityRole="radiogroup">
            {(
              [
                { key: 'family', label: 'Family car', note: owner ? `Stays ${owner}’s` : 'Stays theirs' },
                { key: 'bought', label: 'Bought it', note: 'New owner now' },
              ] as const
            ).map((o) => {
              const on = whose === o.key;
              return (
                <Pressable
                  key={o.key}
                  onPress={() => {
                    setWhose(o.key);
                    setError(null);
                    // Its size is known: nothing more to ask.
                    if (savedType && !fixing) done(null, o.key);
                  }}
                  style={({ pressed }) => [styles.choice, on && styles.choiceOn, pressed && styles.pressed]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[styles.choiceText, on && styles.onText]}>{o.label}</Text>
                  <Text style={[styles.meta, on && styles.onText]} numberOfLines={1}>
                    {o.note}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {showSizes ? (
          <View style={!edit && !plateOk ? styles.waiting : null}>
            <SizeGrid
              choices={choices}
              value={picked ? vehicleSizeKey(picked) : null}
              onPick={(vt) => {
                if (plateOk) setTypeId(vt.id);
                done(vt);
              }}
            />
          </View>
        ) : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  form: { gap: 16, paddingTop: 6 },
  known: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 16, paddingVertical: 13, borderRadius: 18, backgroundColor: colors.surface },
  pressed: { opacity: 0.75 },
  waiting: { opacity: 0.45 },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  name: { ...typography.bodyStrong, fontSize: 16, fontWeight: '800', color: colors.ink },
  meta: { fontSize: 13, lineHeight: 18, color: colors.slateDeep },
  link: { fontSize: 14, fontWeight: '700', color: colors.indigo },
  pair: { flexDirection: 'row', gap: 10 },
  choice: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  choiceOn: { backgroundColor: '#243189', borderColor: '#243189' },
  choiceText: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.ink },
  onText: { color: colors.white },
  error: { ...typography.label, color: colors.danger },
});
