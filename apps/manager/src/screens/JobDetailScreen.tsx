import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  LayoutAnimation,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  unstable_batchedUpdates,
} from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  canChangeServices,
  canCorrectPayment,
  canSeeWashAmount,
  paymentLabel,
  paymentSplit,
  PAYMENT_FIX_MINUTES,
  canVoidJob,
  jobCommission,
  MAX_OFFLINE_BACKDATE_MS,
  MAX_SELLERS_PER_JOB,
  MAX_WASHERS_PER_JOB,
  PAYMENT_METHOD_LABEL,
  type JobEventAction,
  type JobStatus,
  type PaymentMethod,
} from '@mana/domain';
import {
  ScreenContainer,
  Avatar,
  Button,
  showToast,
  IconBan,
  IconCheck,
  IconChevronDown,
  vehicleSizeKey,
  IconChevronRight,
  IconEdit,
  IconPhone,
  IconReceipt,
  IconSync,
  IconWallet,
  IconWhatsApp,
  colors,
  formatPhone,
  spacing,
  typography,
} from '@mana/ui';
import { ActionRow, FactRow, JobCard, JobHero } from '../components/jobDetail/JobDetailParts';
import { WashSteps } from '../components/board/WashSteps';
import { PageHeader } from '../components/page/PageHeader';
import { TILE, look } from '../components/page/look';
import { Tile, TileCard } from '../components/TileCard';
import { cardCall, useCardOffers } from '../components/cards/cardApi';
import { SellPlanSheet } from '../components/newWash/SellPlanSheet';
import { PaymentSheet } from '../components/PaymentSheet';
import { ChangeServicesSheet } from '../components/jobDetail/ChangeServicesSheet';
import { ReasonSheet } from '../components/ReasonSheet';
import { PeoplePickerSheet } from '../components/PeoplePickerSheet';
import { JobPhotos, type JobPhoto } from '../components/JobPhotos';
import ReactNativeBlobUtil from 'react-native-blob-util';
import Share from 'react-native-share';
import { api, API_BASE_URL, apiErrorMessage } from '../api/client';
import { bytesToBase64 } from '../utils/shareReportPdf';
import { NetworkError } from '../api/network';
import { useAuth } from '../api/auth';
import { useSync } from '../offline/SyncProvider';
import { useJobActions } from '../offline/useJobActions';
import { applyOutbox, overlay } from '../offline/optimistic';
import { boardJob } from '../offline/useBoardJobs';
import { useOpened } from '../utils/useOpened';
import { CacheKeys, readCache } from '../offline/cache';
import type { BoardJob } from '../offline/types';
import { formatDateTime, formatRupees } from '../utils/format';
import { openWhatsApp } from '../utils/whatsapp';
import { giftLine } from '../utils/rewards';
import {
  actionLabel,
  customerLine,
  firstName,
  formatTime,
  isToday,
  isWalkIn,
  lastWashOf,
  paidByCard,
  NEXT_STATUS,
  REDO_REASONS,
  VOID_REASONS,
  plateLine,
  plateOf,
  vehicleSizeName,
} from '../utils/jobs';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { useAfterPhotoGate } from '../components/useAfterPhotoGate';
import { useMinute } from '../utils/useMinute';

type Props = NativeStackScreenProps<RootStackParamList, 'JobDetail'>;

interface JobEvent {
  id: string;
  action: JobEventAction;
  fromValue: string | null;
  toValue: string | null;
  reason: string | null;
  createdAt: string;
  user: { id: string; name: string };
}

type JobDetail = BoardJob & {
  voidReason?: string | null;
  voidedBy?: { id: string; name: string } | null;
  completedAt?: string | null;
  events?: JobEvent[];
  photos?: JobPhoto[];
};

const STEPS: { status: JobStatus; label: string }[] = [
  { status: 'waiting', label: 'Waiting' },
  { status: 'washing', label: 'Washing' },
  { status: 'ready', label: 'Ready' },
  { status: 'paid', label: 'Paid' },
];

function methodLabel(value: string | null): string {
  return value && value in PAYMENT_METHOD_LABEL
    ? PAYMENT_METHOD_LABEL[value as PaymentMethod]
    : (value ?? '—');
}

