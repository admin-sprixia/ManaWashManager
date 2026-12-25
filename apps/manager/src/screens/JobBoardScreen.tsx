import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { branchPausedMessage } from '@mana/domain';
import {
  Notice,
  ScreenContainer,
  showToast,
  IconCalendar,
  IconChart,
  IconChevronRight,
  colors,
  spacing,
  typography,
} from '@mana/ui';
import { SyncBanner } from '../components/SyncBanner';
import { PaymentSheet } from '../components/PaymentSheet';
import { PeoplePickerSheet } from '../components/PeoplePickerSheet';
import { ShopSwitcherSheet } from '../components/ShopSwitcherSheet';
import { useCardOffers } from '../components/cards/cardApi';
import { BoardCompactBar, BoardHero, BoardStatusStrip } from '../components/board/BoardHeader';
import { BoardActions } from '../components/board/BoardActions';
import { BoardEmpty } from '../components/board/BoardEmpty';
import { LaneTabs } from '../components/board/LaneTabs';
import { LANE_META, inLane, useBoardLanes, visibleLanes, type Lane } from '../components/board/lanes';
import { LANE_EMPTY, LANE_FAB, jobStats, laneBadges, laneHero, sectionDefs } from '../components/board/laneView';
import { useCommunityToday } from '../components/board/useCommunityToday';
import { JobRow } from '../components/board/JobRow';
import { warmNewWash } from './NewWashScreen';
import { BoardSectionHeader } from '../components/board/BoardSectionHeader';
import { CommunitiesPanel, type CommunitiesPanelHandle } from './places/CommunitiesPanel';
import { useAuth } from '../api/auth';
import { useBoardJobs } from '../offline/useBoardJobs';
import { useReminderCount } from '../offline/useReminderCount';
import { useInboxCount } from '../offline/useInboxCount';
import { useJobActions } from '../offline/useJobActions';
import { useShop } from '../offline/ShopProvider';
import type { BoardJob } from '../offline/types';
import { useAfterPhotoGate } from '../components/useAfterPhotoGate';
import { useMinute } from '../utils/useMinute';
import { activityAt, customerLine, firstName, isToday, NEXT_STATUS, plateLine, plateOf } from '../utils/jobs';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { MAX_WASHERS_PER_JOB } from '@mana/domain';

type JobBoardScreenProps = NativeStackScreenProps<RootStackParamList, 'JobBoard'>;

interface JobSection {
  key: string;
  title: string;
  data: BoardJob[];
}

/** Height of the pinned compact bar below the status bar. */
const COMPACT_BAR_HEIGHT = 58;

/** A way on from today: the owner's reports and past days. */
function BoardLink({ label, Icon, onPress }: { label: string; Icon: typeof IconChart; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.link, pressed && styles.linkPressed]} accessibilityRole="button">
      <Icon size={18} color={colors.indigoBright} />
      <Text style={styles.linkText} numberOfLines={1}>
        {label}
      </Text>
      <IconChevronRight size={15} color={colors.slate} />
    </Pressable>
  );
}

