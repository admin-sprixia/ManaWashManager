import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { IconEdit, IconMinus, IconPlus, colors, typography } from '@mana/ui';
import { piecesLeft } from '../ProductPicker';
import type { StockItemView } from '../../offline/ShopProvider';
import { formatRupees } from '../../utils/format';
import { ProductArt } from './ProductArt';

/** One product to sell: its picture, name and price. A tap puts one on the bill. */
export function ProductCard({
  item,
  quantity,
  onQty,
  onSetPrice,
}: {
  item: StockItemView;
  quantity: number;
  onQty: (next: number) => void;
  /** Owner: change its price. */
  onSetPrice?: () => void;
}) {
  const left = piecesLeft(item);
  const noPrice = item.salePrice == null;
  const out = left === 0;
  const off = noPrice || out;
  const on = quantity > 0;
  const press = noPrice ? onSetPrice : out || on ? undefined : () => onQty(1);
  return (
    <Pressable
      onPress={press}
      disabled={!press}
      style={({ pressed }) => [styles.card, on && styles.cardOn, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${noPrice ? 'no price yet' : formatRupees(item.salePrice!)}, ${out ? 'out of stock' : `${left} left`}`}
    >
      <View style={[styles.art, off && styles.artOff]}>
        <ProductArt name={item.name} size={84} />
        {out || item.level === 'low' ? (
          <Text style={[styles.flag, out && styles.flagOut]}>{out ? 'Out of stock' : `${left} left`}</Text>
        ) : null}
        {onSetPrice && !noPrice ? (
          <Pressable
            onPress={onSetPrice}
            hitSlop={8}
            style={styles.edit}
            accessibilityRole="button"
            accessibilityLabel={`Change the price of ${item.name}`}
          >
            <IconEdit size={15} color={colors.indigoTile} />
          </Pressable>
        ) : null}
      </View>
      <Text style={styles.name} numberOfLines={2}>
        {item.name}
      </Text>
      <View style={styles.foot}>
        {on ? (
          <View style={styles.stepper}>
            <Pressable
              onPress={() => onQty(quantity - 1)}
              hitSlop={8}
              style={styles.step}
              accessibilityRole="button"
              accessibilityLabel={`One less ${item.name}`}
            >
              <IconMinus size={17} color={colors.white} />
            </Pressable>
            <Text style={styles.qty}>{quantity}</Text>
            <Pressable
              onPress={() => onQty(quantity + 1)}
              disabled={quantity >= left}
              hitSlop={8}
              style={[styles.step, quantity >= left && styles.stepOff]}
              accessibilityRole="button"
              accessibilityLabel={`One more ${item.name}`}
            >
              <IconPlus size={17} color={colors.white} />
            </Pressable>
          </View>
        ) : (
          <>
            <Text
              style={[styles.price, off && styles.priceOff]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
            >
              {noPrice ? (onSetPrice ? 'Set price' : 'No price') : formatRupees(item.salePrice!)}
            </Text>
            {off ? null : (
              <View style={styles.add}>
                <IconPlus size={19} color={colors.white} />
              </View>
            )}
          </>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexBasis: '46%',
    flexGrow: 1,
    maxWidth: '48.6%',
    padding: 10,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  cardOn: { borderColor: '#243189' },
  pressed: { opacity: 0.8 },
  art: { height: 112, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF1FF' },
  artOff: { opacity: 0.5 },
  flag: {
    position: 'absolute',
    left: 7,
    top: 7,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
    fontSize: 12,
    fontWeight: '700',
    color: colors.amberDeep,
    backgroundColor: colors.amberPale,
  },
  flagOut: { color: colors.danger, backgroundColor: colors.dangerPale },
  edit: {
    position: 'absolute',
    right: 6,
    top: 6,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  name: {
    ...typography.bodyStrong,
    fontSize: 14.5,
    lineHeight: 19,
    minHeight: 38,
    marginTop: 9,
    marginHorizontal: 4,
    color: colors.ink,
  },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    height: 44,
    marginTop: 5,
    marginLeft: 4,
  },
  price: { flexShrink: 1, fontSize: 20, fontWeight: '800', letterSpacing: -0.4, color: colors.ink },
  priceOff: { fontSize: 15, letterSpacing: 0, color: colors.slateDeep },
  add: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#243189',
  },
  stepper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginLeft: -4,
    borderRadius: 21,
    backgroundColor: colors.indigoPale,
  },
  step: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#243189',
  },
  stepOff: { backgroundColor: colors.indigoMist },
  qty: { fontSize: 19, fontWeight: '800', color: colors.indigo },
});
