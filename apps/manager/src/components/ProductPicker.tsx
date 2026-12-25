import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { IconEdit, IconMinus, IconPlus, IconTag, colors, radius, spacing, typography } from '@mana/ui';
import { look } from './page/look';
import { useShop, type StockItemView } from '../offline/ShopProvider';
import { formatRupees } from '../utils/format';

export const PRODUCT_PURPLE = colors.indigoTile;
export const PRODUCT_PURPLE_DEEP = colors.indigoTile;
export const PRODUCT_PURPLE_PALE = colors.indigoPale;

/** Whole pieces the books say are on the shelf. */
export function piecesLeft(item: StockItemView): number {
  return Math.max(0, Math.floor(item.balance + 1e-6));
}

/** A product can go on a bill: priced and at least one piece on the shelf. */
export function sellable(item: StockItemView): boolean {
  return item.forSale && item.salePrice != null && piecesLeft(item) > 0;
}

export interface CartLine {
  item: StockItemView;
  quantity: number;
  price: number;
}

/**
 * What the customer is taking: product id → pieces. Never more than the shelf holds; anything
 * sold out from under it (another phone, a count) drops off the bill by itself.
 */
export function useProductCart() {
  const { stock } = useShop();
  const products = useMemo(
    () =>
      stock
        .filter((s) => s.forSale)
        .sort((a, b) => Number(a.salePrice == null) - Number(b.salePrice == null) || a.name.localeCompare(b.name)),
    [stock],
  );
  const [cart, setCart] = useState<Record<string, number>>({});

  const setQty = useCallback((item: StockItemView, next: number) => {
    const q = Math.max(0, Math.min(piecesLeft(item), next));
    setCart((c) => {
      if ((c[item.id] ?? 0) === q) return c;
      const out = { ...c };
      if (q === 0) delete out[item.id];
      else out[item.id] = q;
      return out;
    });
  }, []);

  useEffect(() => {
    setCart((c) => {
      let changed = false;
      const out: Record<string, number> = {};
      for (const [id, q] of Object.entries(c)) {
        const item = products.find((p) => p.id === id);
        const keep = item && item.salePrice != null ? Math.min(q, piecesLeft(item)) : 0;
        if (keep !== q) changed = true;
        if (keep > 0) out[id] = keep;
      }
      return changed ? out : c;
    });
  }, [products]);

  const clear = useCallback(() => setCart({}), []);

  const lines: CartLine[] = products
    .filter((p) => (cart[p.id] ?? 0) > 0 && p.salePrice != null)
    .map((p) => ({ item: p, quantity: cart[p.id]!, price: p.salePrice! }));
  const total = lines.reduce((n, l) => n + l.quantity * l.price, 0);
  const pieces = lines.reduce((n, l) => n + l.quantity, 0);

  return { products, cart, setQty, clear, lines, total, pieces };
}

