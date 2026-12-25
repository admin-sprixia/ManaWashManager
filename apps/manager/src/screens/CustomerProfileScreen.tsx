import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  LayoutAnimation,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Button,
  IconChevronDown,
  IconChevronRight,
  IconEdit,
  IconPerson,
  IconPhone,
  IconPlus,
  IconWallet,
  IconWhatsApp,
  ScreenContainer,
  VehicleArt,
  colors,
  spacing,
  typography,
} from '@mana/ui';
import { NightArt } from '../components/art/NightArt';
import { ActionRow, FactRow, JobCard } from '../components/jobDetail/JobDetailParts';
import { HeaderButton, PageHeader } from '../components/page/PageHeader';
import { HeroPill, HeroStats } from '../components/page/PageHero';
import { SOFT, TILE, look } from '../components/page/look';
import { Tile, TileCard } from '../components/TileCard';
import { api } from '../api/client';
import { STATUS_LABEL, spacedPlate, vehicleSizeName } from '../utils/jobs';
import { buildWhatsAppLink, formatRelativeDate, formatRupees } from '../utils/format';
import { SHOP } from '../config/shop';
import { useShop } from '../offline/ShopProvider';
import { useSync } from '../offline/SyncProvider';
import { useCardOffers } from '../components/cards/cardApi';
import { SellPlanSheet } from '../components/newWash/SellPlanSheet';
import { PlanVehicleSheet, type PlanVehicle } from '../components/plans/PlanVehicleSheet';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { CustomerRewards } from '../components/rewards/CustomerRewards';
import { NumberPlate } from '../components/NumberPlate';
import { useMinute } from '../utils/useMinute';
import { useAuth } from '../api/auth';
import { CustomerCommunities, type CustomerCommunity } from '../components/CustomerCommunities';
import { canSeeWashAmount, paymentLabel, type JobStatus } from '@mana/domain';

type CustomerProfileScreenProps = NativeStackScreenProps<RootStackParamList, 'CustomerProfile'>;

interface VehicleItem {
  id: string;
  registrationNumber: string;
  vehicleTypeId?: string;
  vehicleType: { name: string; category?: string };
  make?: string | null;
  model?: string | null;
}

interface HistoryJob {
  /** Set on the bill a card or plan was sold on: money, but not a wash. */
  planSaleId?: string | null;
  id: string;
  status: JobStatus;
  total: number;
  discount?: number;
  discountReason?: string | null;
  paymentMethod?: string | null;
  cashAmount?: number | null;
  createdAt: string;
  completedAt?: string | null;
  vehicle: { registrationNumber: string; vehicleType?: { name: string } | null };
  jobServices: { quantity?: number; service: { name: string } }[];
}

interface ProfileData {
  customer: {
    id: string;
    name: string | null;
    /** Null when the customer didn't give a number. */
    phone: string | null;
    source?: string | null;
    marketingConsent?: boolean;
    createdAt: string;
  };
  vehicles: VehicleItem[];
  /** The newest page of jobs; older pages are appended by "Load older visits". */
  history: HistoryJob[];
  hasMoreHistory: boolean;
  /** Where they live with us and their plans there; only on the first page. */
  communities?: CustomerCommunity[];
  visitCount: number;
  lifetimeSpend: number;
  paidCount: number;
  lastVisit: string | null;
}

type LoadState = ProfileData | null | undefined;

const HISTORY_PREVIEW = 5;
const OPEN_STATUSES: JobStatus[] = ['waiting', 'washing', 'ready'];

const SOURCE_LABEL: Record<string, string> = {
  google: 'Found on Google',
  friend: 'Referred by a friend',
  board: 'Saw our board',
  instagram: 'Found on Instagram',
  app: 'Asked in the Mana Wash app',
  community: 'Added by the team at a community',
  community_app: 'Joined a community in the app',
  other: 'Other source',
};

function isWalkIn(reg: string): boolean {
  return reg.startsWith('WALK-IN');
}