function describeEvent(e: JobEvent, showAmount: boolean): string {
  const who = firstName(e.user.name);
  switch (e.action) {
    case 'created':
      return `${who} started a new wash`;
    case 'status_changed':
      return e.toValue === 'washing' ? `${who} started washing` : `${who} marked it ready`;
    case 'paid':
      return `${who} collected payment · ${methodLabel(e.toValue)}`;
    case 'voided':
      return `${who} voided the wash`;
    case 'payment_method_changed':
      // Same method both sides: only the cash part or cash received changed (a split).
      return e.fromValue === e.toValue
        ? `${who} corrected the payment split`
        : `${who} changed payment ${methodLabel(e.fromValue)} → ${methodLabel(e.toValue)}`;
    case 'washers_changed':
      return e.toValue ? `${who} changed washers to ${e.toValue}` : `${who} cleared who washed it`;
    case 'sellers_changed':
      return `${who} changed who got the service to ${e.toValue ?? '—'}`;
    case 'services_changed': {
      const [fromNames, fromTotal] = (e.fromValue ?? '').split('|');
      const [toNames, toTotal] = (e.toValue ?? '').split('|');
      const amounts =
        showAmount && fromTotal && toTotal
          ? ` (${formatRupees(Number(fromTotal))} → ${formatRupees(Number(toTotal))})`
          : '';
      return `${who} changed services ${fromNames || '—'} → ${toNames || '—'}${amounts}`;
    }
    case 'card_used':
      return `${who} used the membership card for this wash`;
    case 'price_kept':
      return showAmount
        ? `Kept the price ${who} quoted offline: ${formatRupees(Number(e.toValue))} (today ${formatRupees(Number(e.fromValue))})`
        : `Kept the price ${who} quoted offline`;
  }
}

function eventDot(action: JobEventAction): string {
  if (action === 'voided') return colors.danger;
  return action === 'paid' ? colors.teal : TILE;
}

