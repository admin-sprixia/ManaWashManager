import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CARD_REPLACEMENT_FEE, CARD_TIER_INFO, type CardTier } from '@mana/domain';
import { BottomSheet, Button, IconCamera, Notice, TextField, colors, showToast, spacing } from '@mana/ui';
import { api } from '../../api/client';
import { formatRupees } from '../../utils/format';
import { newId } from '../../utils/id';
import type { PayWay } from '../payment/PayButtons';
import { CardFace } from './CardFace';
import { CardPaySheet } from './CardPaySheet';
import { cardCall, type CardView } from './cardApi';
import { SCAN_FAILED, scanCard } from './cardScanner';

/**
 * A lost card's washes, cars and credit move to a new card of the same colour; the old one stops for
 * good. There's no spare for a founder card (`founder`): the same one is printed again.
 */
export function LostCardSheet({ cardId, tier, founder, visible, onClose, onDone }: { cardId: string; tier: CardTier; founder?: CardView | null; visible: boolean; onClose: () => void; onDone: (card: CardView) => void }) {
  const [ref, setRef] = useState('');
  const [fee, setFee] = useState<'charge' | 'free'>('charge');
  /** The new card, once it's known to be one that can take over. */
  const [picked, setFound] = useState<CardView | null>(null);
  const found = founder ?? picked;
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const feeId = useRef(newId());

  useEffect(() => {
    if (!visible) return;
    setRef('');
    setFee('charge');
    setFound(null);
    setPaying(false);
    setError(null);
    feeId.current = newId();
  }, [visible]);

  /** Before any money is taken: is it ours, new, and the same colour? */
  const check = async (text: string) => {
    setRef(text);
    setBusy(true);
    setError(null);
    const at = await cardCall<{ cardId: string }>(() => api['member-cards'].find.$get({ query: { ref: text.trim() } }), 'Couldn’t check the new card.');
    const r = at.ok ? await cardCall<{ card: CardView }>(() => api['member-cards'][':id'].$get({ param: { id: at.body.cardId } }), 'Couldn’t check the new card.') : at;
    setBusy(false);
    if (!r.ok) return setError(r.message);
    const card = (r.body as { card: CardView }).card;
    if (card.state !== 'new') return setError(`${card.label} is already used. Take a new card.`);
    if (card.tier !== tier) return setError(`${card.label} is a ${CARD_TIER_INFO[card.tier].colour} card. Take a ${CARD_TIER_INFO[tier].colour} one.`);
    setFound(card);
  };
  const scan = async () => {
    setError(null);
    try {
      const text = await scanCard();
      if (text) await check(text.slice(0, 200));
    } catch {
      setError(SCAN_FAILED);
    }
  };
  const replace = async (pay?: PayWay) => {
    setBusy(true);
    setError(null);
    const r = await cardCall<{ card: CardView | null }>(
      () =>
        api['member-cards'][':id'].replace.$post({
          param: { id: cardId },
          json: { newCard: founder ? founder.label : ref.trim(), ...(pay ? { charge: { id: feeId.current, paymentMethod: pay } } : {}) },
        }),
      'Couldn’t replace the card.',
    );
    setBusy(false);
    if (!r.ok) return setError(r.message);
    showToast(founder ? `Print ${founder.label} again. It works as before.` : `New card ${r.body.card?.label ?? ''} is ready`, 'success');
    if (r.body.card) onDone(r.body.card);
    onClose();
  };

  if (paying && found) {
    return (
      <CardPaySheet
        visible={visible}
        amount={CARD_REPLACEMENT_FEE}
        who={founder ? `${found.label} printed again` : `New card ${found.label}`}
        busy={busy}
        checking={false}
        error={error}
        split={false}
        onClose={() => {
          setError(null);
          if (!busy) setPaying(false);
        }}
        onPay={(way) => void replace(way)}
      />
    );
  }
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      dismissable={!busy}
      title="Lost card"
      subtitle={founder ? 'Print this same card again: same number, same QR. Its washes stay as they are.' : 'Everything moves to a new card. The old one stops for good.'}
      footer={
        !found ? (
          <Button label="Check the card" size="lg" disabled={!ref.trim()} loading={busy} onPress={() => void check(ref)} />
        ) : fee === 'charge' ? (
          <Button label={`Take ${formatRupees(CARD_REPLACEMENT_FEE)}`} size="lg" onPress={() => setPaying(true)} />
        ) : (
          <Button label={founder ? 'Print it free' : 'Give the new card'} size="lg" loading={busy} onPress={() => void replace()} />
        )
      }
    >
      <View style={styles.form}>
        {found ? (
          <>
            <View style={styles.found}>
              <CardFace tier={found.tier} founder={founder?.founder?.no} name={found.name} label={found.label} width={210} />
              {founder ? null : <Pressable
                onPress={() => {
                  setFound(null);
                  setRef('');
                }}
                disabled={busy}
                hitSlop={10}
                accessibilityRole="button"
              >
                <Text style={styles.link}>Another card</Text>
              </Pressable>}
            </View>
            <View style={styles.fees} accessibilityRole="radiogroup">
              {(
                [
                  { key: 'charge', label: formatRupees(CARD_REPLACEMENT_FEE), note: 'New card fee' },
                  { key: 'free', label: 'Free', note: 'No charge this time' },
                ] as const
              ).map((o) => {
                const on = fee === o.key;
                return (
                  <Pressable
                    key={o.key}
                    onPress={() => setFee(o.key)}
                    disabled={busy}
                    style={({ pressed }) => [styles.fee, on && styles.feeOn, pressed && styles.pressed]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.feeText, on && styles.white]}>{o.label}</Text>
                    <Text style={[styles.feeNote, on && styles.soft]}>{o.note}</Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : (
          <>
            <Pressable onPress={() => void scan()} disabled={busy} style={({ pressed }) => [styles.scan, pressed && styles.pressed]} accessibilityRole="button">
              <IconCamera size={26} color={colors.indigo} />
              <Text style={styles.scanText}>Scan a new {CARD_TIER_INFO[tier].colour} card</Text>
            </Pressable>
            <TextField label="Or type its number" value={ref.startsWith('http') ? '' : ref} onChangeText={setRef} placeholder={{ blue: '1005', gold: '2005', black: '3005', platinum: '4005' }[tier]} keyboardType="number-pad" />
          </>
        )}
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.md, paddingTop: 4 },
  scan: { alignItems: 'center', justifyContent: 'center', gap: 9, height: 118, borderRadius: 22, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#A9B7EA', backgroundColor: colors.surface },
  scanText: { fontSize: 16.5, fontWeight: '700', color: colors.indigo },
  found: { alignItems: 'center', gap: 12 },
  link: { fontSize: 14.5, fontWeight: '700', color: colors.indigo },
  fees: { flexDirection: 'row', gap: 10 },
  fee: { flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 18, borderWidth: 1, borderColor: '#D3DBF5', backgroundColor: colors.white },
  feeOn: { backgroundColor: '#243189', borderColor: '#243189' },
  feeText: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: colors.ink },
  feeNote: { fontSize: 13, lineHeight: 18, color: colors.slateDeep },
  white: { color: colors.white },
  soft: { color: '#D5DCFF' },
  pressed: { opacity: 0.75 },
});
