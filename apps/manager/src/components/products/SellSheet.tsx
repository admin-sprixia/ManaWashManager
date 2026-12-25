import React, { useEffect, useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import type { ProductPaymentMethod } from '@mana/domain';
import { BottomSheet, Button, colors, showToast } from '@mana/ui';
import { useSync } from '../../offline/SyncProvider';
import type { StockItemView } from '../../offline/ShopProvider';
import { newId } from '../../utils/id';
import { formatRupees } from '../../utils/format';
import { PayButtons } from '../payment/PayButtons';
import { PayHero } from '../payment/PayHero';
import { SplitBoxes } from '../payment/SplitBoxes';

/** Paying for products: the code is up to scan, and one tap on Cash or UPI sells them. Saved offline
 * like every other entry. */
export function SellSheet({
  visible,
  lines,
  total,
  onClose,
  onDone,
}: {
  visible: boolean;
  lines: { item: StockItemView; quantity: number; price: number }[];
  total: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const { submit } = useSync();
  const [both, setBoth] = useState(false);
  const [split, setSplit] = useState({ upi: '', cash: '' });
  const [typing, setTyping] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setBoth(false);
    setSplit({ upi: '', cash: '' });
    setTyping(false);
    setSaving(false);
    setError(null);
  }, [visible]);

  // Only while it's open: otherwise it would take the focus from another sheet on the page.
  useEffect(() => {
    if (!visible) return;
    const sub = Keyboard.addListener('keyboardDidHide', () => {
      Keyboard.dismiss();
      setTyping(false);
    });
    return () => sub.remove();
  }, [visible]);

  const upi = split.upi ? Number(split.upi) * 100 : 0;
  const splitOk = upi > 0 && upi < total;

  const save = async (method: ProductPaymentMethod) => {
    if (!lines.length) return;
    setSaving(true);
    setError(null);
    const result = await submit({
      kind: 'product.sale',
      payload: {
        id: newId(),
        lines: lines.map((l) => ({ itemId: l.item.id, quantity: l.quantity, unitPrice: l.price })),
        paymentMethod: method,
        cashAmount: method === 'split' ? total - upi : null,
        occurredAt: new Date().toISOString(),
      },
      meta: {
        label: lines.map((l) => `${l.quantity} × ${l.item.name}`).join(', '),
        total,
        names: Object.fromEntries(lines.map((l) => [l.item.id, l.item.name])),
      },
    });
    setSaving(false);
    if (result.status === 'rejected') {
      setError(result.message);
      return;
    }
    showToast(result.status === 'queued' ? 'Sale saved on this phone — syncs when online' : `Sold · ${formatRupees(total)}`);
    onDone();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Take payment"
      dismissable={!saving}
      hero={
        <PayHero
          amount={total}
          who={lines.map((l) => `${l.quantity} × ${l.item.name}`).join(', ')}
          scan={typing ? null : both ? (splitOk ? upi : null) : total}
        />
      }
      footer={
        both ? (
          <>
            <Button
              label={!splitOk ? 'Type the cash' : typing ? 'Next' : `Got ${formatRupees(total - upi)} cash + ${formatRupees(upi)} UPI`}
              size="lg"
              loading={saving}
              disabled={!splitOk}
              onPress={() => (typing ? Keyboard.dismiss() : void save('split'))}
            />
            {typing ? null : <Button label="Back" variant="ghost" disabled={saving} onPress={() => setBoth(false)} />}
          </>
        ) : (
          <PayButtons
            other={false}
            busy={saving}
            disabled={!lines.length}
            onPay={(way) => void save(way === 'cash' ? 'cash' : 'upi')}
            onBoth={total > 100 ? () => setBoth(true) : undefined}
          />
        )
      }
    >
      {both || error ? (
        <View style={styles.body}>
          {both ? <SplitBoxes amount={total} {...split} onTyping={setTyping} onChange={setSplit} /> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12 },
  error: { fontSize: 14.5, fontWeight: '600', color: colors.danger },
});