export function JobDetailScreen({ navigation, route }: Props) {
  const { jobId } = route.params;
  const insets = useSafeAreaInsets();
  const { user, isOwner } = useAuth();
  const { shopItems: items, landed, version, online } = useSync();
  const [selling, setSelling] = useState(false);
  const hasCards = useCardOffers().length > 0;
  const actions = useJobActions();
  const requireAfterPhoto = useAfterPhotoGate();
  const now = useMinute();

  const [serverJob, setServerJob] = useState<JobDetail | null>(null);
  /** When the shown download was asked for: anything sent after that is still laid on top. */
  const [fetchedFrom, setFetchedFrom] = useState(0);
  // The board's copy first: the page opens filled in, before the server answers.
  const [fallbackJob, setFallbackJob] = useState<BoardJob | null>(() => boardJob(jobId));
  const [loading, setLoading] = useState(true);
  /** False while the page slides in: the download and the photos wait for it. */
  const opened = useOpened(navigation);
  const [offline, setOffline] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<
    'pay' | 'void' | 'redo' | 'correct' | 'start' | 'washers' | 'sellers' | 'services' | null
  >(null);
  const [showEvents, setShowEvents] = useState(false);
  const [sharingBill, setSharingBill] = useState(false);

  // Each answer is applied in one go: the old architecture would redraw the page per update.
  const load = useCallback(async () => {
    const from = Date.now();
    try {
      const res = await api.jobs[':id'].$get({ param: { id: jobId } });
      if (res.status === 404) {
        unstable_batchedUpdates(() => {
          setNotFound(true);
          setLoading(false);
        });
        return;
      }
      if (!res.ok) throw new Error(await apiErrorMessage(res));
      const fresh = (await res.json()) as unknown as JobDetail;
      unstable_batchedUpdates(() => {
        setServerJob(fresh);
        setFetchedFrom(from);
        setNotFound(false);
        setOffline(false);
        setLoading(false);
      });
    } catch (e) {
      unstable_batchedUpdates(() => {
        if (e instanceof NetworkError) setOffline(true);
        setLoading(false);
      });
    }
  }, [jobId]);

  useEffect(() => {
    if (opened) void load();
  }, [opened, load, version]);

  // No signal, or a wash that only exists on this phone so far: the board's copy (in memory,
  // else the saved one).
  useEffect(() => {
    const onBoard = boardJob(jobId);
    if (onBoard) {
      setFallbackJob(onBoard);
      return;
    }
    void readCache<{ jobs: BoardJob[] }>(CacheKeys.jobsToday).then((cached) => {
      setFallbackJob(cached?.jobs.find((j) => j.id === jobId) ?? null);
    });
  }, [jobId, version]);

  const job = useMemo<JobDetail | null>(() => {
    const base: JobDetail | null = serverJob ?? fallbackJob;
    const merged = applyOutbox(base ? [base] : [], overlay(landed, items, fetchedFrom)).find((j) => j.id === jobId);
    if (!merged) return null;
    return { ...(base ?? {}), ...merged } as JobDetail;
  }, [serverJob, fallbackJob, landed, items, fetchedFrom, jobId]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  if (!job) {
    return (
      <ScreenContainer noPadding edges={['bottom']}>
        <PageHeader title="Wash" onBack={() => navigation.goBack()} foot />
        <View style={styles.centered}>
          {loading ? (
            <ActivityIndicator color={TILE} />
          ) : (
            <>
              <Text style={styles.emptyTitle}>{notFound ? 'Wash not found' : 'Can’t open this wash'}</Text>
              <Text style={styles.emptyBody}>
                {notFound
                  ? 'It may have been removed.'
                  : 'You’re offline, and this wash isn’t saved on this phone yet.'}
              </Text>
              <Button label="Try again" variant="secondary" onPress={() => void load()} />
            </>
          )}
        </View>
      </ScreenContainer>
    );
  }

  const role = user?.role ?? 'staff';
  /** A paid wash's amounts are the owner's after the 15-minute fix window (canSeeWashAmount). */
  const showAmount = canSeeWashAmount(job.status, role, job.completedAt, now);
  // "₹500 UPI + ₹299 cash · ₹1 kept": how a split bill (or a round-off) was paid, when amounts show.
  const split = paymentSplit(job);
  const splitNote =
    showAmount && job.status === 'paid'
      ? [
          job.paymentMethod !== 'cash' && split.cash > 0
            ? `${formatRupees(split.upi + split.other)} ${job.paymentMethod === 'upi' ? 'UPI' : 'other'} + ${formatRupees(split.cash)} cash`
            : null,
          split.extraCash > 0 ? `${formatRupees(split.extraCash)} kept, no change` : null,
        ]
          .filter(Boolean)
          .join(' · ') || null
      : null;
  const headline = plateLine(job);
  const next = NEXT_STATUS[job.status];
  const primaryLabel = actionLabel(job.status);
  const isVoid = job.status === 'void';
  const pendingOnPhone = job.syncState === 'pending' && !serverJob;
  const allowVoid = canVoidJob(job.status, role, job.completedAt, now);
  const allowCorrect = canCorrectPayment(job.status, role, job.completedAt, now) && !job.syncState;
  // The customer changed their mind: anyone before payment, the owner after (not a split bill,
  // a home wash or a free one; the server also refuses coupons, referrals and plans).
  const allowServiceChange =
    canChangeServices(job.status, role) &&
    !job.syncState &&
    online &&
    job.deliveryMode !== 'doorstep' &&
    !job.freeServiceIds?.length &&
    !(job.status === 'paid' && job.cashAmount != null) &&
    (job.vehicle as { vehicleTypeId?: string }).vehicleTypeId != null;
  const stepIndex = STEPS.findIndex((s) => s.status === job.status);
  const events = serverJob?.events ?? [];
  const washers = (job.washers ?? []).map((w) => w.user);
  const showWashers = job.status !== 'waiting' && !(isVoid && washers.length === 0);
  const allowWasherEdit = !isVoid && job.status !== 'waiting' && job.syncState !== 'failed';
  const sellers = (job.sellers ?? []).map((s) => s.user);
  const commission = jobCommission(
    job.jobServices.map((l) => ({ commissionAtTime: l.commissionAtTime ?? 0, quantity: l.quantity })),
  );
  // Anyone can fix who got the service until the job is paid; after that it moves earned money, so owner only.
  const allowSellerEdit =
    commission > 0 && !isVoid && (job.status !== 'paid' || isOwner) && job.syncState !== 'failed';
  // Staff only see photos for jobs still on the board (the API enforces the same).
  const onBoard =
    isToday(job.createdAt) || job.status === 'waiting' || job.status === 'washing' || job.status === 'ready';
  const canSeePhotos = isOwner || onBoard;
  const canAddPhotos =
    !isVoid && (isOwner || Date.now() - new Date(job.createdAt).getTime() < MAX_OFFLINE_BACKDATE_MS);

  const runPrimary = async () => {
    if (job.status === 'ready') {
      setSheet('pay');
      return;
    }
    if (job.status === 'waiting') {
      setSheet('start');
      return;
    }
    if (!next) return;
    if (next === 'ready') {
      const onServer = serverJob?.photos?.filter((p) => p.kind === 'after').length ?? job.afterPhotos ?? 0;
      if (!(await requireAfterPhoto(job.id, onServer))) return;
      if (serverJob) void load();
    }
    setBusy(true);
    const message = await actions.advance(job.id, next);
    setBusy(false);
    if (message) showToast(message, 'error');
    else if (next === 'ready') showToast(job.customer.phone ? 'Ready. The customer gets a WhatsApp to come pick it up.' : 'Ready. No mobile number, so tell the customer.');
  };

  const call = () => {
    if (job.customer.phone) void Linking.openURL(`tel:${job.customer.phone}`).catch(() => undefined);
  };

  /** The same PDF bill the customer gets on WhatsApp, to open, print or forward. */
  const shareBill = async () => {
    setSharingBill(true);
    try {
      const res = await api.jobs[':id'].bill.$get({ param: { id: job.id } });
      if (!res.ok) {
        showToast(await apiErrorMessage(res, 'Couldn’t make the bill.'), 'error');
        return;
      }
      const name =
        /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ??
        `Bill-${job.id.slice(-4)}.pdf`;
      const path = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/${name}`;
      await ReactNativeBlobUtil.fs.writeFile(
        path,
        bytesToBase64(new Uint8Array(await res.arrayBuffer())),
        'base64',
      );
      await Share.open({
        url: `file://${path}`,
        type: 'application/pdf',
        filename: name,
        title: 'Share bill',
        failOnCancel: false,
      });
    } catch {
      showToast('You’re offline. The bill needs a connection.', 'error');
    } finally {
      setSharingBill(false);
    }
  };
  const whatsapp = () => {
    if (job.customer.phone) void openWhatsApp(job.customer.phone, `Hi ${job.customer.name?.trim() ?? ''}, `);
  };

  const walkIn = isWalkIn(job.vehicle);
  const doorstep = job.deliveryMode === 'doorstep';
  const started = isToday(job.createdAt) ? formatTime(job.createdAt) : formatDateTime(job.createdAt);
  const amountNote = isVoid
    ? 'Not counted'
    : job.status === 'paid'
      ? [paymentLabel(job), job.completedAt ? formatTime(job.completedAt) : null].filter(Boolean).join(' · ')
      : job.status === 'ready'
        ? 'To collect now'
        : 'To collect when ready';
  const phone = job.customer.phone?.replace(/\D/g, '').slice(-10) ?? null;
  // A customer who asks for a plan while their car is here: sign them up; it starts next visit.
  const vehicleTypeId = (job.vehicle as { vehicleTypeId?: string }).vehicleTypeId ?? null;
  // A plan's messages go on WhatsApp, so selling one needs the customer's number.
  const canSellPlan =
    !isVoid &&
    !walkIn &&
    !doorstep &&
    online &&
    vehicleTypeId != null &&
    !job.syncState &&
    // The card's page asks for a missing number.
    (hasCards || phone != null) &&
    (!hasCards || job.vehicle.vehicleType.category === 'car');
  /** Its card has nothing left: fill the same card again while the customer is here. */
  const doneCard = !isVoid && online && !job.syncState ? lastWashOf(job) : null;
  const renewCard = async () => {
    const r = await cardCall<{ cardId: string }>(() => api['member-cards'].find.$get({ query: { ref: doneCard! } }), 'Couldn’t open the card.');
    if (r.ok) navigation.navigate('MemberCard', { cardId: r.body.cardId });
    else showToast(r.message, 'error');
  };
  const sellPlan = () => {
    if (!hasCards || !vehicleTypeId) return setSelling(true);
    navigation.navigate('MemberCards', {
      sellTo: {
        customerId: job.customer.id,
        phone: phone ?? '',
        name: job.customer.name?.trim() ?? '',
        cars: [
          {
            registrationNumber: job.vehicle.registrationNumber,
            vehicleTypeId,
            vehicleName: job.vehicle.vehicleType.name,
          },
        ],
      },
    });
  };

  return (
    <ScreenContainer noPadding edges={primaryLabel ? [] : ['bottom']}>
      <PageHeader title="Wash" onBack={() => navigation.goBack()} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={TILE}
            colors={[TILE]}
          />
        }
      >
        <JobHero
          size={vehicleSizeKey(job.vehicle.vehicleType)}
          title={vehicleSizeName(job.vehicle.vehicleType)}
          plate={walkIn ? null : job.vehicle.registrationNumber}
          note={[walkIn ? 'Walk-in' : null, doorstep ? 'Doorstep' : null, started].filter(Boolean).join('  ·  ')}
        >
          {isVoid ? null : <WashSteps step={stepIndex} night />}
        </JobHero>

        <View style={styles.cards}>
          {offline || pendingOnPhone ? (
            <View style={look.notice}>
              <IconSync size={18} color={colors.amberDeep} />
              <Text style={look.noticeText}>
                {pendingOnPhone ? 'Saved on this phone. Sends when there’s signal.' : 'Offline. Showing the last saved copy.'}
              </Text>
            </View>
          ) : null}

          {isVoid ? (
            <View style={styles.voidNote}>
              <Text style={styles.voidTitle}>Voided{job.voidedBy ? ` by ${job.voidedBy.name}` : ''}</Text>
              {job.voidReason ? <Text style={styles.voidReason}>{job.voidReason}</Text> : null}
            </View>
          ) : null}

          <View style={look.card}>
            <View style={styles.customer}>
              <Pressable
                onPress={job.customer.id ? () => navigation.navigate('CustomerProfile', { customerId: job.customer.id }) : undefined}
                disabled={!job.customer.id}
                style={({ pressed }) => [styles.person, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`${customerLine(job)}, open profile`}
              >
                <Avatar name={customerLine(job)} id={job.customer.id || job.customer.phone || job.id} size={48} />
                <View style={styles.flex}>
                  <Text style={styles.customerName} numberOfLines={1}>
                    {customerLine(job)}
                  </Text>
                  <Text style={look.rowMeta}>{phone ? formatPhone(phone) : 'No number'}</Text>
                </View>
              </Pressable>
              {phone ? (
                <>
                  <Pressable onPress={call} hitSlop={4} style={styles.contact} accessibilityRole="button" accessibilityLabel="Call customer">
                    <IconPhone size={21} color={TILE} />
                  </Pressable>
                  <Pressable
                    onPress={whatsapp}
                    hitSlop={4}
                    style={[styles.contact, styles.contactWa]}
                    accessibilityRole="button"
                    accessibilityLabel="WhatsApp customer"
                  >
                    <IconWhatsApp size={24} />
                  </Pressable>
                </>
              ) : null}
            </View>
          </View>

          <View style={look.card}>
            <View style={styles.services}>
              {job.jobServices.map((line, i) => {
                const free = line.serviceId != null && job.freeServiceIds?.includes(line.serviceId);
                return (
                  <View key={i} style={styles.line}>
                    <View style={styles.tick}>
                      <IconCheck size={13} color={TILE} />
                    </View>
                    <View style={styles.flex}>
                      <Text style={styles.lineName}>
                        {line.service.name}
                        {line.quantity > 1 ? ` × ${line.quantity}` : ''}
                      </Text>
                      {free ? <Text style={styles.lineFree}>Free · stamp card</Text> : null}
                    </View>
                    {showAmount ? <Text style={styles.lineAmount}>{formatRupees(line.priceAtTime * line.quantity)}</Text> : null}
                  </View>
                );
              })}
              {showAmount && job.discount > 0 ? (
                <View style={styles.line}>
                  <Text style={[styles.lineDiscount, styles.flex]}>{paidByCard(job) ? `${paidByCard(job)} paid` : `Discount${job.discountReason ? ` · ${job.discountReason}` : ''}`}</Text>
                  <Text style={styles.lineDiscount}>− {formatRupees(job.discount)}</Text>
                </View>
              ) : null}
            </View>
            {/* A tear line, as on a paper bill. */}
            <View style={styles.tear}>
              <View style={[styles.notch, styles.notchLeft]} />
              <View style={styles.dashes} />
              <View style={[styles.notch, styles.notchRight]} />
            </View>
            <View style={styles.totalRow}>
              <View style={styles.flex}>
                {showAmount ? (
                  <Text style={[styles.total, isVoid && styles.strike]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                    {formatRupees(job.total)}
                  </Text>
                ) : null}
                <Text style={styles.totalNote}>{showAmount ? amountNote : 'Only the owner sees paid amounts.'}</Text>
              </View>
              {job.status === 'paid' ? (
                <View style={styles.paid}>
                  <IconCheck size={15} color={colors.tealDeep} />
                  <Text style={styles.paidText}>Paid</Text>
                </View>
              ) : null}
            </View>
          </View>

          {allowServiceChange && !canSellPlan && !doneCard && !(job.status === 'paid' && !job.syncState) ? (
            <View style={look.card}>
              <Pressable
                onPress={() => setSheet('services')}
                style={({ pressed }) => [look.row, pressed && { opacity: 0.7 }]}
                accessibilityRole="button"
              >
                <View style={look.icon}>
                  <IconEdit size={19} color={colors.indigoTile} />
                </View>
                <Text style={[look.rowTitle, { flex: 1 }]}>Change services</Text>
                <IconChevronRight size={18} color={colors.indigoTile} />
              </Pressable>
            </View>
          ) : allowServiceChange || canSellPlan || doneCard || (job.status === 'paid' && !job.syncState) ? (
            <TileCard>
              {allowServiceChange ? <Tile Icon={IconEdit} label="Change services" onPress={() => setSheet('services')} /> : null}
              {job.status === 'paid' && !job.syncState ? (
                <Tile
                  Icon={IconReceipt}
                  label={sharingBill ? 'Preparing…' : 'Share bill'}
                  onPress={() => {
                    if (!sharingBill) void shareBill();
                  }}
                />
              ) : null}
              {doneCard ? <Tile Icon={IconSync} label="Renew card" onPress={() => void renewCard()} /> : canSellPlan ? <Tile Icon={IconWallet} label={hasCards ? 'Sell card' : 'Sell plan'} onPress={sellPlan} /> : null}
            </TileCard>
          ) : null}

          {opened && canSeePhotos && (canAddPhotos || (serverJob?.photos?.length ?? 0) > 0) ? (
            <JobCard title="Photos">
              <JobPhotos
                jobId={job.id}
                photos={serverJob?.photos ?? []}
                canAdd={canAddPhotos}
                canAddKind={(kind) => (kind === 'before' ? job.status === 'waiting' : job.status !== 'waiting')}
                closedNote={(kind) => (kind === 'before' ? 'No photo' : 'After the wash starts')}
                canDelete={isOwner}
                baseUrl={API_BASE_URL}
                onChanged={() => void load()}
              />
            </JobCard>
          ) : null}

          {showWashers || commission > 0 || job.status === 'paid' || job.createdBy || job.gifts?.length ? (
            <JobCard>
              {showWashers ? (
                <FactRow
                  first
                  label="Washed by"
                  value={washers.length > 0 ? washers.map((w) => w.name).join(', ') : 'Not recorded'}
                  onPress={allowWasherEdit ? () => setSheet('washers') : undefined}
                />
              ) : null}
              {commission > 0 ? (
                <FactRow
                  first={!showWashers}
                  label="Got the service"
                  value={sellers.length > 0 ? sellers.map((x) => x.name).join(', ') : 'Not recorded'}
                  note={[
                    showAmount
                      ? `${formatRupees(commission)} commission${sellers.length > 1 ? `, ${formatRupees(Math.floor(commission / sellers.length))} each` : ''}`
                      : 'commission',
                    isVoid ? 'not earned' : job.status === 'paid' ? null : 'earned once paid',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  onPress={allowSellerEdit ? () => setSheet('sellers') : undefined}
                />
              ) : null}
              {job.status === 'paid' ? (
                <FactRow
                  label="Payment"
                  value={paymentLabel(job)}
                  note={
                    [splitNote, job.paidBy ? `to ${job.paidBy.name}` : null].filter(Boolean).join(' · ') || undefined
                  }
                  onPress={allowCorrect ? () => setSheet('correct') : undefined}
                />
              ) : null}
              {(job.gifts ?? []).map((g) => (
                <FactRow
                  key={g.id}
                  label="Welcome gift"
                  value={giftLine(g)}
                  tone={g.status === 'owed' ? 'warn' : g.status === 'given' ? 'good' : 'default'}
                  note={g.status === 'given' ? 'Handed over' : g.status === 'owed' ? 'Owed · out of stock' : 'Taken back'}
                  onPress={g.status === 'owed' ? () => navigation.navigate('CustomerProfile', { customerId: job.customer.id }) : undefined}
                />
              ))}
              {job.createdBy ? (
                <FactRow
                  first={!showWashers && commission === 0 && job.status !== 'paid' && !job.gifts?.length}
                  label="Entered by"
                  value={job.createdBy.name}
                />
              ) : null}
            </JobCard>
          ) : null}

          {events.length > 0 ? (
            <JobCard>
              <Pressable
                onPress={() => {
                  LayoutAnimation.configureNext({ duration: 200, update: { type: LayoutAnimation.Types.easeInEaseOut } });
                  setShowEvents((v) => !v);
                }}
                style={({ pressed }) => [styles.historyHead, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityState={{ expanded: showEvents }}
              >
                <Text style={styles.historyTitle}>What happened</Text>
                <View style={showEvents ? styles.up : undefined}>
                  <IconChevronDown size={18} color={TILE} />
                </View>
              </Pressable>
              {showEvents ? (
                <View style={styles.timeline}>
                  {events.map((e, i) => (
                    <View key={e.id} style={styles.event}>
                      <View style={styles.rail}>
                        <View style={[styles.dot, { backgroundColor: eventDot(e.action) }]} />
                        {i < events.length - 1 ? <View style={styles.railLine} /> : null}
                      </View>
                      <View style={styles.eventBody}>
                        <Text style={styles.eventText}>{describeEvent(e, showAmount)}</Text>
                        {e.reason && e.action !== 'created' ? <Text style={styles.eventReason}>{e.reason}</Text> : null}
                      </View>
                      <Text style={styles.eventTime}>{isToday(e.createdAt) ? formatTime(e.createdAt) : formatDateTime(e.createdAt)}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </JobCard>
          ) : null}

          {allowVoid && !job.syncState ? (
            <JobCard>
              {doorstep ? null : (
                <ActionRow first Icon={IconEdit} label="Wrong details? Enter again" note="Wrong vehicle, customer or size" onPress={() => setSheet('redo')} />
              )}
              <ActionRow
                first={doorstep}
                Icon={IconBan}
                label="Void this wash"
                note={job.status === 'paid' ? 'Takes the money back out of the totals' : 'Removes it from the board'}
                danger
                onPress={() => setSheet('void')}
              />
            </JobCard>
          ) : job.status === 'paid' && !isOwner ? (
            <Text style={styles.ownerNote}>
              {role === 'manager'
                ? `Paid over ${PAYMENT_FIX_MINUTES} minutes ago. Only the owner can cancel it.`
                : 'Only the owner or manager can cancel a paid wash.'}
            </Text>
          ) : null}
        </View>
      </ScrollView>

      {primaryLabel ? (
        <View style={[look.footer, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
          <Button
            label={
              job.status === 'ready' ? (job.total > 0 ? `Collect ${formatRupees(job.total)}` : 'Give car') : primaryLabel
            }
            size="lg"
            loading={busy}
            onPress={() => void runPrimary()}
          />
        </View>
      ) : null}

      <PaymentSheet
        visible={sheet === 'pay'}
        amount={job.total}
        plate={plateOf(job)}
        who={customerLine(job)}
        onClose={() => setSheet(null)}
        onConfirm={async (choice) => {
          const message = await actions.pay(job.id, choice);
          if (!message) setSheet(null);
          return message;
        }}
      />

      <PaymentSheet
        visible={sheet === 'correct'}
        amount={job.total}
        plate={plateOf(job)}
        who={customerLine(job)}
        current={{
          method: job.paymentMethod ?? 'cash',
          cashAmount: job.cashAmount ?? null,
          cashReceived: job.cashReceived ?? null,
        }}
        onClose={() => setSheet(null)}
        onConfirm={async (choice, reason) => {
          try {
            const res = await api.jobs[':id']['payment-method'].$patch({
              param: { id: job.id },
              json: {
                paymentMethod: choice.method,
                cashAmount: choice.cashAmount ?? null,
                cashReceived: choice.cashReceived ?? null,
                reason: reason ?? '',
              },
            });
            if (!res.ok) return apiErrorMessage(res);
            setSheet(null);
            showToast('Payment method corrected');
            await load();
            return null;
          } catch (e) {
            return e instanceof NetworkError
              ? 'Corrections need a connection. Try again when online.'
              : 'Couldn’t save.';
          }
        }}
      />

      {allowServiceChange ? (
        <ChangeServicesSheet
          visible={sheet === 'services'}
          jobId={job.id}
          vehicleTypeId={(job.vehicle as { vehicleTypeId?: string }).vehicleTypeId ?? ''}
          category={job.vehicle.vehicleType.category === 'bike' ? 'bike' : 'car'}
          lines={job.jobServices}
          discount={job.discount}
          discountReason={job.discountReason ?? null}
          onClose={() => setSheet(null)}
          onSaved={() => {
            showToast('Services changed. The bill is updated.');
            void load();
          }}
        />
      ) : null}

      <ReasonSheet
        visible={sheet === 'redo'}
        title="Cancel and enter again?"
        subtitle={`${headline} · ${formatRupees(job.total)}${
          job.status === 'paid' ? ' · already paid: mark the new wash paid the same way' : ''
        }`}
        confirmLabel="Cancel & enter again"
        quickReasons={REDO_REASONS}
        onClose={() => setSheet(null)}
        onConfirm={async (reason) => {
          const message = await actions.voidJob(job.id, `Entered again: ${reason}`);
          if (message) return message;
          setSheet(null);
          showToast('Cancelled. Fix the details and start the wash again.');
          const services = job.jobServices.map((l) => l.serviceId).filter((id): id is string => !!id);
          navigation.replace(
            'NewWash',
            walkIn ? { services } : { registration: job.vehicle.registrationNumber, services },
          );
          return null;
        }}
      />

      <ReasonSheet
        visible={sheet === 'void'}
        title="Void this wash?"
        subtitle={`${headline} · ${formatRupees(job.total)}${job.status === 'paid' ? ' · already paid' : ''}`}
        confirmLabel="Void wash"
        quickReasons={VOID_REASONS}
        onClose={() => setSheet(null)}
        onConfirm={async (reason) => {
          const message = await actions.voidJob(job.id, reason);
          if (!message) {
            setSheet(null);
            showToast('Wash voided');
          }
          return message;
        }}
      />

      <PeoplePickerSheet
        visible={sheet === 'sellers'}
        title="Who got this service?"
        subtitle={`${formatRupees(commission)} commission · split equally if more than one`}
        confirmLabel="Save"
        max={MAX_SELLERS_PER_JOB}
        initial={sellers}
        sharedHint={(count) => `${formatRupees(Math.floor(commission / count))} each — shared equally.`}
        onClose={() => setSheet(null)}
        onConfirm={async (picked) => {
          const message = await actions.setSellers(job.id, picked);
          if (!message) {
            showToast('Saved');
            setSheet(null);
          }
          return message;
        }}
      />

      <PeoplePickerSheet
        visible={sheet === 'start' || sheet === 'washers'}
        title={sheet === 'start' ? 'Who’s washing it?' : 'Who washed it?'}
        subtitle={`${headline} · ${customerLine(job)}`}
        confirmLabel={sheet === 'start' ? 'Start wash' : 'Save washers'}
        max={MAX_WASHERS_PER_JOB}
        initial={sheet === 'washers' ? washers : undefined}
        onClose={() => setSheet(null)}
        skipLabel={sheet === 'start' ? 'Skip' : 'Clear'}
        onSkip={
          sheet === 'start' || washers.length > 0
            ? async () => {
                const message =
                  sheet === 'start'
                    ? await actions.advance(job.id, 'washing')
                    : await actions.setWashers(job.id, []);
                if (!message) setSheet(null);
                return message;
              }
            : undefined
        }
        onConfirm={async (picked) => {
          const message =
            sheet === 'start'
              ? await actions.advance(job.id, 'washing', picked)
              : await actions.setWashers(job.id, picked);
          if (!message) {
            if (sheet === 'washers') showToast('Washers updated');
            setSheet(null);
          }
          return message;
        }}
      />

      {canSellPlan && vehicleTypeId ? (
        <SellPlanSheet
          visible={selling}
          vehicleTypeId={vehicleTypeId}
          vehicleName={job.vehicle.vehicleType.name}
          customer={{ phone: phone ?? '', name: job.customer.name?.trim() || 'Customer' }}
          registrationNumber={job.vehicle.registrationNumber}
          onClose={() => setSelling(false)}
          onSold={() => void load()}
          formatMoney={formatRupees}
          startsNextVisit
        />
      ) : null}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { paddingBottom: spacing.xl },
  cards: { gap: 12, marginTop: 4 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.lg },
  emptyTitle: { ...typography.heading, color: colors.ink },
  emptyBody: { ...typography.body, color: colors.slateDeep, textAlign: 'center', marginBottom: spacing.sm },
  pressed: { opacity: 0.6 },

  voidNote: {
    marginHorizontal: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    borderRadius: 22,
    backgroundColor: colors.dangerPale,
    gap: 2,
  },
  voidTitle: { ...typography.bodyStrong, color: colors.danger, fontSize: 15.5, fontWeight: '700' },
  voidReason: { ...typography.body, color: colors.ink, fontSize: 14.5 },
  strike: { textDecorationLine: 'line-through', color: colors.slate },

  customer: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  person: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 13 },
  customerName: { ...typography.heading, color: colors.ink, fontSize: 18 },
  contact: {
    width: 50,
    height: 50,
    borderRadius: 17,
    backgroundColor: colors.indigoPale,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactWa: { backgroundColor: '#E8F8EE' },

  services: { paddingHorizontal: spacing.md, paddingTop: 16, paddingBottom: 6, gap: 14 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tick: { width: 26, height: 26, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.indigoPale },
  lineName: { ...typography.bodyStrong, color: colors.ink, fontSize: 16, fontWeight: '700' },
  lineFree: { ...typography.caption, color: colors.amberDeep, fontSize: 13, fontWeight: '700', letterSpacing: 0, marginTop: 2 },
  lineAmount: { ...typography.bodyStrong, color: colors.ink, fontSize: 16 },
  lineDiscount: { ...typography.bodyStrong, color: colors.tealDeep, fontSize: 15 },
  tear: { height: 24, justifyContent: 'center' },
  dashes: { marginHorizontal: 20, height: 0, borderWidth: 0.75, borderStyle: 'dashed', borderColor: '#C6CEEC' },
  notch: { position: 'absolute', width: 20, height: 20, borderRadius: 10, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  notchLeft: { left: -11 },
  notchRight: { right: -11 },
  totalRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: spacing.md, paddingBottom: 16 },
  total: { fontSize: 34, lineHeight: 41, fontWeight: '800', letterSpacing: -0.9, color: colors.ink },
  totalNote: { ...typography.body, color: colors.slateDeep, fontSize: 14.5 },
  paid: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 13,
    borderRadius: 12,
    backgroundColor: colors.tealPale,
  },
  paidText: { ...typography.label, fontSize: 15, letterSpacing: 0, fontWeight: '800', color: colors.tealDeep },

  historyHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
  historyTitle: { ...typography.heading, fontSize: 16.5, letterSpacing: -0.2, color: colors.ink },
  up: { transform: [{ rotate: '180deg' }] },
  timeline: { paddingTop: 6 },
  event: { flexDirection: 'row', gap: 12 },
  rail: { alignItems: 'center', width: 10 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
  railLine: { flex: 1, width: 1.5, backgroundColor: colors.border, marginVertical: 3 },
  eventBody: { flex: 1, paddingBottom: 14 },
  eventText: { ...typography.body, color: colors.ink, fontSize: 14.5 },
  eventReason: {
    ...typography.caption,
    color: colors.slateDeep,
    fontSize: 13,
    letterSpacing: 0,
    marginTop: 2,
  },
  eventTime: {
    ...typography.caption,
    color: colors.slateDeep,
    fontSize: 12.5,
    letterSpacing: 0,
    marginTop: 2,
  },
  ownerNote: {
    ...typography.caption,
    color: colors.slateDeep,
    fontSize: 13,
    textAlign: 'center',
    letterSpacing: 0,
    marginHorizontal: spacing.lg,
  },
});
