import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MIN_REASON_LENGTH, normalizePhone } from '@mana/domain';
import { BottomSheet, Button, IconCheck, Notice, PhoneField, TextField, colors, showToast, spacing, typography } from '@mana/ui';
import { api } from '../../api/client';
import { NumberPlate } from '../NumberPlate';
import { vehicleSizeName } from '../../utils/jobs';
import { cardCall, type CardView } from './cardApi';

type CardCar = NonNullable<CardView['plan']>['cars'][number];

/**
 * The owner gives a card to someone in the family, once in a card's life. The old customer's cars
 * would go on using its washes, so the same sheet then takes them off and asks for the new car.
 */
export function TransferCardSheet({
  cardId,
  visible,
  onClose,
  onDone,
  onAddCar,
}: {
  cardId: string;
  visible: boolean;
  onClose: () => void;
  onDone: (card: CardView) => void;
  onAddCar: () => void;
}) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The card once it's theirs: from here on it's about the cars. */
  const [given, setGiven] = useState<CardView | null>(null);
  const [off, setOff] = useState<string[]>([]);
  const sending = useRef(false);
  useEffect(() => {
    if (!visible) return;
    setPhone('');
    setName('');
    setError(null);
    setGiven(null);
    setOff([]);
  }, [visible]);

  // A car already saved under the new person is theirs: it stays.
  const oldCars: CardCar[] = given?.plan?.cars.filter((c) => c.ownerName != null) ?? [];
  const newName = given?.plan?.customer.name || name.trim();

  const finish = (card: CardView) => {
    onClose();
    if (card.plan && card.plan.cars.length === 0) onAddCar();
  };
  const once = async (work: () => Promise<void>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    await work();
    sending.current = false;
    setBusy(false);
  };

  const give = () =>
    once(async () => {
      const r = await cardCall<{ card: CardView | null }>(
        () => api['member-cards'][':id'].transfer.$post({ param: { id: cardId }, json: { phone, name: name.trim() } }),
        'Couldn’t change the card’s owner.',
      );
      if (!r.ok) return setError(r.message);
      const card = r.body.card;
      if (!card) return onClose();
      onDone(card);
      showToast(`The card is now ${card.plan?.customer.name || name.trim()}’s`, 'success');
      const old = card.plan?.cars.filter((c) => c.ownerName != null) ?? [];
      if (!old.length) return finish(card);
      setOff(old.map((c) => c.vehicleId));
      setGiven(card);
    });

  const takeOff = () =>
    once(async () => {
      let card = given!;
      for (const vehicleId of off) {
        const r = await cardCall<{ card: CardView | null }>(
          () => api['member-cards'][':id'].cars[':vehicleId'].$delete({ param: { id: cardId, vehicleId } }),
          'Couldn’t take the car off.',
        );
        if (!r.ok) {
          // What did come off stays off; the rest is still here to try again.
          setGiven(card);
          setOff((list) => list.filter((id) => card.plan?.cars.some((c) => c.vehicleId === id)));
          return setError(r.message);
        }
        if (r.body.card) card = r.body.card;
        onDone(card);
      }
      showToast(off.length === 1 ? 'Old car taken off' : 'Old cars taken off', 'success');
      finish(card);
    });

  if (given) {
    return (
      <BottomSheet
        visible={visible}
        onClose={onClose}
        dismissable={!busy}
        title={oldCars.length === 1 ? 'Take off the old car?' : 'Take off the old cars?'}
        subtitle={`If a car stays, it can still use ${newName}’s washes.`}
        footer={
          <Button
            label={off.length ? (off.length === 1 ? 'Take it off' : `Take off ${off.length} cars`) : oldCars.length === 1 ? 'Keep it' : 'Keep them all'}
            size="lg"
            loading={busy}
            onPress={() => (off.length ? void takeOff() : onClose())}
          />
        }
      >
        <View style={styles.cars}>
          {oldCars.map((c) => {
            const on = off.includes(c.vehicleId);
            return (
              <Pressable
                key={c.vehicleId}
                disabled={busy}
                onPress={() => setOff(on ? off.filter((x) => x !== c.vehicleId) : [...off, c.vehicleId])}
                style={({ pressed }) => [styles.car, on && styles.carOn, pressed && styles.pressed]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`Take off ${c.registrationNumber}`}
              >
                <View style={styles.copy}>
                  <NumberPlate number={c.registrationNumber} />
                  <Text style={[styles.carText, on && styles.white]} numberOfLines={1}>
                    {vehicleSizeName({ name: c.typeName })} · {c.ownerName}
                  </Text>
                </View>
                <View style={[styles.box, on && styles.boxOn]}>{on ? <IconCheck size={16} color="#243189" /> : null}</View>
              </Pressable>
            );
          })}
          {error ? <Notice tone="danger">{error}</Notice> : null}
        </View>
      </BottomSheet>
    );
  }

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      dismissable={!busy}
      title="Give to a family member"
      subtitle="Only once for a card. Its washes and credit go with it."
      footer={<Button label="Give the card" size="lg" disabled={!/^[6-9]\d{9}$/.test(phone) || !name.trim()} loading={busy} onPress={() => void give()} />}
    >
      <View style={styles.form}>
        <PhoneField digits={phone} onChangeDigits={setPhone} normalize={normalizePhone} label="Their WhatsApp number" autoFocus />
        <TextField label="Name" value={name} onChangeText={setName} autoCapitalize="words" maxLength={80} />
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </View>
    </BottomSheet>
  );
}

