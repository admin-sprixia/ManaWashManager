import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { CARD_SIZE_NAME } from '@mana/domain';
import { BottomSheet, Button, Notice, colors, showToast } from '@mana/ui';
import { api } from '../../api/client';
import { formatRupees } from '../../utils/format';
import { newId } from '../../utils/id';
import { CardCarSheet } from './CardCarSheet';
import { CardPaySheet } from './CardPaySheet';
import type { PayWay } from '../payment/PayButtons';
import { NumberPlate } from '../NumberPlate';
import { vehicleSizeName } from '../../utils/jobs';
import { cardCall, carJson, type CardView, type CarQuote, type PickedCar } from './cardApi';

type Way = 'now' | 'visit';

/**
 * One more car for a card. The same size or smaller is free (a smaller one saves credit each
 * wash); a bigger one pays the difference for the washes left now, or at each visit.
 */
export function AddCarSheet({ cardId, plates, visible, upgradeFor, buyerId, onClose, onDone }: {
  cardId: string;
  plates: readonly string[];
  visible: boolean;
  /** A bigger car already on the card, now moving the card up. */
  upgradeFor?: PickedCar | null;
  /** Whose card it is. */
  buyerId?: string;
  onClose: () => void;
  onDone: (card: CardView) => void;
}) {
  const [car, setCar] = useState<PickedCar | null>(null);
  const [quote, setQuote] = useState<CarQuote | null>(null);
  const [way, setWay] = useState<Way>('now');
  /** The money is being taken, with the shop's code up to scan. */
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const feeId = useRef(newId());

  useEffect(() => {
    if (!visible) return;
    setCar(upgradeFor ?? null);
    setWay('now');
    setPaying(false);
    setError(null);
    feeId.current = newId();
  }, [visible, upgradeFor]);

  useEffect(() => {
    setQuote(null);
    if (!car || !visible) return;
    let alive = true;
    void cardCall<CarQuote>(() => api['member-cards'][':id'].cars.quote.$post({ param: { id: cardId }, json: carJson(car) }), 'Couldn’t check this car.').then((r) => {
      if (!alive) return;
      if (r.ok) setQuote(r.body);
      else setError(r.message);
    });
    return () => {
      alive = false;
    };
  }, [car, cardId, visible]);

  const payNow = !!quote?.bigger && (way === 'now' || !!upgradeFor);
  const add = async (pay?: PayWay) => {
    if (!car || !quote) return;
    setBusy(true);
    setError(null);
    const r = await cardCall<{ card: CardView | null }>(
      () =>
        api['member-cards'][':id'].cars.$post({
          param: { id: cardId },
          json: { car: carJson(car), ...(payNow && pay ? { upgrade: { id: feeId.current, expectPay: quote.upgradePrice, paymentMethod: pay } } : {}) },
        }),
      'Couldn’t add the car.',
    );
    setBusy(false);
    if (!r.ok) return setError(r.message);
    showToast(upgradeFor ? 'Card moved up to the bigger size' : `${car.registrationNumber} added`, 'success');
    if (r.body.card) onDone(r.body.card);
    onClose();
  };

  if (!car) return <CardCarSheet visible={visible} taken={plates} buyerId={buyerId} onClose={onClose} onPicked={setCar} />;
  if (quote && payNow && paying) {
    return (
      <CardPaySheet
        visible={visible}
        amount={quote.upgradePrice}
        who={`${car.registrationNumber} · ${CARD_SIZE_NAME[quote.carSize]}`}
        busy={busy}
        checking={false}
        error={error}
        split={false}
        onClose={() => {
          setError(null);
          if (!busy) setPaying(false);
        }}
        onPay={(way) => void add(way)}
      />
    );
  }
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      dismissable={!busy}
      title={upgradeFor ? 'Move the card up' : 'Add this car?'}
      footer={
        payNow && quote ? (
          <Button label={`Take ${formatRupees(quote.upgradePrice)}`} size="lg" onPress={() => setPaying(true)} />
        ) : (
          <Button label="Add the car" size="lg" disabled={!quote} loading={busy} onPress={() => void add()} />
        )
      }
    >
      <View style={styles.form}>
        <View style={styles.car}>
          <NumberPlate number={car.registrationNumber} />
          <Text style={styles.size}>{quote ? CARD_SIZE_NAME[quote.carSize] : vehicleSizeName({ name: car.vehicleName })}</Text>
          {quote?.savedUnder && !car.bought ? <Text style={styles.text}>{quote.savedUnder}’s car. It stays theirs.</Text> : null}
        </View>
        {!quote && !error ? <ActivityIndicator color={colors.indigo} /> : null}
        {quote && !quote.bigger ? (
          <View style={styles.free}>
            <Text style={styles.freeTitle}>No extra money</Text>
            {quote.credits.length ? (
              <Text style={styles.freeText}>{`Smaller car: each wash saves ${quote.credits.map((c) => `${formatRupees(c.amount)} on ${shortWash(c.name)}`).join(', ')} for the next card.`}</Text>
            ) : null}
          </View>
        ) : null}
        {quote?.bigger ? (
          <>
            <Text style={styles.ask}>Bigger than the card. Pay the difference:</Text>
            <View style={styles.ways} accessibilityRole="radiogroup">
              <WayBox on={payNow} title="Once, now" lines={[formatRupees(quote.upgradePrice)]} note="For all washes left" onPress={() => setWay('now')} />
              {upgradeFor ? null : (
                <WayBox
                  on={!payNow}
                  title="Each visit"
                  lines={quote.eachVisit.map((e) => `${shortWash(e.name)} ${formatRupees(e.extra)}`)}
                  onPress={() => setWay('visit')}
                />
              )}
            </View>
          </>
        ) : null}
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {!upgradeFor ? <Button label="Pick another car" variant="ghost" onPress={() => { setError(null); setCar(null); }} /> : null}
      </View>
    </BottomSheet>
  );
}

