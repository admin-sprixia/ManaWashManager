import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatStock } from '@mana/domain';
import { BUTTON_LINE, IconMinus, colors, typography } from '@mana/ui';
import type { StockItemView } from '../../offline/ShopProvider';
import { formatRupees } from '../../utils/format';
import { ProductArt } from '../products/ProductArt';

const LOW = { out: { word: 'Finished', fg: colors.danger, bg: colors.dangerPale }, low: { word: 'Buy soon', fg: colors.amberDeep, bg: colors.amberPale } } as const;

/** One thing on the shelf: its picture, how much is left, and a minus for what was used. */
export function StockCard({
  item,
  isOwner,
  onOpen,
  onUse,
}: {
  item: StockItemView;
  isOwner: boolean;
  onOpen: () => void;
  onUse: () => void;
}) {
  const low = item.level === 'ok' ? null : LOW[item.level];
  const left = formatStock(item.balance, item.unit);
  const price = item.salePrice != null ? formatRupees(item.salePrice) : isOwner ? 'Set price' : 'No price';
  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${left} left${low ? `, ${low.word}` : ''}`}
      accessibilityHint="Opens details"
    >
      <View style={[styles.art, low && { backgroundColor: low.bg }]}>
        <ProductArt name={item.name} size={76} />
        {low ? <Text style={[styles.flag, { color: low.fg }]}>{low.word}</Text> : null}
      </View>
      <Text style={styles.name} numberOfLines={2}>
        {item.name}
      </Text>
      <View style={styles.foot}>
        <Text style={[styles.left, low && { color: low.fg }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {left}
        </Text>
        {item.forSale ? (
          <Text style={[styles.price, item.salePrice == null && styles.noPrice]}>{price}</Text>
        ) : (
          <Pressable
            onPress={onUse}
            hitSlop={8}
            style={({ pressed }) => [styles.use, pressed && styles.useOn]}
            accessibilityRole="button"
            accessibilityLabel={`Log ${item.name} used`}
          >
            <IconMinus size={18} color={colors.indigo} />
          </Pressable>
        )}
      </View>
      {item.giftsOwed > 0 || item.pending ? (
        <Text style={styles.note} numberOfLines={1}>
          {item.pending ? 'Not synced' : `${item.giftsOwed} ${item.giftsOwed === 1 ? 'gift' : 'gifts'} waiting`}
        </Text>
      ) : null}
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
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  pressed: { opacity: 0.8 },
  art: { height: 100, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF1FF' },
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
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, height: 42, marginHorizontal: 4 },
  left: { flexShrink: 1, fontSize: 21, fontWeight: '800', letterSpacing: -0.4, color: colors.ink },
  price: { fontSize: 14.5, fontWeight: '600', color: colors.slateDeep },
  noPrice: { color: colors.indigoTile },
  use: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: BUTTON_LINE,
  },
  useOn: { backgroundColor: colors.indigoPale },
  note: { fontSize: 12.5, color: colors.slateDeep, marginHorizontal: 4, marginBottom: 2 },
});
