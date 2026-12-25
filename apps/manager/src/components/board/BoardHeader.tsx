import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  IconAlert,
  IconBell,
  IconChevronDown,
  IconGrid,
  IconMapPin,
  IconStore,
  IconWhatsApp,
  colors,
  spacing,
  typography,
  type HeroPalette,
} from '@mana/ui';
import { NightArt } from '../art/NightArt';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const DROP = require('../../assets/drop.png') as ImageSourcePropType;

export interface HeroFigure {
  label: string;
  value: string;
  Icon: typeof IconStore;
}

interface HeaderActionsProps {
  onMore: () => void;
  onReminders: () => void;
  /** Vehicles nobody has followed up on yet — shown as a badge on the bell. */
  reminderCount: number;
  /** What in More needs a look (e.g. "stock running low") — a dot on its button, read out by screen readers. */
  moreAlert?: string;
  /** The WhatsApp inbox (owners and managers): its button, and how many customers wait for a reply. */
  onInbox?: () => void;
  inboxCount?: number;
  compact?: boolean;
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function HeaderActions({
  onMore,
  onReminders,
  reminderCount,
  moreAlert,
  onInbox,
  inboxCount = 0,
  compact,
}: HeaderActionsProps) {
  const size = compact ? 40 : 44;
  const btn = [styles.iconBtn, { width: size, height: size, borderRadius: size / 2 }];
  return (
    <View style={styles.actions}>
      {onInbox ? (
        <Pressable
          onPress={onInbox}
          style={({ pressed }) => [btn, pressed && styles.iconBtnPressed]}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={
            inboxCount > 0 ? `WhatsApp inbox, ${inboxCount} waiting for a reply` : 'WhatsApp inbox'
          }
        >
          <IconWhatsApp size={21} color={colors.white} variant="mono" />
          {inboxCount > 0 ? (
            <View style={[styles.badge, styles.badgeInbox]}>
              <Text style={styles.badgeText}>{inboxCount > 99 ? '99+' : inboxCount}</Text>
            </View>
          ) : null}
        </Pressable>
      ) : null}
      <Pressable
        onPress={onReminders}
        style={({ pressed }) => [btn, pressed && styles.iconBtnPressed]}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={
          reminderCount > 0 ? `Reminders, ${reminderCount} to follow up` : 'Reminders'
        }
      >
        <IconBell size={21} color={colors.white} />
        {reminderCount > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{reminderCount > 99 ? '99+' : reminderCount}</Text>
          </View>
        ) : null}
      </Pressable>
      <Pressable
        onPress={onMore}
        style={({ pressed }) => [btn, pressed && styles.iconBtnPressed]}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={moreAlert ? `More, ${moreAlert}` : 'More'}
      >
        <IconGrid size={21} color={colors.white} />
        {moreAlert ? <View style={styles.dot} /> : null}
      </Pressable>
    </View>
  );
}

interface BoardHeroProps extends HeaderActionsProps {
  name: string;
  /** Not an owner: says so beside the greeting. */
  staff: boolean;
  /** The one big number for the selected tab, and where it leads. */
  focus: HeroFigure;
  onFocus?: () => void;
  /** The smaller numbers under it. */
  figures: HeroFigure[];
  /** One line about the selected tab under the name ("Lakshmi Towers 7:00 am"). */
  tagline?: string | null;
  /** Shows the tagline as a warning (a wash recorded away from its community). */
  taglineWarn?: boolean;
  /** Changes when the tab changes, so the numbers fade in fresh. */
  laneKey?: string;
  palette?: HeroPalette;
  /** The lane tabs; left out when the branch washes only one way. */
  tabs?: React.ReactNode;
  onLayout?: (e: LayoutChangeEvent) => void;
  /** Owners with several branches: which shop the board shows, tap to switch. */
  shopSwitch?: { name: string; onPress: () => void };
  /** Shown in the same spot, not tappable, when there's only one shop. */
  shopName?: string;
}

