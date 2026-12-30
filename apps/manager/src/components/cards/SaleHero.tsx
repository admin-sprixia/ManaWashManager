import React from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { CARD_SIZE_NAME, type CardSize, type CardTier } from '@mana/domain';
import { colors, spacing } from '@mana/ui';
import { formatRupees } from '../../utils/format';
import { NightArt } from '../art/NightArt';
import { GLASS, SOFT } from '../page/look';
import { CardFace, washesLine } from './CardFace';
import type { CardOffer } from './cardApi';

export const SIZE_WORD: Record<CardSize, string> = { S: 'Hatchback', M: 'Sedan', L: 'SUV' };

/**
 * The card being sold, filling itself in as the sale goes: the customer's name is printed on it as
 * it's picked, and the price for their car lights up under it.
 */
export function SaleHero({
  tier,
  name,
  label,
  holder,
  offer,
  size,
  founder,
}: {
  tier: CardTier;
  name: string;
  label: string;
  /** Whose card it's becoming. */
  holder?: string;
  offer?: CardOffer;
  size: CardSize | null;
  /** Its place of the 50, on a founder card. */
  founder?: number | null;
}) {
  const { width } = useWindowDimensions();
  return (
    <View style={styles.hero}>
      <NightArt lotus={{ x: 0.5, foot: 196, h: 210 }} starsTo={0.62} soft wave={{ color: colors.surface, depth: 0.45 }} />
      <CardFace tier={tier} founder={founder} name={name} label={label} holder={holder} detail={offer ? washesLine(offer) : undefined} width={Math.min(330, width * 0.7)} />
      {offer ? <View style={styles.prices}>
        {(offer?.prices ?? []).map((p, i) => {
          const on = p.size === size;
          return (
            <View
              key={p.size}
              style={[styles.price, i > 0 && styles.line, size && !on ? styles.quiet : null]}
              accessible
              accessibilityLabel={`${CARD_SIZE_NAME[p.size]}, ${formatRupees(p.price)}${on ? ', this sale' : ''}`}
            >
              <Text style={[styles.size, on && styles.white]}>{SIZE_WORD[p.size]}</Text>
              <Text style={styles.amount} numberOfLines={1} adjustsFontSizeToFit>
                {formatRupees(p.price)}
              </Text>
              <Svg width={30} height={7} opacity={on ? 1 : 0}>
                <Path d="M2 4.5C6 1 10 1 15 3.5S24 6 28 2.5" stroke={colors.white} strokeWidth={2.6} strokeLinecap="round" fill="none" />
              </Svg>
            </View>
          );
        })}
      </View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingTop: 8, paddingBottom: 38, gap: 16 },
  prices: { flexDirection: 'row', alignSelf: 'stretch', marginHorizontal: spacing.md, paddingTop: 10, paddingBottom: 7, borderRadius: 18, backgroundColor: GLASS },
  price: { flex: 1, alignItems: 'center', paddingHorizontal: 6 },
  line: { borderLeftWidth: 1, borderLeftColor: 'rgba(155,174,245,0.25)' },
  quiet: { opacity: 0.5 },
  size: { fontSize: 13.5, lineHeight: 18, fontWeight: '600', color: SOFT },
  amount: { fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.4, color: colors.white },
  white: { color: colors.white },
});
