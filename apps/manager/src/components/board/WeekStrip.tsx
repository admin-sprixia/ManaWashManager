import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { IconChevronLeft, IconChevronRight, colors, typography } from '@mana/ui';
import { formatDay, formatRupees } from '../../utils/format';
import { MONTH_NAMES, WEEKDAYS } from '../CalendarSheet';

const SOFT = '#B4C2FF';
const BAR = 30;

export function shiftDay(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** The Monday of a day's week. */
export function mondayOf(date: string): string {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return shiftDay(date, -((weekday + 6) % 7));
}

/** One week on the night header: a tap opens a day, and each day's bar is its money beside the others'. */
export function WeekStrip({
  date,
  today,
  min,
  money,
  onPick,
}: {
  date: string;
  today: string;
  min: string;
  /** Money by day; a day that isn't known yet has no entry, and shows no bar. */
  money: Record<string, number>;
  onPick: (date: string) => void;
}) {
  const monday = mondayOf(date);
  const days = WEEKDAYS.map((name, i) => ({ name, day: shiftDay(monday, i) }));
  const top = Math.max(1, ...days.map((d) => money[d.day] ?? 0));
  const last = shiftDay(monday, 7) > today;
  const first = shiftDay(monday, -1) < min;

  /** The same weekday a week away, kept within the days that can be opened. */
  const jump = (by: number) => {
    const to = shiftDay(date, by);
    onPick(to > today ? today : to < min ? min : to);
  };

  return (
    <View>
      <View style={styles.head}>
        <Text style={styles.month}>
          {MONTH_NAMES[Number(date.slice(5, 7)) - 1]} {date.slice(0, 4)}
        </Text>
        <Pressable
          onPress={() => jump(-7)}
          disabled={first}
          hitSlop={6}
          style={({ pressed }) => [styles.arrow, pressed && styles.pressed, first && styles.off]}
          accessibilityRole="button"
          accessibilityLabel="Week before"
        >
          <IconChevronLeft size={18} color={colors.white} />
        </Pressable>
        <Pressable
          onPress={() => jump(7)}
          disabled={last}
          hitSlop={6}
          style={({ pressed }) => [styles.arrow, pressed && styles.pressed, last && styles.off]}
          accessibilityRole="button"
          accessibilityLabel="Week after"
        >
          <IconChevronRight size={18} color={colors.white} />
        </Pressable>
      </View>
      <View style={styles.week}>
        {days.map(({ name, day }) => {
          const on = day === date;
          const closed = day > today || day < min;
          const amount = money[day] ?? 0;
          return (
            <Pressable
              key={day}
              onPress={() => onPick(day)}
              disabled={closed}
              style={({ pressed }) => [
                styles.day,
                on && styles.dayOn,
                pressed && !on && styles.pressed,
                closed && styles.off,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: on, disabled: closed }}
              accessibilityLabel={
                money[day] != null ? `${formatDay(day)}, ${formatRupees(amount)}` : formatDay(day)
              }
            >
              <View style={styles.barSpace}>
                {amount > 0 ? (
                  <View
                    style={[
                      styles.bar,
                      on && styles.barOn,
                      { height: Math.max(4, (amount / top) * BAR) },
                    ]}
                  />
                ) : null}
              </View>
              <Text style={[styles.number, on && styles.numberOn]} maxFontSizeMultiplier={1.1}>
                {Number(day.slice(8, 10))}
              </Text>
              <Text
                style={[styles.name, on && styles.nameOn]}
                numberOfLines={1}
                maxFontSizeMultiplier={1.05}
              >
                {name}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  month: { ...typography.body, flex: 1, fontSize: 15, color: SOFT },
  arrow: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(155,174,245,0.16)',
  },
  pressed: { backgroundColor: 'rgba(155,174,245,0.36)' },
  off: { opacity: 0.35 },
  week: { flexDirection: 'row', gap: 6 },
  day: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 9,
    paddingBottom: 9,
    borderRadius: 16,
    backgroundColor: 'rgba(155,174,245,0.12)',
  },
  dayOn: { backgroundColor: colors.white },
  barSpace: { height: BAR, justifyContent: 'flex-end', marginBottom: 6 },
  bar: { width: 12, borderRadius: 4, backgroundColor: '#6F84E8' },
  barOn: { backgroundColor: '#3446B4' },
  number: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: colors.white },
  numberOn: { color: colors.indigo, fontWeight: '800' },
  name: { fontSize: 11.5, lineHeight: 15, color: SOFT },
  nameOn: { color: colors.indigo, fontWeight: '600' },
});