/** The night sky with the lotus and drop, today's big number and the smaller ones. Scrolls away with the list; `BoardCompactBar` takes over. */
export function BoardHero({
  name,
  staff,
  focus,
  onFocus,
  figures,
  tagline,
  taglineWarn,
  laneKey,
  palette,
  tabs,
  onLayout,
  shopSwitch,
  shopName,
  ...actions
}: BoardHeroProps) {
  const insets = useSafeAreaInsets();
  const fade = useRef(new Animated.Value(1)).current;
  const firstLane = useRef(laneKey);

  useEffect(() => {
    if (firstLane.current === laneKey) return;
    firstLane.current = laneKey;
    fade.setValue(0.25);
    Animated.timing(fade, { toValue: 1, duration: 260, useNativeDriver: true }).start();
  }, [laneKey, fade]);

  return (
    <View onLayout={onLayout}>
      <NightArt
        sky={palette?.colors}
        starsTo={0.45}
        lotus={{ x: -70, foot: insets.top + 214, h: 186 }}
        wave={{ color: colors.surface, depth: 0.7 }}
      />
      <View style={[styles.hero, { paddingTop: insets.top + spacing.sm }]}>
        <View style={styles.topRow}>
          <Pressable
            onPress={shopSwitch?.onPress}
            disabled={!shopSwitch}
            style={({ pressed }) => [styles.who, pressed && styles.focusPressed]}
            hitSlop={6}
            accessibilityRole={shopSwitch ? 'button' : 'text'}
            accessibilityLabel={shopSwitch ? `Shop: ${shopSwitch.name}. Tap to switch shop` : undefined}
          >
            <Text style={styles.lead} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {name ? `${greeting()}, ${name}` : greeting()}
              {staff ? <Text style={styles.leadRole}> · STAFF</Text> : null}
            </Text>
            <View style={styles.shopRow}>
              <IconMapPin size={23} color={SOFT} />
              <Text style={styles.shopText} numberOfLines={1}>
                {shopSwitch?.name ?? shopName ?? ' '}
              </Text>
              {shopSwitch ? <IconChevronDown size={17} color={SOFT} /> : null}
            </View>
          </Pressable>
          <HeaderActions {...actions} />
        </View>

        <View style={styles.main}>
          <View style={styles.flex}>
            <Animated.View style={{ opacity: fade }}>
              <Pressable
                onPress={onFocus}
                disabled={!onFocus}
                hitSlop={8}
                style={({ pressed }) => pressed && styles.focusPressed}
                accessibilityRole={onFocus ? 'button' : 'text'}
                accessibilityLabel={`${focus.label}: ${focus.value}${onFocus ? '. Open reports' : ''}`}
              >
                <Text
                  style={styles.focusValue}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                >
                  {focus.value}
                </Text>
                <Text style={styles.focusLabel}>{focus.label}</Text>
              </Pressable>
              {tagline ? (
                <View style={styles.taglineRow}>
                  {taglineWarn ? <IconAlert size={14} color="#FDE68A" /> : null}
                  <Text
                    style={[styles.tagline, taglineWarn && styles.taglineWarn]}
                    numberOfLines={2}
                  >
                    {tagline}
                  </Text>
                </View>
              ) : null}
            </Animated.View>
          </View>
          <Image source={DROP} style={styles.drop} resizeMode="contain" />
        </View>

        {tabs}

        <Animated.View style={[styles.figures, { opacity: fade }]} accessibilityRole="summary">
          {figures.map((f) => (
            <View
              key={f.label}
              style={styles.figure}
              accessible
              accessibilityLabel={`${f.label}: ${f.value}`}
            >
              <f.Icon size={19} color={SOFT} />
              <Text style={styles.figureValue} numberOfLines={1}>
                {f.value}
              </Text>
              <Text style={styles.figureLabel} numberOfLines={1}>
                {f.label}
              </Text>
            </View>
          ))}
        </Animated.View>
      </View>
    </View>
  );
}

interface BoardCompactBarProps extends HeaderActionsProps {
  visible: boolean;
  title: string;
  summary: string;
  palette?: HeroPalette;
}

