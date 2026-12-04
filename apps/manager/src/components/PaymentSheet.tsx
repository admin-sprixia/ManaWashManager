import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  MAX_ROUND_OFF,
  MIN_REASON_LENGTH,
  PAYMENT_METHOD_LABEL,
  splitCombinedPayment,
  type PaymentMethod,
} from '@mana/domain';
import {
  colors,
  radius,
  spacing,
  typography,
  BottomSheet,
  Button,
  IconCash,
  IconChevronDown,
  IconRupee,
  IconTag,
  IconUpi,
  IconWallet,
} from '@mana/ui';
import { formatRupees } from '../utils/format';
import { newId } from '../utils/id';
import { useAuth } from '../api/auth';
import { useSync } from '../offline/SyncProvider';
import { ManaPayCard } from './ManaPayCard';
import { PRODUCT_PURPLE, PRODUCT_PURPLE_DEEP, PRODUCT_PURPLE_PALE, ProductRow, sellable, useProductCart } from './ProductPicker';

/** How a bill is paid: one method, or split (cash part plus the rest by UPI), and any cash kept. */
export interface PaymentChoice {
  method: PaymentMethod;
  /** Split bill: its cash part, in paise (the rest by `method`). */
  cashAmount?: number | null;
  /** Cash actually handed over when more than the cash due (no change given), in paise. */
  cashReceived?: number | null;
}

type Tile = PaymentMethod | 'split';

const TILES: { key: Tile; label: string; hint: string; Icon: typeof IconCash; accent: string; tint: string }[] = [
  { key: 'cash', label: PAYMENT_METHOD_LABEL.cash, hint: 'Notes & coins', Icon: IconCash, accent: colors.teal, tint: '#CCFBF1' },
  { key: 'upi', label: PAYMENT_METHOD_LABEL.upi, hint: 'GPay, PhonePe, Paytm', Icon: IconUpi, accent: colors.waterDeep, tint: colors.waterPale },
  { key: 'split', label: 'UPI + Cash', hint: 'Part each way', Icon: IconRupee, accent: colors.indigo, tint: colors.indigoPale },
  { key: 'other', label: PAYMENT_METHOD_LABEL.other, hint: 'Card, credit, etc.', Icon: IconWallet, accent: colors.slateDeep, tint: '#F1F5F9' },
];

interface PaymentSheetProps {
  visible: boolean;
  amount: number;
  subtitle: string;
  onClose: () => void;
  onConfirm: (choice: PaymentChoice, reason?: string) => Promise<string | null>;
  /** Correction mode: how it's on record now, and a reason is required. */
  current?: PaymentChoice | null;
  /**
   * Offer "+ Add products": products the customer buys with the wash are paid in the same
   * payment but saved as their own product sale (kept apart from wash money). Shop washes only —
   * product cash belongs in the shop's drawer.
   */
  withProducts?: boolean;
  /** Saved on the product sale, e.g. "With wash · AP 39 AB 1234". */
  productNote?: string;
}

/** Whole rupees typed in a box → paise (null when empty or not a number). */
function paiseOf(text: string): number | null {
  const n = Number(text.replace(/[^\d]/g, ''));
  return text.trim() && Number.isFinite(n) ? n * 100 : null;
}

/**
 * "How did they pay?" Cash, UPI, UPI + Cash (split) or other, then one confirm. For cash, the
 * cash actually handed over can be entered when the customer gave more and wanted no change: the
 * extra is kept as a round-off and expected in the drawer. Also used for corrections.
 */
