import React, { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { MIN_REASON_LENGTH, type PaymentMethod } from '@mana/domain';
import { BottomSheet, Button, colors } from '@mana/ui';
import { formatRupees } from '../utils/format';
import { PayButtons } from './payment/PayButtons';
import { PayHero } from './payment/PayHero';
import { SplitBoxes } from './payment/SplitBoxes';

/** How a bill is paid: one method, or split (cash part plus the rest by UPI). */
export interface PaymentChoice {
  method: PaymentMethod;
  /** Split bill: its cash part, in paise (the rest by `method`). */
  cashAmount?: number | null;
  /** Cash kept over the bill, on washes recorded before this was dropped, in paise. */
  cashReceived?: number | null;
}

/** The usual reasons a payment is changed, so nobody has to type. */
const REASONS = ['Wrong button', 'Customer changed'];

interface PaymentSheetProps {
  visible: boolean;
  amount: number;
  /** The vehicle's number; null for a walk-in. */
  plate: string | null;
  who: string;
  onClose: () => void;
  onConfirm: (choice: PaymentChoice, reason?: string) => Promise<string | null>;
  /** Correction mode: how it's on record now, and a reason is required. */
  current?: PaymentChoice | null;
}

/**
 * Taking the money, in one tap: the code to scan is already up, and Cash or UPI records it.
 * Only a bill paid partly in cash needs typing. Also used to correct how a paid wash was recorded.
 */
export function PaymentSheet({ visible, amount, plate, who, onClose, onConfirm, current }: PaymentSheetProps) {
  const correcting = current !== undefined;
  const [both, setBoth] = useState(false);
  const [split, setSplit] = useState({ upi: '', cash: '' });
  const [typing, setTyping] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setBoth(false);
    setSplit({ upi: '', cash: '' });
    setReason('');
    setError(null);
    setBusy(false);
    setTyping(false);
  }, [visible]);

  // Putting the keyboard away with the phone's own back button doesn't blur the box.
  useEffect(() => {
    if (!visible) return;
    const sub = Keyboard.addListener('keyboardDidHide', () => {
      Keyboard.dismiss();
      setTyping(false);
    });
    return () => sub.remove();
  }, [visible]);

  const upiPart = split.upi ? Number(split.upi) * 100 : 0;
  const splitOk = upiPart > 0 && upiPart < amount;
  const reasonOk = !correcting || reason.trim().length >= MIN_REASON_LENGTH;
  const wasSplit = !!current?.cashAmount;
  const sameSplit = wasSplit && current?.cashAmount === amount - upiPart;

  const confirm = async (choice: PaymentChoice) => {
    setBusy(true);
    setError(null);
    const message = await onConfirm(choice, correcting ? reason.trim() : undefined);
    setBusy(false);
    if (message) setError(message);
  };

  // While a part is typed there's no room for the code: it comes back for the customer to scan.
  const scan = correcting || typing || amount <= 0 ? null : both ? (splitOk ? upiPart : null) : amount;

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      dismissable={!busy}
      title={correcting ? 'Correct payment' : 'Collect payment'}
      hero={<PayHero amount={amount} label={correcting ? 'Correct payment' : undefined} plate={plate} who={who} scan={scan} />}
      footer={
        both ? (
          <>
            <Button
              label={
                !splitOk
                  ? 'Type the cash'
                  : typing && !correcting
                    ? 'Next'
                    : `Got ${formatRupees(amount - upiPart)} cash + ${formatRupees(upiPart)} UPI`
              }
              size="lg"
              loading={busy}
              disabled={!splitOk || !reasonOk || sameSplit}
              onPress={() =>
                typing && !correcting ? Keyboard.dismiss() : void confirm({ method: 'upi', cashAmount: amount - upiPart, cashReceived: null })
              }
            />
            {typing ? null : <Button label="Back" variant="ghost" disabled={busy} onPress={() => setBoth(false)} />}
          </>
        ) : amount > 0 || correcting ? (
          <PayButtons
            busy={busy}
            disabled={!reasonOk}
            not={wasSplit ? null : current?.method}
            onBoth={amount > 100 ? () => (setError(null), setBoth(true)) : undefined}
            onPay={(way) => void confirm({ method: way, cashAmount: null, cashReceived: null })}
          />
        ) : (
          <Button label="Done" size="lg" loading={busy} onPress={() => void confirm({ method: 'cash', cashAmount: null, cashReceived: null })} />
        )
      }
    >
      {correcting ? (
        <View style={styles.reasons}>
          <View style={styles.quick}>
            {REASONS.map((r) => (
              <Pressable
                key={r}
                onPress={() => setReason(r)}
                style={[styles.chip, reason === r && styles.chipOn]}
                accessibilityRole="radio"
                accessibilityState={{ selected: reason === r }}
              >
                <Text style={styles.chipText}>{r}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            style={styles.reason}
            value={reason}
            onChangeText={setReason}
            placeholder="Why is it being changed?"
            placeholderTextColor={colors.slate}
            accessibilityLabel="Reason for the change"
            maxLength={200}
          />
        </View>
      ) : null}
      {both ? <SplitBoxes amount={amount} {...split} onTyping={setTyping} onChange={setSplit} /> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  reasons: { gap: 10 },
  quick: { flexDirection: 'row', gap: 10 },
  chip: {
    flex: 1,
    height: 50,
    borderRadius: 25,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.indigoPale,
  },
  chipOn: { borderColor: colors.indigoTile, backgroundColor: '#DDE4FF' },
  chipText: { fontSize: 15.5, fontWeight: '700', color: colors.indigo },
  reason: {
    height: 54,
    paddingHorizontal: 18,
    paddingVertical: 0,
    borderRadius: 27,
    borderWidth: 1,
    borderColor: colors.border,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  error: { fontSize: 14.5, fontWeight: '600', color: colors.danger },
});