const DAYS = [
  { value: '3', label: '3 days' },
  { value: '7', label: '7 days' },
  { value: '15', label: '15 days' },
  { value: '30', label: '30 days' },
] as const;

/** More days for one card, or (no `cardId`) for every running card after the shop was shut. */
export function ExtendSheet({ cardId, visible, onClose, onDone }: { cardId?: string; visible: boolean; onClose: () => void; onDone: (card: CardView | null) => void }) {
  const [days, setDays] = useState<(typeof DAYS)[number]['value']>('7');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!visible) return;
    setDays('7');
    setReason('');
    setError(null);
  }, [visible]);
  const extend = async () => {
    setBusy(true);
    setError(null);
    const json = { days: Number(days), reason: reason.trim() };
    const r = await cardCall<{ card?: CardView | null; cards?: number }>(
      () => (cardId ? api['member-cards'][':id'].extend.$post({ param: { id: cardId }, json }) : api['member-cards']['extend-all'].$post({ json })),
      'Couldn’t add the days.',
    );
    setBusy(false);
    if (!r.ok) return setError(r.message);
    showToast(cardId ? `${days} days added` : `${days} days added to ${r.body.cards ?? 0} cards`, 'success');
    onDone(r.body.card ?? null);
    onClose();
  };
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      dismissable={!busy}
      title={cardId ? 'Give more days' : 'Shop was closed'}
      subtitle={cardId ? undefined : 'Every running card gets the same extra days.'}
      footer={<Button label={`Add ${days} days${cardId ? '' : ' to every card'}`} size="lg" disabled={reason.trim().length < MIN_REASON_LENGTH} loading={busy} onPress={() => void extend()} />}
    >
      <View style={styles.form}>
        <View style={styles.days} accessibilityRole="radiogroup">
          {DAYS.map((d) => {
            const on = days === d.value;
            return (
              <Pressable
                key={d.value}
                onPress={() => setDays(d.value)}
                style={({ pressed }) => [styles.day, on && styles.dayOn, pressed && { opacity: 0.75 }]}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={d.label}
              >
                <Text style={[styles.dayNumber, on && { color: colors.white }]}>{d.value}</Text>
                <Text style={[styles.dayWord, on && { color: '#D5DCFF' }]}>days</Text>
              </Pressable>
            );
          })}
        </View>
        <TextField label="Why?" value={reason} onChangeText={setReason} placeholder={cardId ? 'Customer was travelling' : 'Closed for repairs'} maxLength={200} />
        <Text style={styles.text}>Kept in the card’s history.</Text>
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  days: { flexDirection: 'row', gap: 9 },
  day: { flex: 1, alignItems: 'center', paddingVertical: 11, borderRadius: 18, borderWidth: 1, borderColor: '#D3DBF5', backgroundColor: colors.white },
  dayOn: { backgroundColor: '#243189', borderColor: '#243189' },
  dayNumber: { fontSize: 21, lineHeight: 27, fontWeight: '800', color: colors.ink },
  dayWord: { fontSize: 13, lineHeight: 17, color: colors.slateDeep },
  form: { gap: spacing.md },
  cars: { gap: 10, paddingTop: 6 },
  car: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  carOn: { backgroundColor: '#243189', borderColor: '#243189' },
  copy: { flex: 1, minWidth: 0, gap: 6 },
  carText: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: colors.slateDeep },
  white: { color: colors.white },
  box: { width: 28, height: 28, borderRadius: 9, borderWidth: 2, borderColor: '#C3CDEF', alignItems: 'center', justifyContent: 'center' },
  boxOn: { borderColor: colors.white, backgroundColor: colors.white },
  pressed: { opacity: 0.75 },
  text: { ...typography.caption, color: colors.slateDeep, letterSpacing: 0 },
});
