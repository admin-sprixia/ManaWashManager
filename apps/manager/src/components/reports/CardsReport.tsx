import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '@mana/ui';
import { formatRupees } from '../../utils/format';
import { CardChip } from '../cards/CardFace';
import type { CardReport } from '../cards/cardApi';
import { ReportCard, ReportLine } from './reportParts';

/** Whether there's anything to say about membership cards: sold, running, or waiting in the box. */
export const hasCardNews = (r: CardReport) =>
  r.running > 0 || !!r.founder || r.sold.some((s) => s.count > 0) || r.unsold.some((u) => u.count > 0) || r.fees.some((f) => f.count > 0);

/** Membership cards, inside Reports: sold in this period, and what customers still have to come. */
export function CardsReport({ report, onOpen }: { report: CardReport; onOpen: () => void }) {
  const washes = report.washesOwed.reduce((n, w) => n + w.left, 0);
  return (
    <ReportCard title="Membership cards" link="Open" onLink={onOpen}>
      {report.sold.map((s, i) => (
        <View key={s.tier} style={[styles.row, i > 0 && styles.line]}>
          <CardChip tier={s.tier} />
          <View style={styles.copy}>
            <Text style={styles.name}>{s.name}</Text>
            <Text style={styles.note}>
              {s.count} sold · {report.unsold.find((u) => u.tier === s.tier)?.count ?? 0} in the box
            </Text>
          </View>
          <Text style={styles.money}>{formatRupees(s.paid)}</Text>
        </View>
      ))}
      {report.founder ? (
        <View style={[styles.row, styles.line]}>
          <CardChip tier="gold" founder />
          <View style={styles.copy}>
            <Text style={styles.name}>Founder</Text>
            <Text style={styles.note}>
              {report.founder.count} sold · {report.founder.left} of {report.founder.total} left
            </Text>
          </View>
          <Text style={styles.money}>{formatRupees(report.founder.paid)}</Text>
        </View>
      ) : null}
      {report.fees
        .filter((f) => f.count > 0)
        .map((f) => (
          <ReportLine
            key={f.kind}
            label={f.kind === 'upgrade' ? 'Bigger car payments' : 'Lost cards replaced'}
            note={String(f.count)}
            value={formatRupees(f.paid)}
          />
        ))}
      <ReportLine label="Cards running now" value={String(report.running)} />
      <ReportLine
        label="Washes still to give"
        note={report.washesOwed.map((w) => `${w.left} ${w.name.replace(/ Wash$/, '')}`).join(' · ') || undefined}
        value={String(washes)}
      />
      {report.moneyForWashesOwed > 0 ? (
        <ReportLine label="Money taken for those washes" value={formatRupees(report.moneyForWashesOwed)} valueColor={colors.amberDeep} />
      ) : null}
      {report.creditOwed > 0 ? <ReportLine label="Credit to give" value={formatRupees(report.creditOwed)} valueColor={colors.amberDeep} /> : null}
    </ReportCard>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 60, paddingVertical: 8 },
  line: { borderTopWidth: 1, borderTopColor: '#EEF1FC' },
  copy: { flex: 1, minWidth: 0 },
  name: { fontSize: 15.5, fontWeight: '700', color: colors.ink },
  note: { fontSize: 13, lineHeight: 18, color: colors.slateDeep },
  money: { fontSize: 16, fontWeight: '700', color: colors.ink },
});