function formatPhoneIntl(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  const local = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  if (local.length === 10) return `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
  return phone;
}

function customerInitials(name: string | null): string | null {
  const parts = (name?.trim() ?? '').split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function monthKey(input: string): string {
  return new Date(input).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

function timeOf(input: string): string {
  return new Date(input).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

/** The service this customer picks most often, once there's enough history to call it a habit. */
function favouriteService(history: HistoryJob[]): string | null {
  const counts = new Map<string, number>();
  let jobs = 0;
  for (const job of history) {
    if (job.status === 'void' || job.planSaleId) continue;
    jobs++;
    for (const js of job.jobServices)
      counts.set(js.service.name, (counts.get(js.service.name) ?? 0) + 1);
  }
  if (jobs < 2) return null;
  let best: string | null = null;
  let bestCount = 1;
  for (const [name, count] of counts) {
    if (count > bestCount) {
      best = name;
      bestCount = count;
    }
  }
  return best;
}

export function CustomerProfileScreen({ route, navigation }: CustomerProfileScreenProps) {
  const { customerId } = route.params;
  const insets = useSafeAreaInsets();
  const { rewardsOn } = useShop();
  const [data, setData] = useState<LoadState>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const { online } = useSync();
  /** Selling a plan: first which vehicle, then the plans for it. */
  const [pickingVehicle, setPickingVehicle] = useState(false);
  const hasCards = useCardOffers().length > 0;
  const { user, isOwner, isManager } = useAuth();
  const now = useMinute();
  const canEdit = (isOwner || isManager) && online;
  const showAmountOf = (job: HistoryJob) => canSeeWashAmount(job.status, user?.role ?? 'staff', job.completedAt, now);
  const [planFor, setPlanFor] = useState<PlanVehicle | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await api.customers[':id'].$get({ param: { id: customerId }, query: {} });
      if (!res.ok) throw new Error(`Could not load this customer (${res.status}).`);
      setData((await res.json()) as ProfileData | null);
    } catch (e) {
      setData(null);
      setError(
        e instanceof Error
          ? e.message
          : 'Check the connection and try again.',
      );
    }
  }, [customerId]);

  const [loadingMore, setLoadingMore] = useState(false);
  const loadOlder = async () => {
    const oldest = data?.history[data.history.length - 1];
    if (!data || !oldest || loadingMore) return;
    setLoadingMore(true);
    setActionError(null);
    try {
      const res = await api.customers[':id'].$get({
        param: { id: customerId },
        query: { before: oldest.createdAt },
      });
      const page = res.ok ? ((await res.json()) as ProfileData | null) : null;
      if (!page) throw new Error();
      setData((prev) =>
        prev ? { ...prev, history: [...prev.history, ...page.history], hasMoreHistory: page.hasMoreHistory } : prev,
      );
    } catch {
      setActionError('Couldn’t load older visits. Check the connection and try again.');
    } finally {
      setLoadingMore(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const insights = useMemo(() => {
    if (!data) return null;
    const { history } = data;
    const open = history.filter((j) => OPEN_STATUSES.includes(j.status));
    const perVehicle = new Map<string, { visits: number; last: string }>();
    for (const job of history) {
      if (job.status === 'void' || job.planSaleId) continue; // a card's bill isn't a wash
      const reg = job.vehicle.registrationNumber;
      const prev = perVehicle.get(reg);
      perVehicle.set(reg, { visits: (prev?.visits ?? 0) + 1, last: prev?.last ?? job.createdAt });
    }
    return {
      avgTicket: data.paidCount > 0 ? Math.round(data.lifetimeSpend / data.paidCount / 100) * 100 : null,
      openCount: open.length,
      openJobId: open.length === 1 ? open[0]!.id : null,
      openTotal: open.reduce((sum, j) => sum + j.total, 0),
      favourite: favouriteService(history),
      perVehicle,
    };
  }, [data]);

  const openWhatsApp = (phone: string, message: string) => {
    setActionError(null);
    Linking.openURL(buildWhatsAppLink(phone, message)).catch(() => {
      setActionError('Couldn’t open WhatsApp. Is it installed?');
    });
  };

  const callPhone = (phone: string) => {
    setActionError(null);
    const digits = phone.replace(/\D/g, '');
    Linking.openURL(`tel:+${digits.length === 10 ? `91${digits}` : digits}`).catch(() => {
      setActionError('Couldn’t start a call on this phone.');
    });
  };

  if (data === undefined || !data || !insights) {
    return (
      <ScreenContainer noPadding edges={['bottom']}>
        <PageHeader title="Customer" onBack={() => navigation.goBack()} foot />
        <View style={styles.centerFill}>
          {data === undefined ? (
            <ActivityIndicator color={TILE} size="large" />
          ) : (
            <>
              <Text style={look.emptyTitle}>Couldn’t load this customer</Text>
              <Text style={look.emptyBody}>{error ?? 'This customer could not be found.'}</Text>
              <Button label="Try again" variant="secondary" onPress={() => void load()} />
            </>
          )}
        </View>
      </ScreenContainer>
    );
  }

  const { customer, vehicles, history } = data;
  const planPaid = (data.communities ?? [])
    .flatMap((m) => m.orders.flatMap((o) => o.receipts))
    .reduce((sum, r) => sum + r.amount - r.refunded, 0);
  const firstName = customer.name?.trim().split(/\s+/)[0] ?? null;
  const displayName = customer.name?.trim() || (customer.phone ? formatPhoneIntl(customer.phone) : 'Customer');
  const initials = customerInitials(customer.name);
  const phoneDisplay = customer.phone ? formatPhoneIntl(customer.phone) : 'No mobile number';
  const washableVehicles = vehicles.filter((v) => !isWalkIn(v.registrationNumber));
  /** Membership cards take the place of plans once the branch sells them: their cars go along. */
  const sellPlan = () => {
    if (!hasCards) return setPickingVehicle(true);
    navigation.navigate('MemberCards', {
      sellTo: {
        customerId: customer.id,
        phone: customer.phone ?? '',
        name: customer.name?.trim() ?? '',
        // The sell page lists their cars to tick.
        cars: [],
        priceFor: washableVehicles.find((v) => v.vehicleType.category === 'car')?.vehicleType.name,
      },
    });
  };
  const primaryReg =
    history.find((j) => !isWalkIn(j.vehicle.registrationNumber))?.vehicle.registrationNumber ??
    washableVehicles[0]?.registrationNumber;
  const loyalty =
    data.visitCount >= 10
      ? 'Regular'
      : data.visitCount > 1
        ? 'Came back'
        : 'New customer';
  const since = new Date(customer.createdAt).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });

  const visibleHistory = showAllHistory ? history : history.slice(0, HISTORY_PREVIEW);
  const groups: { month: string; jobs: HistoryJob[] }[] = [];
  for (const job of visibleHistory) {
    const month = monthKey(job.createdAt);
    const last = groups[groups.length - 1];
    if (last && last.month === month) last.jobs.push(job);
    else groups.push({ month, jobs: [job] });
  }

  const startWash = (registration?: string) =>
    navigation.navigate('NewWash', registration ? { registration } : undefined);

  const greetingMessage = `Hi${firstName ? ` ${firstName}` : ''}, this is ${SHOP.name}. How can we help you today?`;

  const toggleHistory = () => {
    LayoutAnimation.configureNext({
      duration: 220,
      update: { type: LayoutAnimation.Types.easeInEaseOut },
    });
    setShowAllHistory((v) => !v);
  };

  return (
    <ScreenContainer noPadding edges={[]}>
      <PageHeader
        title="Customer"
        onBack={() => navigation.goBack()}
        right={
          canEdit ? (
            <HeaderButton Icon={IconEdit} text="Edit" label="Edit customer" onPress={() => navigation.navigate('EditCustomer', { customerId })} />
          ) : null
        }
      />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View>
          <NightArt
            lotus={{ x: -78, foot: -34, h: 150 }}
            soft
            starsFrom={0.5}
            starsTo={0.55}
            wave={{ color: colors.surface, depth: 0.62 }}
          />
          <View style={styles.hero}>
            <View style={styles.who}>
              <View style={styles.avatar}>
                {initials ? (
                  <Text style={styles.avatarText}>{initials}</Text>
                ) : (
                  <IconPerson size={28} color={TILE} />
                )}
              </View>
              <View style={styles.whoCopy}>
                <Text style={styles.name} numberOfLines={2}>
                  {displayName}
                </Text>
                {customer.name?.trim() || !customer.phone ? <Text style={styles.phone}>{phoneDisplay}</Text> : null}
              </View>
            </View>
            <View style={styles.known}>
              <HeroPill label={loyalty} tone={data.visitCount > 1 ? 'good' : 'plain'} />
              <Text style={styles.since}>Since {since}</Text>
            </View>
            {/* What a customer has spent is the owner's to see. */}
            <HeroStats
              items={
                isOwner
                  ? [
                      { label: data.visitCount === 1 ? 'Visit' : 'Visits', value: data.visitCount },
                      { label: 'Spent', value: formatRupees(data.lifetimeSpend) },
                      {
                        label: 'Each visit',
                        value: insights.avgTicket != null ? formatRupees(insights.avgTicket) : '—',
                      },
                    ]
                  : [
                      { label: data.visitCount === 1 ? 'Visit' : 'Visits', value: data.visitCount },
                      { label: 'Last visit', value: data.lastVisit ? formatRelativeDate(data.lastVisit) : '—' },
                    ]
              }
            />
          </View>
        </View>

        <View style={styles.cards}>
          {insights.openCount > 0 ? (
            <Pressable
              onPress={() => navigation.push('JobDetail', { jobId: insights.openJobId! })}
              disabled={!insights.openJobId}
              style={({ pressed }) => [look.notice, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <View style={styles.dueDot} />
              <Text style={[look.noticeText, styles.due]}>
                {formatRupees(insights.openTotal)} to collect
                {insights.openCount > 1 ? ` · ${insights.openCount} washes` : ''}
              </Text>
              {insights.openJobId ? <IconChevronRight size={16} color={colors.amberDeep} /> : null}
            </Pressable>
          ) : null}
          {actionError ? <Text style={styles.actionError}>{actionError}</Text> : null}

          {customer.phone ? (
            <TileCard>
              <Tile Icon={IconPhone} label="Call" onPress={() => callPhone(customer.phone!)} />
              <Tile
                Icon={WhatsAppGlyph}
                label="WhatsApp"
                onPress={() => openWhatsApp(customer.phone!, greetingMessage)}
              />
              {/* A plan's messages go on WhatsApp, so selling one needs the number. */}
              {online ? (
                <Tile Icon={IconWallet} label={hasCards ? 'Sell card' : 'Sell plan'} onPress={sellPlan} />
              ) : null}
            </TileCard>
          ) : null}

          <JobCard title={vehicles.length > 1 ? `Vehicles · ${vehicles.length}` : 'Vehicle'}>
            {vehicles.map((v, index) => {
              const stats = insights.perVehicle.get(v.registrationNumber);
              const walkIn = isWalkIn(v.registrationNumber);
              return (
                <View key={v.id} style={[styles.row, index > 0 && look.dividerTop]}>
                  <VehicleArt {...v.vehicleType} style={styles.art} />
                  <View style={styles.vehicle}>
                    {walkIn ? <Text style={look.rowTitle}>Walk-in</Text> : <NumberPlate number={v.registrationNumber} />}
                    <Text style={look.rowMeta} numberOfLines={1}>
                      {[
                        vehicleSizeName(v.vehicleType),
                        stats ? `${stats.visits} ${stats.visits === 1 ? 'wash' : 'washes'}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  {/* With one vehicle, the button at the foot already does this. */}
                  {walkIn || washableVehicles.length < 2 ? null : (
                    <Pressable
                      onPress={() => startWash(v.registrationNumber)}
                      style={({ pressed }) => [styles.washBtn, pressed && styles.pressed]}
                      accessibilityRole="button"
                      accessibilityLabel={`New wash for ${v.registrationNumber}`}
                      hitSlop={6}
                    >
                      <IconPlus size={14} color={colors.indigo} />
                      <Text style={styles.washText}>Wash</Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
            {canEdit ? (
              <ActionRow
                first={vehicles.length === 0}
                Icon={IconPlus}
                label="Add a vehicle"
                onPress={() => navigation.navigate('EditVehicle', { customerId })}
              />
            ) : (
              <ActionRow
                first={vehicles.length === 0}
                Icon={IconPlus}
                label="Another vehicle"
                note="Starts a new wash"
                onPress={() => navigation.navigate('NewWash', { addVehicleFor: customerId })}
              />
            )}
          </JobCard>

          <JobCard title="About">
            <FactRow first label="Last visit" value={data.lastVisit ? formatRelativeDate(data.lastVisit) : 'No visits yet'} />
            {insights.favourite ? <FactRow label="Usual wash" value={insights.favourite} /> : null}
            {customer.source ? (
              <FactRow label="Came from" value={SOURCE_LABEL[customer.source] ?? customer.source} />
            ) : null}
            {planPaid > 0 ? <FactRow label="Plans paid" value={formatRupees(planPaid)} /> : null}
          </JobCard>

          {data.communities?.length ? (
            <View style={styles.block}>
              <Text style={look.section}>Communities</Text>
              <CustomerCommunities
                communities={data.communities}
                onOpenPlace={(placeId) => navigation.navigate('Place', { placeId })}
              />
            </View>
          ) : null}

          {rewardsOn ? <CustomerRewards customerId={customerId} /> : null}

          <View style={styles.block}>
            <Text style={look.section}>History</Text>
            {history.length === 0 ? (
              <JobCard>
                <Text style={styles.none}>No visits yet</Text>
              </JobCard>
            ) : null}
            {groups.map((group) => (
              <JobCard key={group.month} title={group.month}>
                {group.jobs.map((job, index) => {
                  const date = new Date(job.createdAt);
                  const isVoid = job.status === 'void';
                  const pay = job.paymentMethod ? paymentLabel({ paymentMethod: job.paymentMethod, cashAmount: job.cashAmount }) : null;
                  const reg = job.vehicle.registrationNumber;
                  return (
                    <Pressable
                      key={job.id}
                      onPress={() => navigation.push('JobDetail', { jobId: job.id })}
                      disabled={!isOwner && !isManager}
                      style={({ pressed }) => [styles.row, index > 0 && look.dividerTop, pressed && styles.pressed]}
                      accessibilityRole="button"
                    >
                      <View style={styles.date}>
                        <Text style={[styles.day, isVoid && styles.quiet]}>{date.getDate()}</Text>
                        <Text style={styles.weekday}>{date.toLocaleDateString('en-IN', { weekday: 'short' })}</Text>
                      </View>
                      <View style={styles.copy}>
                        <Text style={[look.rowTitle, isVoid && styles.struck]} numberOfLines={2}>
                          {job.jobServices
                            .map((js) =>
                              js.quantity && js.quantity > 1 ? `${js.service.name} ×${js.quantity}` : js.service.name,
                            )
                            .join(' · ')}
                        </Text>
                        <Text style={look.rowMeta} numberOfLines={1}>
                          {[
                            vehicles.length > 1 ? (isWalkIn(reg) ? 'Walk-in' : spacedPlate(reg)) : null,
                            timeOf(job.createdAt),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                        {showAmountOf(job) && job.discount && job.discount > 0 ? (
                          <Text style={styles.discount}>
                            {formatRupees(job.discount)} off
                            {job.discountReason ? ` · ${job.discountReason}` : ''}
                          </Text>
                        ) : null}
                      </View>
                      <View style={styles.right}>
                        {showAmountOf(job) ? (
                          <Text style={[styles.price, isVoid && styles.struck]}>{formatRupees(job.total)}</Text>
                        ) : null}
                        <Text style={[styles.status, { color: STATUS_COLOR[job.status] }]}>
                          {STATUS_LABEL[job.status]}
                          {job.status === 'paid' && pay ? ` · ${pay}` : ''}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </JobCard>
            ))}
            {history.length > HISTORY_PREVIEW ? (
              <Pressable
                onPress={toggleHistory}
                style={({ pressed }) => [styles.more, pressed && styles.pressed]}
                accessibilityRole="button"
              >
                <Text style={styles.moreText}>{showAllHistory ? 'Show less' : `Show all ${data.visitCount}`}</Text>
                <View style={showAllHistory ? styles.chevronUp : undefined}>
                  <IconChevronDown size={16} color={TILE} />
                </View>
              </Pressable>
            ) : null}
            {showAllHistory && data.hasMoreHistory ? (
              <Pressable
                onPress={() => void loadOlder()}
                disabled={loadingMore}
                style={({ pressed }) => [styles.more, pressed && styles.pressed]}
                accessibilityRole="button"
              >
                {loadingMore ? (
                  <ActivityIndicator color={TILE} />
                ) : (
                  <Text style={styles.moreText}>Older visits</Text>
                )}
              </Pressable>
            ) : null}
          </View>
        </View>
      </ScrollView>

      <View style={[look.footer, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
        <Button label="New wash" size="lg" onPress={() => startWash(primaryReg)} />
      </View>

      <PlanVehicleSheet
        visible={pickingVehicle}
        customerPhone={data.customer.phone ?? ''}
        vehicles={vehicles}
        onClose={() => setPickingVehicle(false)}
        onPicked={(v) => {
          setPickingVehicle(false);
          setPlanFor(v);
        }}
      />
      {planFor ? (
        <SellPlanSheet
          visible
          vehicleTypeId={planFor.vehicleTypeId}
          vehicleName={planFor.vehicleName}
          customer={{ phone: data.customer.phone ?? '', name: data.customer.name?.trim() || 'Customer' }}
          registrationNumber={planFor.registrationNumber}
          ownership={planFor.ownership}
          make={planFor.make}
          model={planFor.model}
          onClose={() => setPlanFor(null)}
          onSold={() => void load()}
          formatMoney={formatRupees}
        />
      ) : null}
    </ScreenContainer>
  );
}

/** WhatsApp's mark in one colour, to sit with the other icons. */
function WhatsAppGlyph({ size, color }: { size?: number; color?: string }) {
  return <IconWhatsApp size={size} color={color} variant="mono" />;
}

const STATUS_COLOR: Record<JobStatus, string> = {
  waiting: colors.slateDeep,
  washing: TILE,
  ready: colors.amberDeep,
  paid: colors.tealDeep,
  void: colors.danger,
};

const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.xl },
  centerFill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.lg,
  },
  pressed: { opacity: 0.6 },

  hero: { paddingTop: 12, paddingHorizontal: spacing.md + 4, paddingBottom: 54, gap: 14 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: {
    width: 62,
    height: 62,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  avatarText: { fontSize: 23, fontWeight: '800', color: TILE },
  whoCopy: { flex: 1, gap: 2 },
  name: { fontSize: 25, lineHeight: 31, fontWeight: '800', letterSpacing: -0.5, color: colors.white },
  phone: { ...typography.body, fontSize: 15, color: SOFT },
  known: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  since: { ...typography.body, fontSize: 14, color: SOFT },

  cards: { gap: 12, marginTop: 4 },
  block: { gap: 10, marginTop: 8 },
  dueDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.amber },
  due: { fontSize: 15, fontWeight: '700' },
  actionError: {
    ...typography.caption,
    fontSize: 13,
    color: colors.danger,
    textAlign: 'center',
    marginHorizontal: spacing.md,
  },

  row: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 12 },
  copy: { flex: 1, gap: 1 },
  vehicle: { flex: 1, minWidth: 0, gap: 5 },
  art: { width: 74, height: 50, borderRadius: 15 },
  washBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 19,
    backgroundColor: colors.white, borderWidth: 1, borderColor: '#D3DBF5',
  },
  washText: { ...typography.label, fontSize: 14.5, fontWeight: '700', letterSpacing: 0, color: colors.indigo },

  none: { ...typography.body, fontSize: 14.5, color: colors.slateDeep, paddingVertical: 12 },
  date: {
    width: 48,
    height: 50,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.indigoPale,
  },
  day: { fontSize: 18, lineHeight: 22, fontWeight: '800', color: TILE },
  weekday: { fontSize: 11.5, lineHeight: 15, color: colors.slateDeep },
  quiet: { color: colors.slate },
  struck: { color: colors.slate, textDecorationLine: 'line-through' },
  discount: { ...typography.caption, fontSize: 12.5, letterSpacing: 0, color: colors.amberDeep },
  right: { alignItems: 'flex-end', gap: 2 },
  price: { ...typography.bodyStrong, fontSize: 16, fontWeight: '800', color: colors.ink },
  status: { ...typography.label, fontSize: 13, letterSpacing: 0, fontWeight: '700' },
  more: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 46,
    marginHorizontal: spacing.md,
    borderRadius: 16,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  moreText: { ...typography.label, fontSize: 14.5, letterSpacing: 0, fontWeight: '700', color: TILE },
  chevronUp: { transform: [{ rotate: '180deg' }] },
});
