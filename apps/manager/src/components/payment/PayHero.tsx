import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from '@mana/ui';
import { MANA_PAY_QR } from '../../config/app';
import { formatRupees } from '../../utils/format';
import { NumberPlate } from '../NumberPlate';
import { NightArt } from '../art/NightArt';
import { SOFT } from '../page/look';
import { qrPath } from '../UpiQr';

const CODE = 168;

/** The top of a payment sheet: how much, for whom, and the shop's code already held up to scan. */
export function PayHero({
  amount,
  label = 'To collect',
  plate,
  who,
  scan,
}: {
  amount: number;
  label?: string;
  plate?: string | null;
  who?: string;
  /** The part to pay by UPI, in paise; the code is left out without it. */
  scan?: number | null;
}) {
  const { path, count } = useMemo(() => qrPath(MANA_PAY_QR), []);
  return (
    <View style={styles.hero}>
      <NightArt lotus={{ x: -74, foot: 142, h: 134 }} starsFrom={0.45} soft wave={{ color: colors.white, depth: 0.42 }} />
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.amount} numberOfLines={1} adjustsFontSizeToFit>
        {formatRupees(amount)}
      </Text>
      {plate || who ? (
        <View style={styles.whoRow}>
          {plate ? <NumberPlate number={plate} size="sm" /> : null}
          <Text style={styles.who} numberOfLines={1}>
            {who}
          </Text>
        </View>
      ) : null}
      {scan ? (
        <View style={styles.code}>
          <Svg width={CODE} height={CODE} viewBox={`0 0 ${count} ${count}`} accessibilityLabel="Payment QR code">
            <Path d={path} fill={colors.ink} />
          </Svg>
          <Text style={styles.name}>{scan === amount ? 'SRI MANA WASH' : `${formatRupees(scan)} by UPI`}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { paddingTop: 26, paddingHorizontal: 24, paddingBottom: 34 },
  label: { fontSize: 15, fontWeight: '600', color: SOFT },
  amount: { fontSize: 50, lineHeight: 60, fontWeight: '800', letterSpacing: -1.7, color: colors.white, maxWidth: '78%' },
  whoRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 2 },
  who: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: colors.white },
  code: {
    alignSelf: 'center',
    alignItems: 'center',
    marginTop: 18,
    paddingTop: 16,
    paddingHorizontal: 16,
    paddingBottom: 11,
    borderRadius: 26,
    backgroundColor: colors.white,
  },
  name: { marginTop: 9, fontSize: 14, fontWeight: '800', letterSpacing: 1.2, color: colors.ink },
});
