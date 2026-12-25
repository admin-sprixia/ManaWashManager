import React, { useEffect, useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { BottomSheet, Button, colors } from '@mana/ui';
import { formatRupees } from '../../utils/format';
import { PayButtons, type PayWay } from '../payment/PayButtons';
import { PayHero } from '../payment/PayHero';
import { SplitBoxes } from '../payment/SplitBoxes';

/** Taking the money for a card: the shop's code is up to scan, then one tap on Cash or UPI, or both. */
export function CardPaySheet({
  visible,
  amount,
  who,
  busy,
  checking,
  error,
  split: canSplit = true,
  onClose,
  onPay,
}: {
  visible: boolean;
  amount: number;
  who: string;
  /** Being saved. */
  busy: boolean;
  /** The price is being checked again, or the card can't be sold any more: no money yet. */
  checking: boolean;
  error: string | null;
  /** False when it's taken in one piece: no Cash + UPI. */
  split?: boolean;
  onClose: () => void;
  /** `cashAmount`: its cash part, when paid both ways. */
  onPay: (way: PayWay, cashAmount: number | null) => void;
}) {
  const [both, setBoth] = useState(false);
  const [split, setSplit] = useState({ upi: '', cash: '' });
  const [typing, setTyping] = useState(false);

  // A new amount can't keep the old one's parts.
  useEffect(() => {
    setBoth(false);
    setSplit({ upi: '', cash: '' });
    setTyping(false);
  }, [visible, amount]);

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
  const splitOk = upi > 0 && upi < amount;

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Take payment"
      dismissable={!busy}
      hero={<PayHero amount={amount} who={who} scan={typing ? null : both ? (splitOk ? upi : null) : amount} />}
      footer={
        both ? (
          <>
            <Button
              label={!splitOk ? 'Type the cash' : typing ? 'Next' : `Got ${formatRupees(amount - upi)} cash + ${formatRupees(upi)} UPI`}
              size="lg"
              loading={busy}
              disabled={!splitOk || checking}
              onPress={() => (typing ? Keyboard.dismiss() : onPay('upi', amount - upi))}
            />
            {typing ? null : <Button label="Back" variant="ghost" disabled={busy} onPress={() => setBoth(false)} />}
          </>
        ) : (
          <PayButtons busy={busy} disabled={checking} onPay={(way) => onPay(way, null)} onBoth={canSplit ? () => setBoth(true) : undefined} />
        )
      }
    >
      {both || error ? (
        <View style={styles.body}>
          {both ? <SplitBoxes amount={amount} {...split} onTyping={setTyping} onChange={setSplit} /> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12 },
  error: { fontSize: 14.5, lineHeight: 20, fontWeight: '600', color: colors.danger },
});
