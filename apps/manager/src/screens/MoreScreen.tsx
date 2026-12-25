import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ScreenContainer,
  showAlert,
  IconAlert,
  IconCheck,
  IconChevronLeft,
  IconCloudOff,
  IconEdit,
  IconSync,
  colors,
  spacing,
  typography,
  IconBox,
  IconBug,
  IconCalendarCheck,
  IconCar,
  IconCarSide,
  IconChart,
  IconDrawer,
  IconDropletOutline,
  IconGift,
  IconMapPin,
  IconPerson,
  IconReceipt,
  IconRupee,
  IconStar,
  IconStore,
  IconTag,
  IconUsers,
  IconWallet,
} from '@mana/ui';
import { NightArt } from '../components/art/NightArt';
import { BoardStatusStrip } from '../components/board/BoardHeader';
import { SectionTitle } from '../components/ScreenChrome';
import { Tile, TileCard } from '../components/TileCard';
import { EditProfileSheet } from '../components/EditProfileSheet';
import { ShopSwitcherSheet } from '../components/ShopSwitcherSheet';
import { EarningsCard } from '../components/EarningsCard';
import { HqToolsGroup } from '../components/HqToolsGroup';
import { AccountGroup } from '../components/AccountGroup';
import { USER_ROLE_LABEL } from '@mana/domain';
import { api } from '../api/client';
import { useAuth } from '../api/auth';
import { useSync } from '../offline/SyncProvider';
import { CacheKeys, readCache, writeCache } from '../offline/cache';
import { useShop } from '../offline/ShopProvider';
import { describeOp } from '../offline/types';
import { APP_VERSION } from '../config/app';
import { formatDateTime } from '../utils/format';
import type { RootStackParamList } from '../navigation/RootNavigator';

/** Quiet text on the night sky. */
const SOFT = '#B4C2FF';

type Props = NativeStackScreenProps<RootStackParamList, 'More'>;