/** One product row: name, price, what's left, and Add / − n + on the right. */
export function ProductRow({
  item,
  quantity,
  onQty,
  isOwner,
  onSetPrice,
  last,
  compact,
}: {
  item: StockItemView;
  quantity: number;
  onQty: (next: number) => void;
  isOwner: boolean;
  /** Owner: open the price sheet (Sell products only). */
  onSetPrice?: () => void;
  last?: boolean;
  compact?: boolean;
}) {
  const left = piecesLeft(item);
  const noPrice = item.salePrice == null;
  const out = left === 0;
  const low = !out && item.level === 'low';
  const priceText = (
    <Text style={[styles.price, noPrice && styles.noPrice]}>{noPrice ? 'No price yet' : formatRupees(item.salePrice!)}</Text>
  );
  return (
    <View style={[styles.row, compact && styles.rowCompact, !last && styles.divider]}>
      {!compact ? (
        <View style={[styles.icon, quantity > 0 && { backgroundColor: PRODUCT_PURPLE }]}>
          <IconTag size={17} color={quantity > 0 ? colors.white : PRODUCT_PURPLE} />
        </View>
      ) : null}
      <View style={styles.flex}>
        <Text style={[styles.name, compact && styles.nameCompact]} numberOfLines={2}>
          {item.name}
        </Text>
        <View style={styles.metaRow}>
          {isOwner && onSetPrice ? (
            <Pressable
              onPress={onSetPrice}
              hitSlop={8}
              style={({ pressed }) => [styles.priceEdit, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Change the price of ${item.name}`}
            >
              {priceText}
              <IconEdit size={12} color={noPrice ? colors.slate : PRODUCT_PURPLE} />
            </Pressable>
          ) : (
            priceText
          )}
          <Text style={[styles.left, out && { color: colors.danger }, low && { color: colors.amberDeep }]}>
            {out ? 'Out of stock' : `${left} left${low ? ' · low' : ''}`}
            {item.pending ? ' · not synced' : ''}
          </Text>
        </View>
      </View>
      {noPrice && isOwner && onSetPrice ? (
        <Pressable
          onPress={onSetPrice}
          style={({ pressed }) => [styles.addChip, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Set the price of ${item.name}`}
        >
          <IconEdit size={13} color={PRODUCT_PURPLE} />
          <Text style={styles.addChipText}>Set price</Text>
        </Pressable>
      ) : noPrice || out ? (
        <Text style={styles.blocked}>{noPrice ? '—' : 'Out'}</Text>
      ) : quantity === 0 ? (
        <Pressable
          onPress={() => onQty(1)}
          style={({ pressed }) => [styles.addChip, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Add ${item.name}`}
        >
          <IconPlus size={14} color={PRODUCT_PURPLE} />
          <Text style={styles.addChipText}>Add</Text>
        </Pressable>
      ) : (
        <View style={styles.stepper}>
          <Pressable
            onPress={() => onQty(quantity - 1)}
            hitSlop={6}
            style={({ pressed }) => [styles.stepBtn, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`One less ${item.name}`}
          >
            <IconMinus size={14} color={colors.white} />
          </Pressable>
          <Text style={styles.stepQty}>{quantity}</Text>
          <Pressable
            onPress={() => onQty(quantity + 1)}
            disabled={quantity >= left}
            hitSlop={6}
            style={({ pressed }) => [styles.stepBtn, quantity >= left && styles.stepBtnOff, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`One more ${item.name}`}
          >
            <IconPlus size={14} color={colors.white} />
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 2, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 4 },
  rowCompact: { paddingHorizontal: spacing.sm + 4, paddingVertical: spacing.sm + 2 },
  divider: look.divider,
  icon: { width: 38, height: 38, borderRadius: 12, backgroundColor: PRODUCT_PURPLE_PALE, alignItems: 'center', justifyContent: 'center' },
  name: { ...typography.body, fontSize: 14.5, fontWeight: '700', color: colors.ink },
  nameCompact: { fontSize: 14 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 2 },
  price: { ...typography.body, fontSize: 14, fontWeight: '800', color: PRODUCT_PURPLE_DEEP },
  noPrice: { color: colors.slate, fontWeight: '600' },
  priceEdit: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  left: { ...typography.caption, fontSize: 12, color: colors.slate, letterSpacing: 0 },
  blocked: { ...typography.caption, fontSize: 12.5, color: colors.slate, fontWeight: '700', letterSpacing: 0 },
  addChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    height: 34,
    borderRadius: radius.pill,
    backgroundColor: PRODUCT_PURPLE_PALE,
    borderWidth: 1,
    borderColor: colors.indigoMist,
  },
  addChipText: { ...typography.label, fontWeight: '800', color: PRODUCT_PURPLE },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: PRODUCT_PURPLE, alignItems: 'center', justifyContent: 'center' },
  stepBtnOff: { backgroundColor: colors.indigoMist },
  stepQty: { ...typography.body, fontSize: 16, fontWeight: '800', color: colors.ink, minWidth: 20, textAlign: 'center' },
});
