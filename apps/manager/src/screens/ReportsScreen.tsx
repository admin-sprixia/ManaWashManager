import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ButtonSkin,
  IconAlert,
  IconBan,
  IconBuilding,
  IconCalendar,
  IconCarSide,
  IconChevronLeft,
  IconDownload,
  IconGift,
  IconHome,
  IconReceipt,
  IconStar,
  IconStore,
  IconTag,
  IconUserPlus,
  IconUsers,
  IconWallet,
  ScreenContainer,
  colors,
  spacing,
  typography,
} from '@mana/ui';
import { api } from '../api/client';
import { useAuth } from '../api/auth';
import { NightArt } from '../components/art/NightArt';
import { BoardStatusStrip } from '../components/board/BoardHeader';
import { CalendarSheet } from '../components/CalendarSheet';
import { PaySplit, ReportCard, ReportLine, ReportTile } from '../components/reports/reportParts';
import { CardsReport, hasCardNews } from '../components/reports/CardsReport';
import { cardCall, type CardReport } from '../components/cards/cardApi';
import { TrendChart } from '../components/reports/TrendChart';
import { formatRupees, istDate } from '../utils/format';
import { shareReportPdf } from '../utils/shareReportPdf';
import type { ReportExportPayload } from '../utils/reportPdf';
import { trendBars, type TrendPoint, type TrendUnit } from '../utils/reportTrend';
import { useShop } from '../offline/ShopProvider';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { Tabs } from '../components/page/Tabs';

type ReportsScreenProps = NativeStackScreenProps<RootStackParamList, 'Reports'>;

type Range = 'today' | 'week' | 'month' | 'year' | 'custom';

interface Stats {
  carsWashed: number;
  revenue: number;
  cash: number;
  upi: number;
  other: number;
  voided: number;
  newCustomers: number;
  repeatCustomers: number;
  pendingNow: number;
  discounts: number;
  expenses: number;
  /** Paid for community plans in the period, less refunds. */
  planIncome?: number;
  planPayments?: number;
  /** Washes at customers' homes (part of carsWashed) and what they brought in (part of revenue). */
  doorstepWashes?: number;
  doorstepRevenue?: number;
  /** Plan cars washed at communities; their money is plan income. */
  communityWashes?: number;
  /** Wash plans sold at the counter (not washes) and what they brought in (part of revenue). */
  shopPlansSold?: number;
  shopPlanRevenue?: number;
  net: number;
  /** Money over the period, and the same number of days before it (servers from 1.0.20). */
  trend?: { unit: TrendUnit; points: TrendPoint[] };
  previous?: { carsWashed: number; revenue: number; expenses: number; net: number };
  label?: string;
  from?: string;
  to?: string;
}

/** Product sales for the period, kept apart from washes (the API's /products/sales summary). */
interface ProductsSummary {
  count: number;
  pieces: number;
  total: number;
  cash: number;
  upi: number;
  profit: number | null;
  uncostedRevenue: number | null;
}

interface RewardsReport {
  freeWashes: number;
  freeValue: number;
  giftsGiven: number;
  gifts: {
    stockItemId: string;
    name: string;
    unit: string;
    count: number;
    quantity: number;
    label: string;
  }[];
  giftsOwedNow: number;
}

const PERIODS: { key: Range; label: string; name: string }[] = [
  { key: 'today', label: 'Today', name: 'today' },
  { key: 'week', label: 'This week', name: 'this week' },
  { key: 'month', label: 'This month', name: 'this month' },
  { key: 'year', label: 'This year', name: 'this year' },
  { key: 'custom', label: 'Dates', name: '' },
];

