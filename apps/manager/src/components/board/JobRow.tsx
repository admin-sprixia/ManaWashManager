import React, { memo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { canSeeWashAmount, paymentLabel, type UserRole } from '@mana/domain';
import {
  BUTTON_RADIUS_SMALL,
  ButtonSkin,
  IconCheck,
  IconGift,
  IconPlay,
  VehicleArt,
  colors,
  spacing,
  typography,
} from '@mana/ui';
import type { BoardJob } from '../../offline/types';
import { formatRupees } from '../../utils/format';
import {
  customerLine,
  firstName,
  formatTime,
  isToday,
  isWalkIn,
  paidByCard,
  servicesLine,
  STATUS_LABEL,
  vehicleSizeName,
  washerNames,
} from '../../utils/jobs';
import { LogoDrop } from '../cards/LogoDrop';
import { NumberPlate } from '../NumberPlate';
import { WASH_STEPS, WashSteps } from './WashSteps';

/** The one next step, as a short label. */
function actionLabel(job: BoardJob): string | null {
  if (job.status === 'waiting') return 'Start';
  if (job.status === 'washing') return 'Ready';
  if (job.status === 'ready') return job.total > 0 ? `Collect ${formatRupees(job.total)}` : 'Give car';
  return null;
}

/** Gifts the car is still owed first, else today's welcome gift. */
function giftNote(job: BoardJob): { text: string; owed: boolean } | null {
  if (job.status === 'void') return null;
  const owed = job.giftsOwedForCar?.length ?? 0;
  if (owed > 0) return { owed: true, text: owed === 1 ? 'Gift owed' : `${owed} gifts owed` };
  if ((job.gifts ?? []).some((g) => g.status === 'given'))
    return { owed: false, text: 'Gift given' };
  return null;
}

interface JobRowProps {
  job: BoardJob;
  busy: boolean;
  onOpen: (job: BoardJob) => void;
  onAction: (job: BoardJob) => void;
  /** Who's looking: a paid wash's amount is the owner's (see canSeeWashAmount). */
  viewerRole: UserRole;
  /** The board's clock, ticking each minute, so an amount hides on time without a refresh. */
  now: Date;
  /** Always show the time it started (a past day's list), not "Earlier". */
  showTime?: boolean;
}

/**
 * One job on the board, on its own card: the car, its plate and services with the single next step beside
 * them, how far along it is, then who, when and the price.
 */
export const JobRow = memo(function JobRow({
  job,
  busy,
  onOpen,
  onAction,
  viewerRole,
  now,
  showTime,
}: JobRowProps) {
  const showAmount = canSeeWashAmount(job.status, viewerRole, job.completedAt, now);
  const isVoid = job.status === 'void';
  const action = actionLabel(job);
  const step = action ? WASH_STEPS.findIndex((x) => x === job.status) : -1;
  const gift = giftNote(job);
  const walkIn = isWalkIn(job.vehicle);
  // The size is what's picked for a wash, so it's what shows, even if a company was once saved.
  const title = vehicleSizeName(job.vehicle.vehicleType);
  const who = customerLine(job);
  const phone = job.customer.phone && who !== job.customer.phone ? job.customer.phone : null;
  const doorstep = job.deliveryMode === 'doorstep';
  const inProgress = job.status === 'waiting' || job.status === 'washing';
  const when = showTime || isToday(job.createdAt) ? formatTime(job.createdAt) : 'Earlier';
  const washers = washerNames(job);
  const by =
    job.status === 'paid' && job.paidBy
      ? firstName(job.paidBy.name)
      : (job.status === 'washing' || job.status === 'ready') && washers
        ? washers
        : null;
  const card = isVoid ? null : paidByCard(job);
  const services = servicesLine(job);
  const paidVia = job.status === 'paid' && job.paymentMethod && !(card && job.total === 0) ? paymentLabel(job) : null;

  return (
    <Pressable
      onPress={() => onOpen(job)}
      android_ripple={{ color: colors.surface }}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${walkIn ? 'walk-in' : job.vehicle.registrationNumber}, ${services}, ${who}, ${STATUS_LABEL[job.status]}${card ? `, ${card} paid` : ''}${showAmount ? `, ${formatRupees(job.total)}` : ''}${gift ? `, ${gift.text}` : ''}. Open details`}
    >
      <View style={styles.top}>
        <VehicleArt {...job.vehicle.vehicleType} style={styles.art} />
        <View style={styles.body}>
          <Text style={[styles.title, isVoid && styles.voided]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
            {title}
          </Text>
          {walkIn ? <Text style={styles.walkIn}>Walk-in</Text> : <NumberPlate number={job.vehicle.registrationNumber} size="sm" />}
        </View>

        {action ? (
          <Pressable
            onPress={() => onAction(job)}
            disabled={busy}
            hitSlop={10}
            style={({ pressed }) => [
              styles.action,
              (pressed || busy) && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={
              job.status === 'washing'
                ? 'Mark ready'
                : job.status === 'waiting'
                  ? 'Start wash'
                  : action
            }
          >
            <ButtonSkin radius={BUTTON_RADIUS_SMALL} />
            {busy ? (
              <ActivityIndicator
                size="small"
                color={colors.white}
              />
            ) : (
              <>
                {job.status === 'waiting' ? (
                  <IconPlay size={11} color={colors.white} />
                ) : job.status === 'washing' ? (
                  <IconCheck size={13} color={colors.white} />
                ) : null}
                <Text
                  style={styles.actionText}
                >
                  {action}
                </Text>
              </>
            )}
          </Pressable>
        ) : (
          <View style={styles.settled}>
            {showAmount ? (
              <Text style={[styles.price, isVoid && styles.voided]}>{formatRupees(job.total)}</Text>
            ) : null}
            {isVoid ? (
              <Text style={styles.voidTag}>Voided</Text>
            ) : (
              <Text style={styles.paid}>{paidVia ? `Paid · ${paidVia}` : 'Paid'}</Text>
            )}
          </View>
        )}
      </View>

      <Text style={[styles.services, isVoid && styles.voided]} numberOfLines={2}>
        {services}
        {doorstep ? <Text style={styles.doorstep}>{'  ·  Doorstep'}</Text> : null}
      </Text>

      {card ? (
        <View style={styles.card}>
          <LogoDrop height={19} />
          <Text style={styles.cardText}>{showAmount && job.total > 0 ? `${card} paid ${formatRupees(job.discount)}` : `${card} paid`}</Text>
        </View>
      ) : null}

      {step >= 0 ? <WashSteps step={step} /> : null}

      <View style={styles.line}>
        <Text style={styles.meta} numberOfLines={1}>
          <Text style={styles.customer}>{who}</Text>
          {phone ? `  ·  ${phone}` : ''}
          {`  ·  ${when}`}
          {by ? `  ·  ${by}` : ''}
        </Text>
        {gift ? (
          <View style={styles.gift}>
            <IconGift size={12} color={gift.owed ? colors.amberDeep : colors.tealDeep} />
            <Text style={gift.owed ? styles.giftOwed : styles.giftGiven} numberOfLines={1}>
              {gift.text}
            </Text>
          </View>
        ) : null}
        {inProgress && showAmount ? (
          <Text style={styles.due}>{formatRupees(job.total)}</Text>
        ) : null}
      </View>

      {job.syncState ? (
        <Text style={job.syncState === 'failed' ? styles.syncFailed : styles.syncPending}>
          {job.syncState === 'failed'
            ? 'Not synced · open More to review'
            : 'Saved on this phone · will sync'}
        </Text>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: {
    marginHorizontal: spacing.md,
    marginBottom: 10,
    padding: 14,
    gap: 11,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowPressed: { backgroundColor: colors.surface },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  body: { flex: 1, minWidth: 0, gap: 5 },
  art: { width: 74, height: 52, borderRadius: 15 },
  settled: { alignItems: 'flex-end', gap: 2 },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: {
    ...typography.heading,
    color: colors.waterInk,
    fontSize: 17,
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  price: { ...typography.heading, color: colors.waterInk, fontSize: 17, letterSpacing: -0.2 },
  due: {
    ...typography.label,
    color: colors.waterInk,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0,
    marginLeft: 'auto',
  },
  voidTag: { ...typography.label, color: colors.danger, fontSize: 13 },
  voided: { color: colors.slate, textDecorationLine: 'line-through' },

  walkIn: { fontSize: 13, fontWeight: '600', color: colors.slateDeep },
  doorstep: {
    ...typography.caption,
    color: colors.tealDeep,
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: 0,
  },

  services: { ...typography.body, color: colors.ink, fontSize: 15, lineHeight: 20 },
  meta: {
    ...typography.caption,
    color: colors.slate,
    fontSize: 12.5,
    letterSpacing: 0,
    flexShrink: 1,
  },
  card: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 7, paddingLeft: 8, paddingRight: 12, height: 32, borderRadius: 11, backgroundColor: colors.indigoPale },
  cardText: { fontSize: 13.5, fontWeight: '700', color: colors.indigo },
  gift: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 0 },
  customer: { color: colors.slateDeep, fontWeight: '600' },
  paid: {
    ...typography.label,
    color: colors.tealDeep,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0,
  },
  giftOwed: {
    ...typography.caption,
    fontSize: 12.5,
    letterSpacing: 0,
    color: colors.amberDeep,
    fontWeight: '700',
  },
  giftGiven: {
    ...typography.caption,
    fontSize: 12.5,
    letterSpacing: 0,
    color: colors.tealDeep,
    fontWeight: '700',
  },

  action: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 42,
    minWidth: 92,
    paddingHorizontal: spacing.md - 2,
    borderRadius: BUTTON_RADIUS_SMALL,
  },
  actionText: {
    ...typography.label,
    color: colors.white,
    fontSize: 14.5,
    fontWeight: '600',
    letterSpacing: 0,
  },
  pressed: { opacity: 0.7 },

  syncPending: {
    ...typography.caption,
    color: colors.amberDeep,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0,
  },
  syncFailed: {
    ...typography.caption,
    color: colors.danger,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0,
  },
});