export function JobBoardScreen({ navigation }: JobBoardScreenProps) {
  const { user, isOwner } = useAuth();
  const now = useMinute();
  // New Wash is opened all day: have its saved catalog in memory before the first tap.
  const boardShopId = user?.shopId;
  useEffect(() => {
    if (boardShopId) void warmNewWash(boardShopId);
  }, [boardShopId]);
  const insets = useSafeAreaInsets();
  const { jobs, loading, error, refresh } = useBoardJobs();
  const actions = useJobActions();
  const requireAfterPhoto = useAfterPhotoGate();
  const reminderCount = useReminderCount();
  // The WhatsApp inbox is for owners and managers.
  const canInbox = user?.role === 'owner' || user?.role === 'manager';
  const inboxCount = useInboxCount(canInbox);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [payJob, setPayJob] = useState<BoardJob | null>(null);
  const [washerJob, setWasherJob] = useState<BoardJob | null>(null);
  const {
    unseenErrors,
    lowStock,
    myShops,
    info: shopInfo,
    stock,
  } = useShop();
  // Sell products straight from the board, once the shop has any for sale.
  const hasProducts = stock.some((s) => s.forSale);
  // Scan a membership card, once the shop sells them.
  const hasCards = useCardOffers().length > 0;
  const moreAlerts = [
    isOwner && unseenErrors > 0 ? 'new errors to review' : null,
    lowStock > 0 ? 'stock running low' : null,
  ].filter((a): a is string => a != null);
  const moreAlert = moreAlerts.length > 0 ? moreAlerts.join(', ') : undefined;
  const [shopsOpen, setShopsOpen] = useState(false);
  const shopSwitch =
    isOwner && myShops.length > 1 && shopInfo
      ? { name: shopInfo.name, onPress: () => setShopsOpen(true) }
      : undefined;
  const [heroHeight, setHeroHeight] = useState(0);
  const [compact, setCompact] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  // One tab per way this branch washes: the hub, community wash days, and customers' homes.
  const laneState = useBoardLanes();
  const communities = useCommunityToday();
  const panel = useRef<CommunitiesPanelHandle>(null);
  const lanes = useMemo(
    () => visibleLanes(laneState.available, jobs, communities.places.length > 0 || communities.review > 0),
    [laneState.available, jobs, communities.places.length, communities.review],
  );
  const lane: Lane = laneState.saved && lanes.includes(laneState.saved) ? laneState.saved : lanes[0]!;
  const multi = lanes.length > 1;
  const laneJobs = useMemo(() => (multi ? jobs.filter((j) => inLane(j, lane)) : jobs), [jobs, lane, multi]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([refresh(), communities.refresh(), lane === 'community' ? panel.current?.refresh() : undefined]);
    setRefreshing(false);
  };

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = e.nativeEvent.contentOffset.y;
      setScrolled(y > 16);
      const threshold = heroHeight - (insets.top + COMPACT_BAR_HEIGHT);
      const nextCompact = heroHeight > 0 && y > threshold;
      setCompact((prev) => (prev === nextCompact ? prev : nextCompact));
    },
    [heroHeight, insets.top],
  );

  const onAction = useCallback(
    async (job: BoardJob) => {
      if (job.status === 'ready') {
        setPayJob(job);
        return;
      }
      if (job.status === 'waiting') {
        setWasherJob(job);
        return;
      }
      const next = NEXT_STATUS[job.status];
      if (!next || busyId) return;
      if (next === 'ready' && !(await requireAfterPhoto(job.id, job.afterPhotos ?? 0))) return;
      setBusyId(job.id);
      const message = await actions.advance(job.id, next);
      setBusyId(null);
      if (message) showToast(message, 'error');
      else if (next === 'ready') showToast(job.customer.phone ? 'Ready. The customer gets a WhatsApp to come pick it up.' : 'Ready. No mobile number, so tell the customer.');
    },
    [actions, busyId, requireAfterPhoto],
  );

  // One handler for every row, so a row only redraws when its own wash changes.
  const onRowAction = useCallback((job: BoardJob) => void onAction(job), [onAction]);
  const onOpen = useCallback(
    (job: BoardJob) => navigation.navigate('JobDetail', { jobId: job.id }),
    [navigation],
  );

  const stats = useMemo(() => jobStats(laneJobs), [laneJobs]);
  const hero = laneHero({ lane, multi, isOwner, stats, community: communities });
  const badges = useMemo(() => laneBadges(jobs, communities, isOwner), [jobs, communities, isOwner]);
  const meta = LANE_META[lane];
  const palette = multi ? meta.palette : undefined;

  const sections = useMemo<JobSection[]>(() => {
    if (lane === 'community') return [];
    return sectionDefs(lane)
      .map((def) => ({
        key: def.key,
        title: def.title,
        data: laneJobs
          .filter((j) => def.statuses.includes(j.status) && (!def.todayOnly || isToday(activityAt(j))))
          .sort((a, b) => def.statuses.indexOf(a.status) - def.statuses.indexOf(b.status)),
      }))
      .filter((s) => s.data.length > 0);
  }, [lane, laneJobs]);

  const goReports = useCallback(() => navigation.navigate('Reports'), [navigation]);
  const goPastDays = useCallback(() => navigation.navigate('DayWashes'), [navigation]);
  const goMore = useCallback(() => navigation.navigate('More'), [navigation]);
  const goProducts = useCallback(() => navigation.navigate('Products'), [navigation]);
  const goCards = useCallback(() => navigation.navigate('MemberCards', { scan: true }), [navigation]);
  const goReminders = useCallback(() => navigation.navigate('Reminders'), [navigation]);
  const goInbox = useCallback(() => navigation.navigate('Inbox'), [navigation]);
  const paused = shopInfo?.status === 'paused';
  const onFab = useCallback(() => {
    if (lane === 'community') return navigation.navigate('CommunitySetup');
    if (paused) return showToast('Mana Wash HQ has paused this branch — no new washes for now.', 'error');
    navigation.navigate('NewWash', { mode: lane });
  }, [lane, navigation, paused]);
  const name = firstName(user?.name);
  const empty = lane === 'community' ? null : LANE_EMPTY[lane];

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <View style={styles.root}>
        <SectionList
          sections={sections}
          keyExtractor={(job) => job.id}
          stickySectionHeadersEnabled={false}
          onScroll={onScroll}
          scrollEventThrottle={16}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void onRefresh()}
              tintColor={colors.water}
              colors={[colors.water]}
              progressViewOffset={insets.top}
            />
          }
          contentContainerStyle={styles.list}
          style={styles.listFlex}
          ListHeaderComponent={
            <>
              <BoardHero
                shopSwitch={shopSwitch}
                shopName={shopInfo?.name}
                name={name}
                staff={!isOwner}
                focus={hero.focus}
                onFocus={isOwner && lane !== 'community' ? goReports : undefined}
                figures={hero.figures}
                tagline={hero.tagline}
                taglineWarn={hero.taglineWarn}
                laneKey={lane}
                palette={palette}
                tabs={multi ? <LaneTabs lanes={lanes} value={lane} onChange={laneState.choose} badges={badges} /> : undefined}
                onMore={goMore}
                onReminders={goReminders}
                reminderCount={reminderCount}
                onInbox={canInbox ? goInbox : undefined}
                inboxCount={inboxCount}
                moreAlert={moreAlert}
                onLayout={(e) => setHeroHeight(e.nativeEvent.layout.height)}
              />
              <View style={styles.bannerWrap}>
                {paused ? (
                  <View style={styles.pausedWrap}>
                    <Notice tone="warning" title="Branch paused">
                      {branchPausedMessage(shopInfo?.statusReason ?? null)}
                    </Notice>
                  </View>
                ) : null}
                <SyncBanner onReview={goMore} />
                {isOwner && lane !== 'community' ? (
                  <View style={styles.links}>
                    <BoardLink label="Reports" Icon={IconChart} onPress={goReports} />
                    <BoardLink label="Earlier days" Icon={IconCalendar} onPress={goPastDays} />
                  </View>
                ) : null}
              </View>
              {lane === 'community' ? <CommunitiesPanel ref={panel} /> : null}
            </>
          }
          renderSectionHeader={({ section }) => <BoardSectionHeader title={section.title} count={section.data.length} />}
          renderItem={({ item }) => (
            <JobRow
              job={item}
              busy={busyId === item.id}
              onOpen={onOpen}
              onAction={onRowAction}
              viewerRole={user?.role ?? 'staff'}
              now={now}
            />
          )}
          ListEmptyComponent={
            !empty ? null : loading ? (
              <View style={styles.empty}>
                <ActivityIndicator color={meta.accent} />
              </View>
            ) : (
              <BoardEmpty title={error ? 'Couldn’t load jobs' : empty.title} body={error ?? empty.body}>
                {error ? (
                  <Pressable onPress={() => void refresh()} style={styles.retryBtn}>
                    <Text style={styles.retryBtnText}>Retry</Text>
                  </Pressable>
                ) : null}
              </BoardEmpty>
            )
          }
        />

        <BoardStatusStrip visible={scrolled} palette={palette} />
        <BoardCompactBar
          visible={compact}
          title={hero.compactTitle}
          summary={hero.compactSummary}
          palette={palette}
          onMore={goMore}
          onReminders={goReminders}
          reminderCount={reminderCount}
          onInbox={canInbox ? goInbox : undefined}
          inboxCount={inboxCount}
          moreAlert={moreAlert}
        />

        <BoardActions
          label={LANE_FAB[lane]}
          onPress={onFab}
          tint={multi ? meta.fabTint : undefined}
          onCard={hasCards && lane === 'hub' ? goCards : undefined}
          onSell={hasProducts && lane === 'hub' ? goProducts : undefined}
        />
      </View>

      <PaymentSheet
        visible={payJob != null}
        amount={payJob?.total ?? 0}
        plate={payJob ? plateOf(payJob) : null}
        who={payJob ? customerLine(payJob) : ''}
        onClose={() => setPayJob(null)}
        onConfirm={async (choice) => {
          if (!payJob) return null;
          const message = await actions.pay(payJob.id, choice);
          if (!message) setPayJob(null);
          return message;
        }}
      />

      <PeoplePickerSheet
        visible={washerJob != null}
        title="Who’s washing it?"
        subtitle={
          washerJob ? `${plateLine(washerJob)} · ${customerLine(washerJob)}` : ''
        }
        confirmLabel="Start wash"
        max={MAX_WASHERS_PER_JOB}
        onClose={() => setWasherJob(null)}
        onSkip={async () => {
          if (!washerJob) return null;
          const message = await actions.advance(washerJob.id, 'washing');
          if (!message) setWasherJob(null);
          return message;
        }}
        onConfirm={async (washers) => {
          if (!washerJob) return null;
          const message = await actions.advance(washerJob.id, 'washing', washers);
          if (!message) setWasherJob(null);
          return message;
        }}
      />

      <ShopSwitcherSheet visible={shopsOpen} onClose={() => setShopsOpen(false)} />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  listFlex: { flex: 1 },
  list: { paddingBottom: spacing.lg, flexGrow: 1 },
  bannerWrap: { paddingTop: 2 },
  links: { flexDirection: 'row', gap: 10, paddingHorizontal: spacing.md, paddingTop: 4 },
  link: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    height: 50,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  linkPressed: { backgroundColor: colors.indigoPale },
  linkText: { ...typography.bodyStrong, flex: 1, fontSize: 15, color: colors.ink },
  pausedWrap: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  empty: { alignItems: 'center', marginTop: spacing.xxl, paddingHorizontal: spacing.lg },
  retryBtn: {
    marginTop: spacing.md,
    backgroundColor: colors.water,
    borderRadius: 13,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  retryBtnText: { ...typography.label, color: colors.white },
});
