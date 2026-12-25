import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  colors,
  radius,
  spacing,
  typography,
  BottomSheet,
  Button,
} from '@mana/ui';
import { Tabs } from './page/Tabs';
import { istDate } from '../utils/format';
import { RangeCalendar, rangeDays, rangeLabel, shortDate, type DateRange } from './RangeCalendar';

export type PeriodKey = 'today' | 'week' | 'month' | 'year';

export const PERIOD_OPTIONS: { key: PeriodKey; label: string; hint: string }[] = [
  { key: 'today', label: 'Today', hint: 'Since midnight' },
  { key: 'week', label: '7 days', hint: 'Rolling week, including today' },
  { key: 'month', label: 'This month', hint: 'From the 1st' },
  { key: 'year', label: 'This year', hint: 'From 1 January' },
];

export type { DateRange };

interface CustomRange {
  /** The applied range; non-null means "Custom dates" is the active period. */
  range: DateRange | null;
  onApply: (range: DateRange) => void;
  /** Earliest pickable day. */
  min?: string;
  /** Longest allowed range, counting both ends. The reports API caps at a year. */
  maxDays?: number;
}

/** The period a page shows: every choice in sight, one tap each. Dates opens a calendar. */
export function PeriodSelect<K extends string = PeriodKey>({
  value,
  onChange,
  options = PERIOD_OPTIONS as unknown as { key: K; label: string; hint: string }[],
  custom,
}: {
  value: K;
  onChange: (next: K) => void;
  options?: { key: K; label: string; hint: string }[];
  custom?: CustomRange;
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const today = istDate(0);
  const maxDays = custom?.maxDays ?? 366;

  useEffect(() => {
    if (!open) return;
    setFrom(custom?.range?.from ?? null);
    setTo(custom?.range?.to ?? null);
  }, [open, custom?.range?.from, custom?.range?.to]);

  const draft = from && to ? { from, to } : null;
  const tooLong = draft != null && rangeDays(draft) > maxDays;

  const apply = () => {
    if (!draft || tooLong || !custom) return;
    setOpen(false);
    custom.onApply(draft);
  };

  const applied = custom?.range ?? null;
  const items: { key: K | 'custom'; label: string }[] = [
    ...options.map((o) => ({ key: o.key, label: o.label })),
    ...(custom ? [{ key: 'custom' as const, label: applied ? rangeLabel(applied) : 'Dates' }] : []),
  ];

  return (
    <>
      <Tabs
        scroll
        inset
        label="Period"
        items={items}
        value={applied ? 'custom' : value}
        onChange={(k) => (k === 'custom' ? setOpen(true) : onChange(k))}
      />

      <BottomSheet
        visible={open}
        onClose={() => setOpen(false)}
        title="Pick dates"
        subtitle="Tap the first day, then the last day."
        footer={
          <Button
            size="lg"
            label={
              tooLong
                ? `Pick ${maxDays} days or fewer`
                : draft
                  ? `Show ${rangeLabel(draft)}`
                  : from
                    ? 'Now tap the last day'
                    : 'Tap the first day'
            }
            disabled={!draft || tooLong}
            onPress={apply}
          />
        }
      >
            <View style={styles.rangeBand}>
              <View style={[styles.rangeEnd, !(from != null && !to) && styles.rangeEndActive]}>
                <Text style={styles.rangeCaption}>From</Text>
                <Text style={[styles.rangeValue, !from && styles.rangeEmpty]}>
                  {from ? shortDate(from) : 'Pick a day'}
                </Text>
              </View>
              <Text style={styles.rangeArrow}>→</Text>
              <View style={[styles.rangeEnd, from != null && !to && styles.rangeEndNext]}>
                <Text style={styles.rangeCaption}>To</Text>
                <Text style={[styles.rangeValue, !to && styles.rangeEmpty]}>
                  {to ? shortDate(to) : 'Pick a day'}
                </Text>
              </View>
            </View>
            {draft ? (
              <Text style={[styles.rangeMeta, tooLong && styles.rangeMetaBad]}>
                {rangeDays(draft)} day{rangeDays(draft) === 1 ? '' : 's'}
                {tooLong ? ` — the most is ${maxDays}` : ''}
              </Text>
            ) : null}
            <RangeCalendar
              from={from}
              to={to}
              min={custom?.min}
              max={today}
              onChange={(f, t) => {
                setFrom(f);
                setTo(t);
              }}
            />
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  rangeBand: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rangeEnd: {
    flex: 1,
    gap: 2,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  rangeEndActive: { borderColor: colors.indigoTile, backgroundColor: colors.surface },
  rangeEndNext: { borderColor: colors.indigoTile, backgroundColor: colors.surface },
  rangeCaption: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '800',
    color: colors.slate,
    letterSpacing: 0.6,
  },
  rangeValue: { ...typography.bodyStrong, fontSize: 16, color: colors.waterInk },
  rangeEmpty: { color: colors.slate, fontWeight: '600' },
  rangeArrow: { ...typography.bodyStrong, color: colors.slate },
  rangeMeta: {
    ...typography.caption,
    fontSize: 12.5,
    color: colors.slateDeep,
    textAlign: 'center',
    letterSpacing: 0,
    marginTop: -spacing.xs,
  },
  rangeMetaBad: { color: colors.danger, fontWeight: '700' },
});