/** This week's Monday (shop day). */
function monday(): string {
  const weekday = new Date(`${istDate()}T00:00:00Z`).getUTCDay();
  return istDate((weekday + 6) % 7);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Quiet text on the night sky. */
const SOFT = '#B4C2FF';

/** "2026-10-02" → "2 Oct 2026". */
function prettyDate(iso: string): string {
  return `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ''} ${iso.slice(0, 4)}`;
}

function pct(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function ReportsScreen({ navigation }: ReportsScreenProps) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { rewardsOn, info, stock } = useShop();
  const shopName = info?.name?.trim() || 'Your shop';
  const [rewardsReport, setRewardsReport] = useState<RewardsReport | null>(null);
  const [productsReport, setProductsReport] = useState<ProductsSummary | null>(null);
  const [cardsReport, setCardsReport] = useState<CardReport | null>(null);
  const [range, setRange] = useState<Range>('today');
  const [dates, setDates] = useState(() => ({ from: istDate(6), to: istDate() }));
  /** Scrolled off the top, so the clock needs its own dark strip. */
  const [scrolled, setScrolled] = useState(false);
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  /** The latest request, so a slow answer for another period never lands on this one. */
  const latest = useRef(0);

  const period = PERIODS.find((p) => p.key === range) ?? PERIODS[0]!;
  /** This week runs from Monday, so it goes as dates: the server's own week is the last 7 days. */
  const makeQuery = useCallback(() => {
    if (range === 'custom') return { range: 'custom' as const, ...dates };
    if (range === 'week') return { range: 'custom' as const, from: monday(), to: istDate() };
    return { range };
  }, [range, dates]);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    const query = makeQuery();
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const rewardsCall = api.rewards.report
        .$get({ query })
        .then(async (r) => (r.ok ? ((await r.json()) as RewardsReport) : null))
        .catch(() => null);
      const productsCall = api.products.sales
        .$get({ query })
        .then(async (r) => (r.ok ? ((await r.json()).summary as ProductsSummary) : null))
        .catch(() => null);
      const cardsCall = cardCall<CardReport>(() => api['member-cards'].report.$get({ query }), '').then((r) => (r.ok ? r.body : null));
      const [res, rewardsBody, productsBody, cardsBody] = await Promise.all([
        api.jobs.stats.$get({ query }),
        rewardsCall,
        productsCall,
        cardsCall,
      ]);
      if (mine !== latest.current) return;
      if (res.status === 403) {
        setForbidden(true);
        setStats(null);
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        if (body?.error === 'range_too_long') throw new Error('Pick dates within 1 year.');
        throw new Error(`Couldn’t load the report (${res.status}).`);
      }
      const next = (await res.json()) as Stats;
      if (mine !== latest.current) return;
      setRewardsReport(rewardsBody);
      setProductsReport(productsBody);
      setCardsReport(cardsBody);
      setStats(next);
    } catch (e) {
      if (mine !== latest.current) return;
      setStats(null);
      setError(e instanceof Error ? e.message : 'Couldn’t load the report.');
    } finally {
      if (mine === latest.current) setLoading(false);
    }
  }, [makeQuery]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  /** Picking one end past the other moves both, so the dates are never the wrong way round. */
  const pickDate = (day: string) => {
    setDates((d) =>
      picking === 'from'
        ? { from: day, to: day > d.to ? day : d.to }
        : { from: day < d.from ? day : d.from, to: day },
    );
    setPicking(null);
  };

  const openExpenses = () => navigation.navigate('Expenses');

  const onExport = async () => {
    if (exporting) return;
    setExporting(true);
    setError(null);
    try {
      const res = await api.jobs.stats.export.$get({ query: makeQuery() });
      if (res.status === 403) throw new Error('Only the owner can export reports.');
      if (!res.ok) throw new Error(`Could not export (${res.status}).`);
      const payload = (await res.json()) as ReportExportPayload;
      if (range === 'week') payload.label = 'This week';
      await shareReportPdf(payload, {
        name: payload.shop?.name ?? info?.name ?? shopName,
        city: payload.shop?.city ?? info?.city,
        code: payload.shop?.code ?? info?.code,
        generatedBy: user ? { name: user.name, phone: user.phone, role: user.role } : null,
        cards: cardsReport && hasCardNews(cardsReport) ? cardsReport : null,
        rewards:
          payload.rewards ??
          (rewardsReport
            ? {
                freeWashes: rewardsReport.freeWashes,
                freeValue: rewardsReport.freeValue,
                giftsGiven: rewardsReport.giftsGiven,
                giftsOwedNow: rewardsReport.giftsOwedNow,
                gifts: rewardsReport.gifts.map((g) => ({
                  name: g.name,
                  label: g.label,
                  unit: g.unit,
                  quantity: g.quantity,
                })),
              }
            : null),
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not export PDF.';
      if (!/cancel|dismiss/i.test(message)) setError(message);
    } finally {
      setExporting(false);
    }
  };

  const planSales = stats?.shopPlanRevenue ?? 0;
  const planIncome = stats?.planIncome ?? 0;
  const washRevenue = stats ? stats.revenue - planSales : 0;
  const avgTicket =
    stats && stats.carsWashed > 0 ? Math.round(washRevenue / stats.carsWashed / 100) * 100 : 0;
  const totalCustomers = stats ? stats.newCustomers + stats.repeatCustomers : 0;
  const exportDisabled = exporting || forbidden || loading || !stats;
  const loss = stats != null && stats.net < 0;
  const elsewhere =
    stats != null &&
    ((stats.doorstepWashes ?? 0) > 0 || (stats.communityWashes ?? 0) > 0 || planSales > 0);

  const bars = useMemo(
    () =>
      stats?.trend && stats.from && stats.to
        ? trendBars(stats.trend.unit, stats.trend.points, stats.from, stats.to)
        : [],
    [stats],
  );
  const when =
    stats?.from && stats.to
      ? stats.from === stats.to
        ? prettyDate(stats.from)
        : `${prettyDate(stats.from)} – ${prettyDate(stats.to)}`
      : ' ';

  // A day that isn't over only shows yesterday's total; longer periods show the change too.
  const onlyToday = stats?.from === stats?.to && stats?.to === istDate();
  const days =
    stats?.from && stats.to
      ? Math.round((Date.parse(stats.to) - Date.parse(stats.from)) / 86_400_000) + 1
      : 1;
  const beforeLabel = onlyToday ? 'Yesterday' : days === 1 ? 'Day before' : `${days} days before`;
  const before = stats?.previous?.revenue ?? 0;
  const change =
    stats && before > 0 && !onlyToday
      ? Math.round(((stats.revenue - before) / before) * 100)
      : null;

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={(e) => setScrolled(e.nativeEvent.contentOffset.y > 8)}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.indigo}
            colors={[colors.indigo]}
            progressViewOffset={insets.top}
          />
        }
      >
        <View>
          <NightArt
            lotus={{ x: -78, foot: insets.top + 268, h: 176 }}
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
                Reports
              </Text>
              <Pressable
                onPress={() => void onExport()}
                disabled={exportDisabled}
                style={({ pressed }) => [
                  styles.pdf,
                  pressed && styles.squareOn,
                  exportDisabled && !exporting && styles.off,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Share PDF"
              >
                {exporting ? (
                  <ActivityIndicator color={colors.white} size="small" />
                ) : (
                  <IconDownload size={18} color={colors.white} />
                )}
                <Text style={styles.pdfText}>PDF</Text>
              </Pressable>
            </View>

            <Tabs night items={PERIODS} value={range} onChange={setRange} />

            {range === 'custom' ? (
              <View style={styles.dates}>
                {(['from', 'to'] as const).map((end) => (
                  <Pressable
                    key={end}
                    onPress={() => setPicking(end)}
                    style={({ pressed }) => [styles.date, pressed && styles.squareOn]}
                    accessibilityRole="button"
                    accessibilityLabel={`${end === 'from' ? 'From' : 'To'} ${prettyDate(dates[end])}. Change`}
                  >
                    <IconCalendar size={17} color={SOFT} />
                    <View>
                      <Text style={styles.dateLabel}>{end === 'from' ? 'From' : 'To'}</Text>
                      <Text style={styles.dateValue}>{prettyDate(dates[end])}</Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {stats ? (
              <View style={loading && !refreshing ? styles.stale : null}>
                <Text style={styles.lead}>{period.name ? `Earned ${period.name}` : 'Earned'}</Text>
                <Text
                  style={styles.big}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                >
                  {formatRupees(stats.revenue)}
                </Text>
                <Text style={styles.when}>{when}</Text>
                {stats.previous ? (
                  <View style={styles.compare}>
                    {change != null && change !== 0 ? (
                      <Text style={[styles.change, change > 0 ? styles.up : styles.down]}>
                        {change > 0 ? '▲' : '▼'} {Math.abs(change)}%
                      </Text>
                    ) : null}
                    <Text style={styles.compareText}>
                      {beforeLabel}: {formatRupees(before)}
                    </Text>
                  </View>
                ) : null}
                {bars.length > 0 ? (
                  <View style={styles.chart}>
                    <TrendChart bars={bars} />
                  </View>
                ) : null}
              </View>
            ) : (
              <View style={styles.waiting}>
                {loading ? <ActivityIndicator color={SOFT} size="large" /> : null}
              </View>
            )}
          </View>
        </View>

        {error ? (
          <View style={styles.message}>
            <IconAlert size={24} color={colors.danger} />
            <Text style={styles.messageText}>{error}</Text>
            <Pressable onPress={() => void load()} style={styles.retry} accessibilityRole="button">
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : null}
        {forbidden ? (
          <View style={styles.message}>
            <IconBan size={24} color={colors.indigo} />
            <Text style={styles.messageText}>Only the owner can see reports.</Text>
          </View>
        ) : null}

        {stats ? (
          <>
            <ReportCard title="Profit">
              <ReportLine
                first
                label="Money in"
                note={
                  planIncome ? `With ${formatRupees(planIncome)} from community plans` : undefined
                }
                value={formatRupees(stats.revenue + planIncome)}
              />
              <ReportLine
                label="Expenses"
                value={stats.expenses > 0 ? `− ${formatRupees(stats.expenses)}` : formatRupees(0)}
                valueColor={colors.amberDeep}
                onPress={openExpenses}
              />
              <ReportLine
                strong
                label={loss ? 'Loss' : 'You keep'}
                value={formatRupees(Math.abs(stats.net))}
                valueColor={loss ? colors.danger : colors.tealDeep}
              />
            </ReportCard>

            <ReportCard title="Cash and UPI">
              <PaySplit cash={stats.cash} upi={stats.upi} other={stats.other} />
            </ReportCard>

            <View style={styles.tiles}>
              <ReportTile
                Icon={IconCarSide}
                value={String(stats.carsWashed + (stats.communityWashes ?? 0))}
                label="Washes"
                note={stats.carsWashed > 0 ? `${formatRupees(avgTicket)} each` : undefined}
              />
              <ReportTile
                Icon={IconStore}
                value={String(stats.pendingNow)}
                label="In shop now"
                note="Not paid yet"
              />
              <ReportTile
                Icon={IconUserPlus}
                value={String(stats.newCustomers)}
                label="New customers"
              />
              <ReportTile
                Icon={IconUsers}
                value={String(stats.repeatCustomers)}
                label="Came back"
                note={
                  totalCustomers > 0
                    ? `${pct(stats.repeatCustomers, totalCustomers)}% of customers`
                    : undefined
                }
              />
            </View>

            {elsewhere ? (
              <ReportCard title="Where it came from">
                <ReportLine
                  first
                  Icon={IconStore}
                  label="At the shop"
                  note={count(stats.carsWashed - (stats.doorstepWashes ?? 0), 'wash', 'washes')}
                  value={formatRupees(washRevenue - (stats.doorstepRevenue ?? 0))}
                />
                {planSales > 0 ? (
                  <ReportLine
                    Icon={IconWallet}
                    label="Cards and plans"
                    note={`${stats.shopPlansSold ?? 0} sold`}
                    value={formatRupees(planSales)}
                  />
                ) : null}
                {(stats.doorstepWashes ?? 0) > 0 ? (
                  <ReportLine
                    Icon={IconHome}
                    label="At customers’ homes"
                    note={count(stats.doorstepWashes ?? 0, 'wash', 'washes')}
                    value={formatRupees(stats.doorstepRevenue ?? 0)}
                  />
                ) : null}
                {(stats.communityWashes ?? 0) > 0 ? (
                  <ReportLine
                    Icon={IconBuilding}
                    label="At communities"
                    note={count(stats.communityWashes ?? 0, 'wash', 'washes')}
                    value={planIncome ? 'Paid by plans' : '—'}
                  />
                ) : null}
              </ReportCard>
            ) : null}

            {cardsReport && hasCardNews(cardsReport) ? (
              <CardsReport report={cardsReport} onOpen={() => navigation.navigate('MemberCards')} />
            ) : null}

            {productsReport && (productsReport.count > 0 || stock.some((s) => s.forSale)) ? (
              <ReportCard
                title="Products sold"
                link="Details"
                onLink={() => navigation.navigate('Products')}
              >
                <ReportLine
                  first
                  Icon={IconTag}
                  label={count(productsReport.pieces, 'piece', 'pieces')}
                  note={
                    productsReport.total > 0
                      ? `Cash ${formatRupees(productsReport.cash)} · UPI ${formatRupees(productsReport.upi)}`
                      : undefined
                  }
                  value={formatRupees(productsReport.total)}
                />
                <ReportLine
                  Icon={IconReceipt}
                  label="Profit on products"
                  note={
                    productsReport.uncostedRevenue
                      ? `${formatRupees(productsReport.uncostedRevenue)} has no cost set, left out`
                      : undefined
                  }
                  value={
                    productsReport.profit != null &&
                    productsReport.total > (productsReport.uncostedRevenue ?? 0)
                      ? formatRupees(productsReport.profit)
                      : '—'
                  }
                />
                <Text style={styles.foot}>Kept apart: not in the money above.</Text>
              </ReportCard>
            ) : null}

            {rewardsReport &&
            (rewardsOn ||
              rewardsReport.freeWashes > 0 ||
              rewardsReport.giftsGiven > 0 ||
              rewardsReport.giftsOwedNow > 0) ? (
              <ReportCard
                title="Rewards"
                link="Set up"
                onLink={() => navigation.navigate('Rewards')}
              >
                <ReportLine
                  first
                  Icon={IconStar}
                  label="Free washes"
                  note={
                    rewardsReport.freeValue > 0
                      ? `Worth ${formatRupees(rewardsReport.freeValue)}, inside discounts`
                      : undefined
                  }
                  value={String(rewardsReport.freeWashes)}
                />
                <ReportLine
                  Icon={IconGift}
                  label="Gifts given"
                  note={
                    rewardsReport.gifts.length > 0
                      ? rewardsReport.gifts
                          .map((g) =>
                            g.unit === 'pcs' ? `${g.name} × ${g.quantity}` : `${g.name} ${g.label}`,
                          )
                          .join(' · ')
                      : undefined
                  }
                  value={String(rewardsReport.giftsGiven)}
                />
                <ReportLine
                  Icon={IconGift}
                  label="Gifts still owed"
                  value={String(rewardsReport.giftsOwedNow)}
                  valueColor={rewardsReport.giftsOwedNow > 0 ? colors.amberDeep : undefined}
                />
              </ReportCard>
            ) : null}

            <ReportCard title="Also">
              <ReportLine
                first
                Icon={IconTag}
                label="Discounts given"
                value={stats.discounts > 0 ? formatRupees(stats.discounts) : '—'}
              />
              <ReportLine Icon={IconBan} label="Cancelled washes" value={String(stats.voided)} />
            </ReportCard>

            <Pressable
              onPress={() => void onExport()}
              disabled={exportDisabled}
              style={({ pressed }) => [styles.share, (pressed || exportDisabled) && styles.off]}
              accessibilityRole="button"
              accessibilityLabel="Share the full report as a PDF"
            >
              <View style={styles.shareFill}>
                <ButtonSkin />
                {exporting ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <IconDownload size={20} color={colors.white} />
                )}
                <Text style={styles.shareText}>
                  {exporting ? 'Making the PDF' : 'Share full report'}
                </Text>
              </View>
            </Pressable>
          </>
        ) : null}
      </ScrollView>
      <BoardStatusStrip visible={scrolled} />

      <CalendarSheet
        visible={picking != null}
        mode="plain"
        title={picking === 'to' ? 'To' : 'From'}
        subtitle={picking === 'to' ? 'Last day of the report' : 'First day of the report'}
        value={dates[picking ?? 'from']}
        max={istDate()}
        onClose={() => setPicking(null)}
        onSelect={pickDate}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  off: { opacity: 0.5 },
  square: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(155,174,245,0.16)',
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  hero: { paddingHorizontal: spacing.md + 4, paddingBottom: 60, gap: spacing.md },
  scroll: { paddingBottom: spacing.xl, gap: 12, flexGrow: 1 },
  squareOn: { backgroundColor: 'rgba(155,174,245,0.36)' },
  heading: {
    ...typography.heading,
    flex: 1,
    fontSize: 21,
    letterSpacing: -0.3,
    color: colors.white,
  },
  pdf: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(155,174,245,0.16)',
  },
  pdfText: {
    ...typography.label,
    fontSize: 14.5,
    letterSpacing: 0,
    fontWeight: '700',
    color: colors.white,
  },
  // Each as wide as its words, so all five names fit on one line.
  dates: { flexDirection: 'row', gap: 10 },
  date: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 54,
    paddingHorizontal: 13,
    borderRadius: 16,
    backgroundColor: 'rgba(155,174,245,0.14)',
  },
  dateLabel: { fontSize: 12, color: SOFT },
  dateValue: {
    ...typography.label,
    fontSize: 14.5,
    letterSpacing: 0,
    fontWeight: '700',
    color: colors.white,
  },
  stale: { opacity: 0.45 },
  waiting: { height: 180, alignItems: 'center', justifyContent: 'center' },
  lead: { ...typography.body, fontSize: 15, color: SOFT },
  big: {
    fontSize: 46,
    lineHeight: 56,
    fontWeight: '800',
    letterSpacing: -1.4,
    color: colors.white,
  },
  when: { ...typography.body, fontSize: 14, color: SOFT },
  compare: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 9, minHeight: 26 },
  compareText: { ...typography.body, fontSize: 14, color: colors.white },
  change: {
    overflow: 'hidden',
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 4,
    fontSize: 13,
    fontWeight: '800',
  },
  up: { color: '#B9F6D5', backgroundColor: 'rgba(34,197,94,0.24)' },
  down: { color: '#FFD9B0', backgroundColor: 'rgba(245,158,11,0.24)' },
  chart: { marginTop: 18 },

  message: { alignItems: 'center', gap: 10, padding: spacing.lg },
  messageText: { ...typography.body, fontSize: 15.5, color: colors.ink, textAlign: 'center' },
  retry: {
    height: 46,
    paddingHorizontal: 22,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.indigoPale,
  },
  retryText: { ...typography.bodyStrong, fontSize: 15, color: colors.indigo },

  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: spacing.md },
  foot: {
    ...typography.caption,
    fontSize: 12.5,
    letterSpacing: 0,
    color: colors.slateDeep,
    paddingBottom: 8,
  },

  share: { marginHorizontal: spacing.md, borderRadius: 18, marginTop: 4 },
  shareFill: {
    height: 58,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  shareText: { ...typography.bodyStrong, fontSize: 17, fontWeight: '600', color: colors.white },
});
