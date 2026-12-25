import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomSheet, Button, ButtonSkin, IconCheck, IconPlus, Notice, colors, spacing } from '@mana/ui';
import { NumberPlate } from '../NumberPlate';
import { look } from '../page/look';
import { vehicleSizeName } from '../../utils/jobs';
import type { CardView } from './cardApi';

type Plan = NonNullable<CardView['plan']>;
export type CardCar = Plan['cars'][number];

/** The cars on a card, side by side, each with its one button: wash it. */
export function CardCars({
  plan,
  running,
  manage,
  onWash,
  onAdd,
  onUpgrade,
  onRemove,
}: {
  plan: Plan;
  running: boolean;
  /** Owner and manager: change the cars. */
  manage: boolean;
  onWash: (c: CardCar) => void;
  onAdd: () => void;
  /** Left out when the card is already the biggest size. */
  onUpgrade?: (c: CardCar) => void;
  /** Resolves to what went wrong, or null. */
  onRemove: (c: CardCar) => Promise<string | null>;
}) {
  const [menu, setMenu] = useState<CardCar | null>(null);
  const left = plan.washesTotal - plan.washesUsed;
  const canAdd = manage && running && plan.cars.length < plan.maxCars;
  return (
    <>
      <View style={styles.head}>
        <Text style={styles.heading}>{running && left > 0 ? 'Which car came today?' : 'Cars'}</Text>
        <Text style={look.rowMeta}>{`${plan.cars.length} of ${plan.maxCars}`}</Text>
      </View>
      <View style={styles.tiles}>
        {plan.cars.map((c) => (
          <View key={c.vehicleId} style={[styles.tile, !(running && (left > 0 || c.usedToday)) && styles.short]}>
            <NumberPlate number={c.registrationNumber} />
            <View style={styles.sizeRow}>
              <Text style={styles.size} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                {vehicleSizeName({ name: c.typeName })}
              </Text>
              {manage && running ? (
                <Pressable onPress={() => setMenu(c)} hitSlop={12} style={({ pressed }) => [styles.dots, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Change ${c.registrationNumber}`}>
                  <View style={styles.dot} />
                  <View style={styles.dot} />
                  <View style={styles.dot} />
                </Pressable>
              ) : null}
            </View>
            {c.ownerName ? (
              <Text style={look.rowMeta} numberOfLines={1}>
                {c.ownerName}
              </Text>
            ) : null}
            {c.bigger ? <Text style={styles.bigger}>Pays the difference</Text> : null}
            {running && (left > 0 || c.usedToday) ? <View style={styles.grow} /> : null}
            {running && c.usedToday ? (
              <View style={styles.done}>
                <IconCheck size={15} color={colors.tealDeep} />
                <Text style={styles.doneText}>Used today</Text>
              </View>
            ) : running && left > 0 ? (
              <Pressable
                onPress={() => onWash(c)}
                style={({ pressed }) => [styles.wash, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={c.openWash ? `Use the card for ${c.registrationNumber}’s wash` : `Wash ${c.registrationNumber}`}
              >
                <ButtonSkin radius={14} />
                <Text style={styles.washText}>{c.openWash ? 'Use card' : 'Wash'}</Text>
              </Pressable>
            ) : null}
          </View>
        ))}
        {canAdd ? (
          <Pressable onPress={onAdd} style={({ pressed }) => [styles.tile, styles.add, plan.cars.length % 2 === 0 && styles.addLine, pressed && styles.pressed]} accessibilityRole="button">
            <IconPlus size={22} color={colors.indigo} />
            <Text style={styles.addText}>Add a car</Text>
          </Pressable>
        ) : null}
      </View>
      {!plan.cars.length ? <Text style={look.help}>No car on the card now. The washes wait for the new car.</Text> : null}
      <CarMenu car={menu} plan={plan} onClose={() => setMenu(null)} onUpgrade={onUpgrade} onRemove={onRemove} />
    </>
  );
}

/** What can be changed about one car on the card. */
function CarMenu({
  car,
  plan,
  onClose,
  onUpgrade,
  onRemove,
}: {
  car: CardCar | null;
  plan: Plan;
  onClose: () => void;
  onUpgrade?: (c: CardCar) => void;
  onRemove: (c: CardCar) => Promise<string | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Asked once more before the car goes. */
  const [sure, setSure] = useState(false);
  const close = () => {
    setError(null);
    setSure(false);
    onClose();
  };
  const remove = async () => {
    if (!car || busy) return;
    setBusy(true);
    setError(null);
    const message = await onRemove(car);
    setBusy(false);
    if (message) setError(message);
    else close();
  };
  return (
    <BottomSheet visible={!!car} onClose={close} dismissable={!busy} title={sure ? 'Take off this car?' : 'Change this car'}>
      {car ? (
        <View style={styles.menu}>
          <View style={styles.menuCar}>
            <NumberPlate number={car.registrationNumber} />
            <Text style={styles.size}>{vehicleSizeName({ name: car.typeName })}</Text>
          </View>
          {error ? <Notice tone="danger">{error}</Notice> : null}
          {!sure && car.bigger && onUpgrade ? (
            <Button
              label="Pay the difference once"
              size="lg"
              disabled={busy}
              onPress={() => {
                close();
                onUpgrade(car);
              }}
            />
          ) : null}
          {sure ? (
            <>
              <View style={styles.menuBox}>
                <Text style={styles.menuNote}>
                  {car.uses > 0
                    ? `This uses 1 of the card’s 2 car changes. ${plan.carChangesLeft ? `${plan.carChangesLeft} left now.` : 'None left: only the owner can.'}`
                    : 'It never used this card, so it doesn’t count as a car change.'}
                </Text>
              </View>
              <Button label="Yes, take it off" size="lg" loading={busy} onPress={() => void remove()} />
              <Button label="Keep it" size="lg" variant="secondary" disabled={busy} onPress={close} />
            </>
          ) : (
            <Button label="Take off this car" size="lg" variant="secondary" onPress={() => setSure(true)} />
          )}
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingRight: spacing.md + 4 },
  heading: look.section,
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: spacing.md },
  tile: { flexBasis: '46%', flexGrow: 1, minHeight: 142, padding: 14, gap: 2, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  short: { minHeight: 0 },
  grow: { flex: 1, minHeight: 10 },
  sizeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 7 },
  size: { flexShrink: 1, fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.ink },
  bigger: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.amberDeep },
  dots: { flexDirection: 'row', gap: 3.5, paddingVertical: 8, paddingLeft: 6 },
  dot: { width: 4.5, height: 4.5, borderRadius: 3, backgroundColor: colors.indigo },
  wash: { height: 44, alignItems: 'center', justifyContent: 'center' },
  washText: { fontSize: 15.5, fontWeight: '700', color: colors.white },
  done: { height: 44, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: colors.tealPale },
  doneText: { fontSize: 14.5, fontWeight: '700', color: colors.tealDeep },
  pressed: { opacity: 0.75 },
  add: { alignItems: 'center', justifyContent: 'center', gap: 6, borderStyle: 'dashed', borderWidth: 1.5, borderColor: '#A9B7EA', backgroundColor: 'transparent' },
  addLine: { minHeight: 62, flexDirection: 'row' },
  addText: { fontSize: 15.5, fontWeight: '700', color: colors.indigo },
  menu: { gap: 12 },
  menuCar: { gap: 6, marginBottom: 6 },
  menuBox: { padding: 16, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  menuNote: { fontSize: 17, lineHeight: 24, fontWeight: '700', textAlign: 'center', color: colors.ink },
});