/** Behind the clock and battery once the list moves, so the hero's words don't run into them. */
export function BoardStatusStrip({
  visible,
  palette,
}: {
  visible: boolean;
  palette?: HeroPalette;
}) {
  const insets = useSafeAreaInsets();
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(opacity, {
      toValue: visible ? 1 : 0,
      duration: 120,
      useNativeDriver: true,
    }).start();
  }, [visible, opacity]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.strip,
        { height: insets.top, backgroundColor: palette?.colors[1] ?? colors.nightMid, opacity },
      ]}
    />
  );
}

/** Slim pinned bar that fades in once the hero has scrolled off — like an iOS large title collapsing. */
export function BoardCompactBar({
  visible,
  title,
  summary,
  palette,
  ...actions
}: BoardCompactBarProps) {
  const insets = useSafeAreaInsets();
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(opacity, {
      toValue: visible ? 1 : 0,
      duration: 180,
      useNativeDriver: true,
    }).start();
  }, [visible, opacity]);

  return (
    <Animated.View
      pointerEvents={visible ? 'auto' : 'none'}
      style={[styles.compactWrap, { opacity }]}
    >
      <View
        style={[
          styles.compact,
          { paddingTop: insets.top + 8, backgroundColor: palette?.colors[1] ?? colors.nightMid },
        ]}
      >
        <View style={styles.compactCopy}>
          <Text style={styles.compactTitle}>{title}</Text>
          <Text style={styles.compactSub} numberOfLines={1}>
            {summary}
          </Text>
        </View>
        <HeaderActions {...actions} compact />
      </View>
    </Animated.View>
  );
}

/** Quiet text and icons on the night sky. */
const SOFT = '#B4C2FF';

const styles = StyleSheet.create({
  hero: { paddingHorizontal: spacing.md + 4, paddingBottom: 62, gap: spacing.md },
  flex: { flex: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  who: { flex: 1, minWidth: 0 },
  shopRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  shopText: { fontSize: 25, lineHeight: 32, fontWeight: '800', letterSpacing: -0.6, color: colors.white, flexShrink: 1 },
  actions: { flexDirection: 'row', gap: 9, marginLeft: 'auto' },
  iconBtn: {
    backgroundColor: 'rgba(155,174,245,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnPressed: { backgroundColor: 'rgba(155,174,245,0.36)' },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: colors.amber,
    borderWidth: 2,
    borderColor: colors.indigo,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeInbox: { backgroundColor: '#22C55E' },
  badgeText: { color: colors.white, fontSize: 10, fontWeight: '800' },
  dot: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.danger,
    borderWidth: 2,
    borderColor: colors.indigo,
  },
  main: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 124 },
  drop: { width: 92, height: 120, marginRight: 4 },
  lead: { ...typography.body, fontSize: 14, lineHeight: 19, color: SOFT },
  leadRole: { fontSize: 12, fontWeight: '700', letterSpacing: 1.2, color: SOFT },
  focusPressed: { opacity: 0.7 },
  focusValue: {
    fontSize: 46,
    lineHeight: 56,
    fontWeight: '800',
    letterSpacing: -1.4,
    color: colors.white,
    marginTop: 2,
  },
  focusLabel: { ...typography.body, fontSize: 15, color: SOFT },
  taglineRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  tagline: {
    ...typography.label,
    flexShrink: 1,
    fontSize: 13.5,
    lineHeight: 18,
    letterSpacing: 0,
    color: colors.white,
  },
  taglineWarn: { color: '#FDE68A', fontWeight: '700' },
  figures: { flexDirection: 'row', gap: 10 },
  figure: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: 'rgba(155,174,245,0.13)',
    borderWidth: 1,
    borderColor: 'rgba(155,174,245,0.14)',
  },
  figureValue: { ...typography.heading, fontSize: 19, color: colors.white },
  figureLabel: { ...typography.body, fontSize: 14, color: SOFT, flexShrink: 1 },
  strip: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 9 },
  compactWrap: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
  compact: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm + 2,
    gap: spacing.md,
    shadowColor: colors.waterMidnight,
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  compactCopy: { flex: 1 },
  compactTitle: { ...typography.heading, color: colors.white, fontSize: 19, letterSpacing: -0.3 },
  compactSub: {
    ...typography.caption,
    color: 'rgba(255,255,255,0.85)',
    letterSpacing: 0,
    fontSize: 13,
  },
});
