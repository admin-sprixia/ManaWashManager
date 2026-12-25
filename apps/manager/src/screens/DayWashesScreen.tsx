import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { paymentSplit } from '@mana/domain';
import {
  IconCalendar,
  IconChevronLeft,
  IconReceipt,
  ScreenContainer,
  colors,
  spacing,
  typography,
} from '@mana/ui';
import { api, apiErrorMessage } from '../api/client';
import { NetworkError } from '../api/network';
import { useAuth } from '../api/auth';
import { NightArt } from '../components/art/NightArt';
import { CalendarSheet } from '../components/CalendarSheet';
import { BoardEmpty } from '../components/board/BoardEmpty';
import { BoardStatusStrip } from '../components/board/BoardHeader';
import { BoardSectionHeader } from '../components/board/BoardSectionHeader';
import { JobRow } from '../components/board/JobRow';
import { WeekStrip, mondayOf, shiftDay } from '../components/board/WeekStrip';
import { PaySplit, ReportCard, ReportLine } from '../components/reports/reportParts';
import type { BoardJob } from '../offline/types';
import { formatDay, formatRupees, istDate } from '../utils/format';
import type { TrendPoint, TrendUnit } from '../utils/reportTrend';
import type { RootStackParamList } from '../navigation/RootNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'DayWashes'>;

const IST_OFFSET_MS = 330 * 60_000;
/** Quiet text on the night sky. */
const SOFT = '#B4C2FF';