export function PaymentSheet({
  visible,
  amount: washAmount,
  subtitle,
  onClose,
  onConfirm,
  current,
  withProducts,
  productNote,
}: PaymentSheetProps) {
  const correcting = current !== undefined;
  const { isOwner } = useAuth();
  const { submit } = useSync();
  const cart = useProductCart();
  const offerProducts = Boolean(withProducts) && !correcting && cart.products.some(sellable);
  const [productsOpen, setProductsOpen] = useState(false);
  const productTotal = offerProducts ? cart.total : 0;
  const withSale = productTotal > 0;
  /** What the customer pays now: the wash, plus any products. */
  const amount = washAmount + productTotal;
  const [tile, setTile] = useState<Tile>('cash');
  const [upiText, setUpiText] = useState('');
  const [receivedText, setReceivedText] = useState('');
  const [showReceived, setShowReceived] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    const wasSplit = current && current.method !== 'cash' && (current.cashAmount ?? 0) > 0;
    setTile(correcting ? (current?.method === 'cash' ? 'upi' : 'cash') : 'cash');
    setUpiText(wasSplit ? String((amount - (current?.cashAmount ?? 0)) / 100) : '');
    setReceivedText('');
    setShowReceived(false);
    setReason('');
    setError(null);
    setBusy(false);
    setProductsOpen(false);
    cart.clear();
    // Filled in once, when the sheet opens: the screen behind redraws (every minute, on sync),
    // and that must never wipe what's being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Card or credit isn't taken for products; picking products moves the bill to cash.
  useEffect(() => {
    if (withSale && tile === 'other') setTile('cash');
  }, [withSale, tile]);

  const upiPart = tile === 'split' ? paiseOf(upiText) : null;
  const cashDue = tile === 'cash' ? amount : tile === 'split' ? amount - (upiPart ?? 0) : 0;
  const splitOk = tile !== 'split' || (upiPart != null && upiPart > 0 && upiPart < amount);
  const received = showReceived ? paiseOf(receivedText) : null;
  const extra = received != null ? received - cashDue : 0;
  const receivedOk = received == null || (received >= cashDue && extra <= MAX_ROUND_OFF);
  const reasonOk = !correcting || reason.trim().length >= MIN_REASON_LENGTH;
  // A free wash with products has no wash cash to keep a round-off on.
  const canKeepExtra = !withSale || washAmount > 0;

  const choice: PaymentChoice =
    tile === 'split'
      ? { method: 'upi', cashAmount: cashDue, cashReceived: received != null && extra > 0 ? received : null }
      : { method: tile, cashAmount: null, cashReceived: tile === 'cash' && received != null && extra > 0 ? received : null };
  const unchanged =
    correcting &&
    current != null &&
    current.method === choice.method &&
    (current.cashAmount ?? null) === (choice.cashAmount ?? null) &&
    (current.cashReceived ?? null) === (choice.cashReceived ?? null);

  const label = tile === 'split' && upiPart != null && splitOk
    ? `${formatRupees(upiPart)} UPI + ${formatRupees(cashDue)} cash`
    : TILES.find((t) => t.key === tile)!.label;

  // Wash and products paid together: the one payment worked back into the wash's and the sale's.
  const parts =
    withSale && tile !== 'other'
      ? splitCombinedPayment(washAmount, productTotal, tile, tile === 'split' ? cashDue : null)
      : null;
  const washChoice: PaymentChoice = parts
    ? (() => {
        const washCash = parts.wash.method === 'cash' ? washAmount : (parts.wash.cashAmount ?? 0);
        return {
          method: parts.wash.method,
          cashAmount: parts.wash.cashAmount,
          cashReceived: extra > 0 && washCash > 0 ? washCash + extra : null,
        };
      })()
    : choice;
  const combinedOk = !withSale || parts != null;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    let sold = 0;
    if (withSale && parts) {
      const lines = cart.lines;
      const result = await submit({
        kind: 'product.sale',
        payload: {
          id: newId(),
          lines: lines.map((l) => ({ itemId: l.item.id, quantity: l.quantity, unitPrice: l.price })),
          paymentMethod: parts.products.method,
          cashAmount: parts.products.cashAmount,
          note: productNote,
          occurredAt: new Date().toISOString(),
        },
        meta: {
          label: lines.map((l) => `${l.quantity} × ${l.item.name}`).join(', '),
          total: productTotal,
          names: Object.fromEntries(lines.map((l) => [l.item.id, l.item.name])),
        },
      });
      if (result.status === 'rejected') {
        setBusy(false);
        setError(`Products not sold: ${result.message}`);
        return;
      }
      // Sold (or saved to sync): never sold twice if the wash part needs another try.
      sold = productTotal;
      cart.clear();
      setProductsOpen(false);
    }
    const message = await onConfirm(washChoice, correcting ? reason.trim() : undefined);
    setBusy(false);
    if (message) {
      setError(
        sold > 0
          ? `${message} The products (${formatRupees(sold)}) are already sold — collect only the wash now.`
          : message,
      );
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      dismissable={!busy}
      title={correcting ? 'Correct payment' : 'Collect payment'}
      subtitle={subtitle}
      footer={
        <Button
          label={correcting ? `Change to ${label}` : `Collect ${formatRupees(amount)} · ${label}`}
          size="lg"
          loading={busy}
          disabled={!splitOk || !receivedOk || !reasonOk || unchanged || !combinedOk}
          onPress={() => void confirm()}
        />
      }
    >
      {!correcting ? (
        <View style={styles.amountBand}>
          <Text style={styles.amountLabel}>Amount due</Text>
          <Text style={styles.amount}>{formatRupees(amount)}</Text>
          {withSale ? (
            <Text style={styles.amountSplit}>
              Wash {formatRupees(washAmount)} + products {formatRupees(productTotal)}
            </Text>
          ) : null}
        </View>
      ) : null}

      {offerProducts ? (
        <View style={[styles.productsBox, (productsOpen || withSale) && styles.productsBoxOpen]}>
          <Pressable
            onPress={() => setProductsOpen((o) => !o)}
            style={({ pressed }) => [styles.productsHead, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityState={{ expanded: productsOpen }}
          >
            <View style={styles.productsIcon}>
              <IconTag size={16} color={PRODUCT_PURPLE} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.productsTitle}>
                {withSale ? `Products · ${cart.pieces} piece${cart.pieces === 1 ? '' : 's'}` : '+ Add products'}
              </Text>
              <Text style={styles.productsHint} numberOfLines={1}>
                {withSale
                  ? cart.lines.map((l) => `${l.quantity} × ${l.item.name}`).join(', ')
                  : 'Customer buying something too? Paid together, kept apart from the wash.'}
              </Text>
            </View>
            {withSale ? <Text style={styles.productsTotal}>{formatRupees(productTotal)}</Text> : null}
            <View style={productsOpen ? styles.chevronUp : undefined}>
              <IconChevronDown size={18} color={PRODUCT_PURPLE} />
            </View>
          </Pressable>
          {productsOpen ? (
            <View style={styles.productsList}>
              {cart.products
                .filter((p) => sellable(p) || (cart.cart[p.id] ?? 0) > 0)
                .map((item, i, list) => (
                  <ProductRow
                    key={item.id}
                    item={item}
                    quantity={cart.cart[item.id] ?? 0}
                    onQty={(q) => cart.setQty(item, q)}
                    isOwner={isOwner}
                    last={i === list.length - 1}
                    compact
                  />
                ))}
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.tiles}>
        {TILES.map(({ key, label: tileLabel, hint, Icon, accent, tint }) => {
          const on = tile === key;
          const blocked = key === 'other' && withSale;
          return (
            <Pressable
              key={key}
              disabled={blocked}
              onPress={() => {
                setTile(key);
                setError(null);
                if (key !== 'cash' && key !== 'split') setShowReceived(false);
              }}
              style={({ pressed }) => [
                styles.tile,
                on && { borderColor: accent, backgroundColor: tint },
                blocked && styles.tileBlocked,
                pressed && styles.pressed,
              ]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={tileLabel}
            >
              <View style={[styles.tileIcon, { backgroundColor: on ? colors.white : tint }]}>
                <Icon size={22} color={accent} />
              </View>
              <Text style={[styles.tileLabel, on && { color: accent }]} numberOfLines={1}>
                {tileLabel}
              </Text>
              <Text style={styles.tileHint} numberOfLines={2}>
                {blocked ? 'Not with products' : hint}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {tile === 'split' ? (
        <View style={styles.block}>
          <Text style={styles.fieldLabel}>Paid by UPI (₹)</Text>
          <TextInput
            style={styles.input}
            value={upiText}
            onChangeText={(t) => setUpiText(t.replace(/[^\d]/g, ''))}
            placeholder="e.g. 500"
            placeholderTextColor={colors.slate}
            keyboardType="number-pad"
            maxLength={7}
          />
          <Text style={[styles.helper, !splitOk && upiText ? styles.helperError : null]}>
            {!upiText
              ? 'Enter the UPI part; the rest is cash.'
              : !splitOk
                ? `Must be less than ${formatRupees(amount)}.`
                : `Cash to take: ${formatRupees(cashDue)}`}
          </Text>
        </View>
      ) : null}

      {(tile === 'cash' || (tile === 'split' && splitOk)) && cashDue > 0 && canKeepExtra ? (
        showReceived ? (
          <View style={styles.block}>
            <Text style={styles.fieldLabel}>Cash received (₹), no change given</Text>
            <TextInput
              style={styles.input}
              value={receivedText}
              onChangeText={(t) => setReceivedText(t.replace(/[^\d]/g, ''))}
              placeholder={String(cashDue / 100)}
              placeholderTextColor={colors.slate}
              keyboardType="number-pad"
              maxLength={7}
            />
            <Text style={[styles.helper, !receivedOk ? styles.helperError : null]}>
              {received == null
                ? `Cash due is ${formatRupees(cashDue)}.`
                : received < cashDue
                  ? `Less than the ${formatRupees(cashDue)} due.`
                  : extra > MAX_ROUND_OFF
                    ? `More than ${formatRupees(MAX_ROUND_OFF)} over: give the change back.`
                    : extra > 0
                      ? `${formatRupees(extra)} extra kept as round-off, expected in the cash box.`
                      : 'Exactly the cash due.'}
            </Text>
          </View>
        ) : (
          <Pressable onPress={() => setShowReceived(true)} hitSlop={6} accessibilityRole="button">
            <Text style={styles.link}>Customer gave more cash and wants no change?</Text>
          </Pressable>
        )
      ) : null}

      {!correcting && (tile === 'upi' || (tile === 'split' && splitOk && upiPart)) && amount > 0 ? (
        <>
          <ManaPayCard amount={tile === 'split' ? (upiPart ?? 0) : amount} />
          <Text style={styles.qrHint}>Tap Collect once the sound box announces the payment.</Text>
        </>
      ) : null}

      {correcting ? (
        <View style={styles.block}>
          <Text style={styles.fieldLabel}>Reason (saved in the history)</Text>
          <TextInput
            style={styles.input}
            value={reason}
            onChangeText={setReason}
            placeholder="e.g. Customer paid by UPI, entered as cash"
            placeholderTextColor={colors.slate}
            maxLength={200}
          />
        </View>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  amountBand: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    alignItems: 'center',
    gap: 2,
  },
  amountLabel: { ...typography.caption, color: colors.slateDeep, textTransform: 'uppercase', letterSpacing: 0.8 },
  amount: { ...typography.display, color: colors.waterInk, fontSize: 38 },
  amountSplit: { ...typography.caption, color: colors.slateDeep, letterSpacing: 0, fontSize: 12.5 },
  flex: { flex: 1 },
  productsBox: {
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: '#DDD6FE',
    borderStyle: 'dashed',
    backgroundColor: colors.white,
    overflow: 'hidden',
  },
  productsBoxOpen: { borderStyle: 'solid', borderColor: '#C4B5FD', backgroundColor: '#FBF9FF' },
  productsHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 2, padding: spacing.sm + 4 },
  productsIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: PRODUCT_PURPLE_PALE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  productsTitle: { ...typography.bodyStrong, fontSize: 15, color: PRODUCT_PURPLE_DEEP },
  productsHint: { ...typography.caption, fontSize: 12, color: colors.slateDeep, letterSpacing: 0 },
  productsTotal: { ...typography.bodyStrong, fontSize: 16, color: PRODUCT_PURPLE_DEEP },
  chevronUp: { transform: [{ rotate: '180deg' }] },
  productsList: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#DDD6FE', backgroundColor: colors.white },
  tileBlocked: { opacity: 0.45 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: {
    flexBasis: '22%',
    flexGrow: 1,
    minWidth: 120,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.sm + 4,
    gap: 6,
    backgroundColor: colors.white,
    minHeight: 124,
  },
  pressed: { opacity: 0.85 },
  tileIcon: { width: 42, height: 42, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  tileLabel: { ...typography.bodyStrong, color: colors.waterInk, fontSize: 17 },
  tileHint: { ...typography.caption, color: colors.slate, letterSpacing: 0, fontSize: 11 },
  block: { gap: 6 },
  fieldLabel: { ...typography.caption, color: colors.slateDeep },
  input: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    fontSize: 18,
    color: colors.waterInk,
    backgroundColor: colors.surface,
  },
  helper: { ...typography.caption, color: colors.slateDeep, letterSpacing: 0 },
  helperError: { color: colors.danger },
  link: { ...typography.label, color: colors.indigo, textTransform: 'none' },
  qrHint: { ...typography.caption, color: colors.slateDeep, textAlign: 'center', letterSpacing: 0, lineHeight: 17 },
  error: { ...typography.label, color: colors.danger, textTransform: 'none' },
});