function timeAgo(ts: number | null): string {
  if (!ts) return 'Not yet this session';
  const mins = Math.round((Date.now() - ts) / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  return `${Math.round(mins / 60)} h ago`;
}

export function MoreScreen({ navigation }: Props) {
  const { user, isOwner, isManager, canManageTeam } = useAuth();
  const {
    online,
    syncing,
    lastSyncedAt,
    myItems,
    items,
    shopItems,
    pendingCount,
    failedCount,
    syncNow,
    retry,
    discard,
  } = useSync();
  const insets = useSafeAreaInsets();
  /** Scrolled off the top, so the clock needs its own dark strip. */
  const [scrolled, setScrolled] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [branchesOpen, setBranchesOpen] = useState(false);
  const { unseenErrors, info: shop, stock, lowStock, myShops, rewards } = useShop();
  const giftsOwed = rewards?.giftsOwed ?? 0;
  const productCount = stock.filter((s) => s.forSale).length;
  const productsLow = stock.filter((s) => s.forSale && s.level !== 'ok').length;
  const [businessAdmin, setBusinessAdmin] = useState(false);
  // Whether this person is Mana Wash HQ. The last answer is kept on the phone, so being offline
  // (or one failed request) doesn't hide the HQ section; a fresh answer replaces it.
  const userId = user?.id;
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void readCache<{ userId: string; admin: boolean }>(CacheKeys.hq).then((last) => {
        if (alive && last && last.userId === userId) setBusinessAdmin(last.admin);
      });
      api.services.network
        .$get()
        .then((res) => (res.ok ? res.json() : null))
        .then((network) => {
          if (!alive || !network || !userId) return;
          setBusinessAdmin(network.isBusinessAdmin);
          void writeCache(CacheKeys.hq, { userId, admin: network.isBusinessAdmin });
        })
        .catch(() => undefined);
      return () => {
        alive = false;
      };
    }, [userId]),
  );
  if (!user) return null;

  const failed = myItems.filter((i) => i.state === 'failed');
  // A person on two branches has an account at each: their own changes from the other branch wait
  // for that branch, not for "a teammate".
  const notMine = items.filter((i) => i.userId !== user.id);
  const mineElsewhere = notMine.filter((i) => i.userName === user.name).length;
  const othersWaiting = notMine.length - mineElsewhere;
  // Teammates' changes made at this branch, which only they can send (under their own sign-in).
  const teammates = shopItems.filter((i) => i.userId !== user.id && i.userName !== user.name);
  const confirmDiscardTheirs = (id: string, who: string, label: string) => {
    showAlert(
      `Discard ${who}’s change?`,
      `“${label}” was saved by ${who} and never reached the server. Discard it only if ${who} won’t sign in on this phone again. It can’t be brought back.`,
      [
        { text: 'Keep', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => void discard(id) },
      ],
    );
  };

  const confirmDiscard = (id: string, label: string) => {
    showAlert(
      'Discard this change?',
      `“${label}” will be removed from this phone and never synced.`,
      [
        { text: 'Keep', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => void discard(id) },
      ],
    );
  };

  const sync = !online
    ? {
        Icon: IconCloudOff,
        color: '#FFD9A0',
        title: 'Offline',
        note: pendingCount > 0 ? `${pendingCount} waiting to send` : 'Changes save on this phone',
      }
    : failedCount > 0
      ? {
          Icon: IconAlert,
          color: '#FFB4B4',
          title: 'Needs a look',
          note: `${failedCount} couldn’t send`,
        }
      : pendingCount > 0
        ? { Icon: IconSync, color: SOFT, title: 'Sending', note: `${pendingCount} left` }
        : {
            Icon: IconCheck,
            color: '#8FF0C0',
            title: 'All saved',
            note: lastSyncedAt ? timeAgo(lastSyncedAt) : 'Nothing waiting',
          };
  // With the shop's setup for an owner, with the daily ones for everyone else.
  const menuTile = (
    <Tile
      Icon={IconDropletOutline}
      label="Menu"
      hint="Washes and prices by vehicle; share as PDF"
      onPress={() => navigation.navigate('Menu')}
    />
  );
  const sizeTile = (
    <Tile
      Icon={IconCarSide}
      label="Size guide"
      hint="Which size every car and bike is priced as"
      onPress={() => navigation.navigate('VehicleGuide')}
    />
  );
  const phone =
    user.phone.length === 10 ? `${user.phone.slice(0, 5)} ${user.phone.slice(5)}` : user.phone;

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={(e) => setScrolled(e.nativeEvent.contentOffset.y > 8)}
      >
        <View>
          <NightArt
            lotus={{ x: -78, foot: insets.top + 154, h: 132 }}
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
                More
              </Text>
            </View>

            <Pressable
              onPress={() => setProfileOpen(true)}
              style={({ pressed }) => [styles.me, pressed && styles.dim]}
              accessibilityRole="button"
              accessibilityLabel={`${user.name}, ${USER_ROLE_LABEL[user.role]}. Edit profile`}
            >
              <View>
                <View style={styles.photo}>
                  <Text style={styles.initial} maxFontSizeMultiplier={1}>
                    {user.name.trim().charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={styles.pencil}>
                  <IconEdit size={13} color="#3446B4" />
                </View>
              </View>
              <View style={styles.flex}>
                <Text
                  style={styles.name}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.7}
                >
                  {user.name}
                </Text>
                <Text style={styles.soft} numberOfLines={1}>
                  {[USER_ROLE_LABEL[user.role], shop ? `${shop.name} ${shop.code}` : null]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                <Text style={styles.soft}>+91 {phone}</Text>
              </View>
            </Pressable>

            <View style={styles.sync}>
              <sync.Icon size={20} color={sync.color} />
              <View style={styles.flex}>
                <Text style={styles.syncTitle}>{sync.title}</Text>
                <Text style={styles.syncNote}>{sync.note}</Text>
              </View>
              {syncing ? (
                <ActivityIndicator color={colors.white} style={styles.syncBusy} />
              ) : (
                <Pressable
                  onPress={() => void syncNow()}
                  hitSlop={8}
                  style={({ pressed }) => [styles.syncBtn, pressed && styles.squareOn]}
                  accessibilityRole="button"
                >
                  <Text style={styles.syncBtnText}>Sync now</Text>
                </Pressable>
              )}
            </View>
          </View>
        </View>

        {failed.length > 0 ? (
          <View style={styles.card}>
            {failed.map((item) => (
              <View key={item.id} style={styles.failedRow}>
                <View style={styles.failedCopy}>
                  <Text style={styles.failedTitle}>{describeOp(item.op)}</Text>
                  <Text style={styles.failedError}>{item.error ?? 'Rejected by the server.'}</Text>
                  <Text style={styles.failedMeta}>Saved {formatDateTime(item.createdAt)}</Text>
                </View>
                <View style={styles.failedActions}>
                  <Pressable
                    onPress={() => void retry(item.id)}
                    style={styles.retryBtn}
                    hitSlop={6}
                  >
                    <Text style={styles.retryText}>Retry</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => confirmDiscard(item.id, describeOp(item.op))}
                    hitSlop={6}
                  >
                    <Text style={styles.discardText}>Discard</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        ) : null}
        {mineElsewhere > 0 ? (
          <Text style={styles.footnote}>
            {mineElsewhere} change{mineElsewhere === 1 ? '' : 's'} you made at another branch{' '}
            {mineElsewhere === 1 ? 'is' : 'are'} waiting on this phone —{' '}
            {mineElsewhere === 1 ? 'it syncs' : 'they sync'} when you switch back to that branch.
          </Text>
        ) : null}
        {othersWaiting > 0 ? (
          <Text style={styles.footnote}>
            {othersWaiting} change{othersWaiting === 1 ? '' : 's'} from another teammate{' '}
            {othersWaiting === 1 ? 'is' : 'are'} waiting on this phone —{' '}
            {othersWaiting === 1 ? 'it syncs' : 'they sync'} when they sign in here.
          </Text>
        ) : null}
        {canManageTeam && teammates.length > 0 ? (
          <View style={styles.card}>
            {teammates.map((item) => {
              const who = item.userName.split(/\s+/)[0] ?? 'A teammate';
              return (
                <View key={item.id} style={styles.failedRow}>
                  <View style={styles.failedCopy}>
                    <Text style={styles.failedTitle}>{describeOp(item.op)}</Text>
                    <Text style={styles.failedMeta}>
                      {`${who}'s · saved ${formatDateTime(item.createdAt)}${item.state === 'failed' ? ' · couldn’t sync' : ''}`}
                    </Text>
                    {item.error ? <Text style={styles.failedError}>{item.error}</Text> : null}
                  </View>
                  <View style={styles.failedActions}>
                    <Pressable
                      onPress={() => confirmDiscardTheirs(item.id, who, describeOp(item.op))}
                      hitSlop={6}
                    >
                      <Text style={styles.discardText}>Discard</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}

        {!isOwner ? (
          <>
            <SectionTitle>My earnings</SectionTitle>
            <EarningsCard />
          </>
        ) : null}

        <TileCard title="Every day">
          <Tile
            Icon={IconPerson}
            label="Customers"
            hint="Find, add or change a customer"
            onPress={() => navigation.navigate('Customers')}
          />
          <Tile
            Icon={IconWallet}
            label="Membership cards"
            hint="Scan, sell and use cards"
            onPress={() => navigation.navigate('MemberCards')}
          />
          {productCount > 0 || isOwner ? (
            <Tile
              Icon={IconTag}
              label="Sell products"
              hint={productsLow > 0 ? `${productsLow} running low` : undefined}
              badge={productsLow}
              onPress={() => navigation.navigate('Products')}
            />
          ) : null}
          <Tile
            Icon={IconDrawer}
            label="Cash drawer"
            hint="Count the cash box morning and night"
            onPress={() => navigation.navigate('Cash')}
          />
          <Tile
            Icon={IconReceipt}
            label="Expenses"
            hint="What was spent for the shop"
            onPress={() => navigation.navigate('Expenses')}
          />
          <Tile
            Icon={IconBox}
            label="Inventory"
            hint={lowStock > 0 ? `${lowStock} running low, buy soon` : 'Log the stock you use'}
            badge={lowStock}
            onPress={() => navigation.navigate('Inventory')}
          />
          <Tile
            Icon={IconGift}
            label="Rewards"
            hint={giftsOwed > 0 ? `${giftsOwed} gifts still owed` : 'Stamp cards and welcome gifts'}
            badge={giftsOwed}
            onPress={() => navigation.navigate('Rewards')}
          />
          {isOwner ? null : menuTile}
          {isOwner ? null : sizeTile}
          {myShops.length > 1 ? (
            <Tile Icon={IconSync} label="Switch branch" onPress={() => setBranchesOpen(true)} />
          ) : null}
        </TileCard>

        {isOwner || isManager ? (
          <TileCard title={isOwner ? 'Reports and team' : 'Team'}>
            {isOwner ? (
              <Tile
                Icon={IconChart}
                label="Reports"
                hint="Money, expenses, profit and PDF"
                onPress={() => navigation.navigate('Reports')}
              />
            ) : null}
            {isOwner ? (
              <Tile
                Icon={IconStar}
                label="Staff report"
                hint="Sales, commission and days worked per person"
                onPress={() => navigation.navigate('StaffReport')}
              />
            ) : null}
            <Tile
              Icon={IconCalendarCheck}
              label="Attendance"
              hint="Mark who worked today"
              onPress={() => navigation.navigate('Attendance')}
            />
            <Tile
              Icon={IconUsers}
              label="Team"
              hint="Add people, reset PINs"
              onPress={() => navigation.navigate('Team')}
            />
          </TileCard>
        ) : null}

        {isOwner ? (
          <TileCard title="Shop setup">
            <Tile
              Icon={IconRupee}
              label="Prices"
              hint="This branch’s prices and staff commission"
              onPress={() => navigation.navigate('Settings')}
            />
            <Tile
              Icon={IconCar}
              label="Vehicles"
              hint="What this branch washes, by size"
              onPress={() => navigation.navigate('BranchVehicles')}
            />
            <Tile
              Icon={IconMapPin}
              label="Where we wash"
              hint="Shop, community and doorstep, and their teams"
              onPress={() => navigation.navigate('ServicePoints')}
            />
            <Tile
              Icon={IconStore}
              label="Branch details"
              hint="Name, contact, hours, location, UPI, review link"
              onPress={() => navigation.navigate('BranchProfile')}
            />
            {menuTile}
            {sizeTile}
            {/* HQ sees it with its own tools. */}
            {businessAdmin ? null : (
              <Tile
                Icon={IconBug}
                label="Error log"
                hint="App crashes and server errors"
                badge={unseenErrors}
                onPress={() => navigation.navigate('ErrorLog')}
              />
            )}
          </TileCard>
        ) : null}

        {businessAdmin ? <HqToolsGroup title="Mana Wash HQ" errorLog={isOwner} /> : null}

        <AccountGroup
          title="Account"
          onEditProfile={() => setProfileOpen(true)}
          senior={user.role !== 'staff' || businessAdmin}
        />

        <Text style={styles.version}>Sri Mana Wash · v{APP_VERSION}</Text>
      </ScrollView>
      <BoardStatusStrip visible={scrolled} />

      <EditProfileSheet visible={profileOpen} onClose={() => setProfileOpen(false)} />
      <ShopSwitcherSheet visible={branchesOpen} onClose={() => setBranchesOpen(false)} />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  dim: { opacity: 0.7 },
  scroll: { paddingBottom: spacing.xl, gap: 12 },
  hero: { paddingHorizontal: spacing.md + 4, paddingBottom: 56, gap: 18 },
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
  me: { flexDirection: 'row', alignItems: 'center', gap: 15 },
  photo: {
    width: 70,
    height: 70,
    borderRadius: 24,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: { fontSize: 31, lineHeight: 38, fontWeight: '800', color: '#3446B4' },
  pencil: {
    position: 'absolute',
    right: -4,
    bottom: -2,
    width: 25,
    height: 25,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.nightMid,
    backgroundColor: colors.white,
  },
  name: {
    fontSize: 27,
    lineHeight: 34,
    fontWeight: '800',
    letterSpacing: -0.7,
    color: colors.white,
  },
  soft: { ...typography.body, fontSize: 14.5, lineHeight: 20, color: SOFT },
  sync: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingLeft: 16,
    paddingRight: 10,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: 'rgba(155,174,245,0.14)',
  },
  syncTitle: { ...typography.bodyStrong, fontSize: 15.5, color: colors.white },
  syncNote: { ...typography.body, fontSize: 13, lineHeight: 17, color: SOFT },
  syncBusy: { marginRight: 14 },
  syncBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(155,174,245,0.2)',
  },
  syncBtnText: {
    ...typography.label,
    fontSize: 14,
    letterSpacing: 0,
    fontWeight: '700',
    color: colors.white,
  },
  card: {
    marginHorizontal: spacing.md,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  failedRow: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
  },
  failedCopy: { flex: 1, gap: 2 },
  failedTitle: { ...typography.bodyStrong, color: colors.ink, fontSize: 15 },
  failedError: { ...typography.caption, color: colors.danger, letterSpacing: 0, fontSize: 13 },
  failedMeta: { ...typography.caption, color: colors.slate, letterSpacing: 0 },
  failedActions: { alignItems: 'flex-end', justifyContent: 'center', gap: spacing.sm },
  retryBtn: {
    backgroundColor: '#1F2C82',
    borderRadius: 13,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  retryText: { ...typography.label, color: colors.white, fontSize: 12 },
  discardText: { ...typography.label, color: colors.danger, fontSize: 12 },
  footnote: {
    ...typography.caption,
    color: colors.slate,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    letterSpacing: 0,
  },
  version: {
    ...typography.caption,
    color: colors.slate,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
});