const shortWash = (name: string) => name.replace(/ Wash$/, '');

/** One way to pay the difference, with its money. */
function WayBox({ on, title, lines, note, onPress }: { on: boolean; title: string; lines: string[]; note?: string; onPress: () => void }) {
  const one = lines.length === 1 && !!note;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.way, on && styles.wayOn, pressed && styles.pressed]}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      accessibilityLabel={`${title}, ${lines.join(', ')}`}
    >
      <Text style={[styles.wayTitle, on && styles.soft]}>{title}</Text>
      {lines.map((l) => (
        <Text key={l} style={[one ? styles.wayBig : styles.wayLine, on && styles.white]} numberOfLines={1} adjustsFontSizeToFit>
          {l}
        </Text>
      ))}
      {note ? <Text style={[styles.wayNote, on && styles.soft]}>{note}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14, paddingTop: 2 },
  car: { gap: 4 },
  size: { marginTop: 4, fontSize: 17, lineHeight: 23, fontWeight: '800', color: colors.ink },
  text: { fontSize: 14, lineHeight: 19, color: colors.slateDeep },
  ask: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.ink },
  free: { gap: 3, padding: 15, borderRadius: 18, backgroundColor: colors.tealPale },
  freeTitle: { fontSize: 16.5, lineHeight: 22, fontWeight: '800', color: colors.tealDeep },
  freeText: { fontSize: 14, lineHeight: 20, color: colors.tealDeep },
  ways: { flexDirection: 'row', gap: 10 },
  way: { flex: 1, minHeight: 104, padding: 14, gap: 2, borderRadius: 20, borderWidth: 1, borderColor: '#D3DBF5', backgroundColor: colors.white },
  wayOn: { backgroundColor: '#243189', borderColor: '#243189' },
  wayTitle: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: colors.slateDeep },
  wayBig: { fontSize: 25, lineHeight: 32, fontWeight: '800', letterSpacing: -0.5, color: colors.ink },
  wayLine: { fontSize: 16.5, lineHeight: 25, fontWeight: '800', color: colors.ink },
  wayNote: { fontSize: 13, lineHeight: 18, color: colors.slateDeep },
  soft: { color: '#D5DCFF' },
  white: { color: colors.white },
  pressed: { opacity: 0.75 },
});