/** The IST shop day (YYYY-MM-DD) a timestamp falls on. */
function dayOf(iso: string): string {
  return new Date(new Date(iso).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** "Sunday, 8 November" for the hero. */
function longDay(date: string): string {
  return new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

interface Section {
  key: string;
  title: string;
  tone?: 'default' | 'alert';
  data: BoardJob[];
}

/**
 * The owner looks back at one day from the home screen: yesterday by default, another from the week
 * across the top or the calendar. What came in and how, then every wash started or paid that day:
 * still open, paid, and voided.
 */
export function DayWashesScreen({ navigation, route }: Props) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const today = istDate();
  const [date, setDate] = useState(route.params?.date ?? istDate(1));
  const [jobs, setJobs] = useState<BoardJob[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  /** Scrolled off the top, so the clock needs its own dark strip. */
  const [scrolled, setScrolled] = useState(false);
  /** Money by day, for the bars in the week; days already seen stay. */
  const [money, setMoney] = useState<Record<string, number>>({});
  const min = istDate(730);
  const monday = mondayOf(date);
  /** The latest day asked for, so a slow answer for another never lands on this one. */
  const latest = useRef(0);

  const load = useCallback(async (day: string) => {
    const mine = ++latest.current;
    setError(null);
    try {
      const res = await api.jobs.day.$get({ query: { date: day } });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'Couldn’t load that day.'));
      const body = (await res.json()) as unknown as { date: string; jobs: BoardJob[] };
      if (mine === latest.current) setJobs(body.jobs);
    } catch (e) {
      if (mine !== latest.current) return;
      setJobs((j) => j ?? []);
      setError(
        e instanceof NetworkError
          ? 'You’re offline. Past days need a connection.'
          : e instanceof Error
            ? e.message
            : 'Couldn’t load that day.',
      );
    }
  }, []);

  useEffect(() => {
    setJobs(null);
    void load(date);
  }, [date, load]);

  /** The week's bars. They only decorate, so without them (offline, an older server) the days stand alone. */
  const loadWeek = useCallback(async (from: string) => {
    const now = istDate();
    const sunday = shiftDay(from, 6);
    const to = sunday > now ? now : sunday;
    try {
      const res = await api.jobs.stats.$get({ query: { range: 'custom', from, to } });
      if (!res.ok) return;
      const body = (await res.json()) as {
        revenue: number;
        trend?: { unit: TrendUnit; points: TrendPoint[] };
      };
      const days: Record<string, number> = {};
      if (from === to) days[from] = body.revenue;
      else if (body.trend?.unit === 'day') {
        for (let d = from; d <= to; d = shiftDay(d, 1)) days[d] = 0;
        for (const p of body.trend.points) days[p.key] = p.revenue;
      }
      setMoney((m) => ({ ...m, ...days }));
    } catch {
      // No bars.
    }
  }, []);

  useEffect(() => {
    void loadWeek(monday);
  }, [monday, loadWeek]);

  const summary = useMemo(() => {
    const all = jobs ?? [];
    const paid = all.filter(
      (j) => j.status === 'paid' && j.completedAt && dayOf(j.completedAt) === date,
    );
    let cash = 0;
    let upi = 0;
    let other = 0;
    for (const j of paid) {
      const s = paymentSplit(j);
      cash += s.cash + s.extraCash;
      upi += s.upi;
      other += s.other;
    }
    const collected = paid.reduce((sum, j) => sum + j.total, 0);
    return {
      paid,
      collected,
      cash,
      upi,
      other,
      average: paid.length ? Math.round(collected / paid.length) : 0,
      open: all.filter((j) => j.status !== 'paid' && j.status !== 'void'),
      voided: all.filter((j) => j.status === 'void'),
    };
  }, [jobs, date]);

  const sections = useMemo<Section[]>(
    () =>
      [
        { key: 'open', title: 'Not paid yet', tone: 'alert' as const, data: summary.open },
        { key: 'paid', title: 'Paid', data: summary.paid },
        { key: 'void', title: 'Voided · not counted', data: summary.voided },
      ].filter((s) => s.data.length > 0),
    [summary],
  );

  const onOpen = useCallback(
    (job: BoardJob) => navigation.navigate('JobDetail', { jobId: job.id }),
    [navigation],
  );
  const now = useMemo(() => new Date(), [jobs]); // eslint-disable-line react-hooks/exhaustive-deps

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([load(date), loadWeek(monday)]);
    setRefreshing(false);
  };

  const label = date === today ? 'Today' : date === istDate(1) ? 'Yesterday' : null;
  const loading = jobs == null;
  const count = summary.paid.filter((j) => !j.planSaleId).length;

  const header = (
    <>
      <View>
        <NightArt
          lotus={{ x: -78, foot: insets.top + 346, h: 126 }}
          starsTo={0.5}
          wave={{ color: colors.surface, depth: 0.7 }}
        />
        <View style={[styles.hero, { paddingTop: insets.top + spacing.sm }]}>
          <View style={styles.top}>
            <Pressable
              onPress={() => navigation.goBack()}
              style={({ pressed }) => [styles.square, pressed && styles.squareOn]}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <IconChevronLeft size={21} color={colors.white} />
            </Pressable>
            <Text style={styles.heading} accessibilityRole="header">
              Earlier days
            </Text>
            <Pressable
              onPress={() => setCalendarOpen(true)}
              style={({ pressed }) => [styles.square, pressed && styles.squareOn]}
              accessibilityRole="button"
              accessibilityLabel="Pick a date"
            >
              <IconCalendar size={20} color={colors.white} />
            </Pressable>
          </View>

          <WeekStrip date={date} today={today} min={min} money={money} onPick={setDate} />

          <View>
            <Text style={styles.lead}>
              {label ? `${label}, ${formatDay(date).replace(/^\w+,? /, '')}` : longDay(date)}
            </Text>
            {loading ? (
              <View style={styles.bigSpace}>
                <ActivityIndicator color={SOFT} />
              </View>
            ) : (
              <Text
                style={styles.big}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
              >
                {error ? '–' : formatRupees(summary.collected)}
              </Text>
            )}
            <Text style={styles.note}>
              {loading || error ? ' ' : `${count} ${count === 1 ? 'wash' : 'washes'} paid`}
            </Text>
          </View>
        </View>
      </View>

      {!loading && summary.paid.length > 0 ? (
        <ReportCard title="Cash and UPI">
          <PaySplit cash={summary.cash} upi={summary.upi} other={summary.other} />
          <ReportLine
            Icon={IconReceipt}
            label="Average for one bill"
            value={formatRupees(Math.round(summary.average / 100) * 100)}
          />
        </ReportCard>
      ) : null}
    </>
  );

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <SectionList
        style={styles.list}
        sections={loading ? [] : sections}
        keyExtractor={(j) => j.id}
        stickySectionHeadersEnabled={false}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={(e) => setScrolled(e.nativeEvent.contentOffset.y > 8)}
        ListHeaderComponent={header}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.indigo}
            colors={[colors.indigo]}
            progressViewOffset={insets.top}
          />
        }
        renderSectionHeader={({ section }) => (
          <BoardSectionHeader
            title={section.title}
            count={section.data.length}
            tone={section.tone}
          />
        )}
        renderItem={({ item }) => (
          <JobRow
            job={item}
            busy={false}
            onOpen={onOpen}
            onAction={onOpen}
            viewerRole={user?.role ?? 'staff'}
            now={now}
            showTime
          />
        )}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          loading ? null : (
            <BoardEmpty
              title={error ? 'Couldn’t load this day' : 'No washes this day'}
              body={error ?? (date === today ? 'New washes show here.' : 'Tap another day above.')}
            >
              {error ? (
                <Pressable
                  onPress={() => void onRefresh()}
                  style={styles.retry}
                  accessibilityRole="button"
                >
                  <Text style={styles.retryText}>Try again</Text>
                </Pressable>
              ) : null}
            </BoardEmpty>
          )
        }
      />
      <BoardStatusStrip visible={scrolled} />

      <CalendarSheet
        visible={calendarOpen}
        mode="plain"
        value={date}
        max={today}
        min={min}
        title="Pick a day"
        subtitle="See every wash started or paid that day."
        onClose={() => setCalendarOpen(false)}
        onSelect={(d) => {
          setCalendarOpen(false);
          setDate(d);
        }}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, backgroundColor: colors.surface },
  listContent: { paddingBottom: spacing.xxl },
  hero: { paddingHorizontal: spacing.md + 4, paddingBottom: 66, gap: spacing.md },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  square: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(155,174,245,0.16)',
  },
  squareOn: { backgroundColor: 'rgba(155,174,245,0.36)' },
  heading: {
    ...typography.heading,
    flex: 1,
    fontSize: 21,
    letterSpacing: -0.3,
    color: colors.white,
  },
  lead: { ...typography.body, fontSize: 15, color: SOFT },
  big: {
    fontSize: 46,
    lineHeight: 56,
    fontWeight: '800',
    letterSpacing: -1.4,
    color: colors.white,
  },
  bigSpace: { height: 56, alignItems: 'flex-start', justifyContent: 'center' },
  note: { ...typography.body, fontSize: 15, color: SOFT },
  retry: {
    marginTop: spacing.md,
    height: 46,
    paddingHorizontal: 22,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.indigoPale,
  },
  retryText: { ...typography.bodyStrong, fontSize: 15, color: colors.indigo },
});
