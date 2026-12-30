import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { CardTier } from '@mana/domain';
import { CardChip } from '../cards/CardFace';
import { ButtonSkin, IconCheck, colors, spacing } from '@mana/ui';

export interface ShopPlan {
  orderId: string;
  placeName: string;
  unit: string | null;
  planName: string;
  vehicle: { typeId: string; typeName: string; registrationNumber: string | null };
  washesUsed: number;
  washesTotal: number;
  service: { id: string; name: string } | null;
  problem: string | null;
  /** A community plan, or one bought at this counter (for this vehicle, one wash a day). */
  source?: 'community' | 'shop';
  /**
   * A counter plan is a pack: its washes (Express and Premium; any a built plan holds), how many
   * of each are left, used in any order (one a day).
   */
  options?: PlanOption[];
  /** On a membership card: its number and colour. */
  card?: { id: string; label: string; tier: CardTier; founderNo?: number | null } | null;
}

export interface PlanOption {
  /** Its catalog wash: sent back to say which wash the plan pays. */
  key: string;
  kind: 'base' | 'upgrade';
  name: string;
  service: { id: string; name: string } | null;
  left: number;
  /** Membership card, bigger car than the card's: the most the card pays. Null = the whole wash. */
  cover?: number | null;
  /** Membership card, smaller car: credit this wash saves (paise). */
  credit?: number;
}

interface PlanWashCardProps {
  plan: ShopPlan;
  applied: boolean;
  /** Paise off the bill: the covered service's price for this vehicle. */
  saving: number;
  /** Why it can't be used on this bill right now (offline, other vehicle size…). */
  blocked: string | null;
  formatMoney: (paise: number) => string;
  onToggle: () => void;
  /** The pack's wash in use (an option's key), and picking another one. */
  kind?: string | null;
  onPickKind?: (key: string) => void;
  /** A better wash than the plan's is on the bill: the plan pays its wash, the customer the rest. */
  towards?: string | null;
}

/**
 * A card or plan that can pay for this wash: tap Express or Basic on it and the bill is paid; tap
 * it again to leave it out.
 */
export function PlanWashCard({ plan, applied, saving, blocked, formatMoney, onToggle, kind, onPickKind, towards }: PlanWashCardProps) {
  const chosen = plan.options?.find((o) => o.key === kind) ?? null;
  const covered = applied && chosen?.service ? chosen.service : plan.service;
  const note = applied ? null : (plan.problem ?? blocked);
  const till = [plan.placeName, plan.unit].filter(Boolean).join(' · ');
  const washes = plan.options?.length
    ? plan.options.map((o) => ({ key: o.key, name: o.name, left: o.left, off: o.left === 0 || !o.service }))
    : [{ key: '', name: plan.service?.name ?? 'Plan wash', left: plan.washesTotal - plan.washesUsed, off: !plan.service }];

  /** Only what someone must know: money still to take, or credit saved. */
  const say = !applied
    ? null
    : towards
      ? { text: `${plan.card ? 'Card' : 'Plan'} pays ${short(covered?.name)}. Customer pays the rest of ${short(towards)}`, warn: true }
      : chosen?.cover != null
        ? { text: `Bigger car: card pays ${formatMoney(saving)}, customer pays the rest`, warn: true }
        : chosen?.credit
          ? { text: `+${formatMoney(chosen.credit)} credit for the next card`, warn: false }
          : null;

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        {plan.card ? <CardChip tier={plan.card.tier} founder={!!plan.card.founderNo} /> : null}
        <View style={styles.copy}>
          <Text style={styles.title} numberOfLines={1}>
            {plan.card ? plan.card.label : plan.planName}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {till}
          </Text>
        </View>
        {applied ? (
          <View style={styles.paid}>
            <IconCheck size={14} color={colors.tealDeep} />
            <Text style={styles.paidText}>{towards || chosen?.cover != null ? 'Card used' : 'Free'}</Text>
          </View>
        ) : null}
      </View>
      {note ? (
        <Text style={styles.note}>{note}</Text>
      ) : (
        <View style={styles.washes}>
          {washes.map((w) => {
            const on = applied && (!w.key || kind === w.key);
            return (
              <Pressable
                key={w.key}
                onPress={() => (on || !w.key || !onPickKind ? onToggle() : onPickKind(w.key))}
                disabled={w.off && !on}
                style={({ pressed }) => [styles.wash, on && styles.washOn, w.off && !on && styles.washOff, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityState={{ selected: on, disabled: w.off }}
                accessibilityLabel={on ? `Don’t use the ${w.name}` : `Use ${w.name} from the ${plan.card ? 'card' : 'plan'}, ${w.left} left`}
              >
                <Text style={[styles.washName, on && styles.white]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {short(w.name)}
                </Text>
                <Text style={[styles.washLeft, on && styles.soft]}>{w.left} left</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {say ? <Text style={[styles.say, say.warn && styles.warn]}>{say.text}</Text> : null}
    </View>
  );
}

const short = (name?: string | null) => (name ?? '').replace(/^Bike /, '').replace(/ Wash$/, '');

export interface RenewCard {
  id: string;
  label: string;
  tier: CardTier;
  founderNo?: number | null;
  state: 'finished' | 'ended';
}

/** This car's own card with nothing left on it: the moment to fill it again. */
export function RenewCardRow({ card, onPress }: { card: RenewCard; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, styles.head, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Renew ${card.label}`}>
      <CardChip tier={card.tier} founder={!!card.founderNo} />
      <View style={styles.copy}>
        <Text style={styles.title}>{card.label}</Text>
        <Text style={styles.metaWarn}>{card.state === 'finished' ? 'All washes used' : 'Time is over'}</Text>
      </View>
      <View style={styles.renew}>
        <ButtonSkin radius={14} />
        <Text style={styles.renewText}>Renew</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 13,
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    padding: 14,
    borderRadius: 22,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 17, lineHeight: 23, fontWeight: '800', letterSpacing: -0.2, color: colors.ink },
  meta: { fontSize: 13.5, lineHeight: 19, color: colors.slateDeep },
  metaWarn: { fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: colors.amberDeep },
  paid: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 6, paddingHorizontal: 11, borderRadius: 11, backgroundColor: colors.tealPale },
  paidText: { fontSize: 14, fontWeight: '700', color: colors.tealDeep },
  note: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.amberDeep },
  washes: { flexDirection: 'row', gap: 10 },
  wash: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: '#D3DBF5', backgroundColor: colors.white },
  washOn: { backgroundColor: '#243189', borderColor: '#243189' },
  washOff: { opacity: 0.4 },
  washName: { fontSize: 17, lineHeight: 23, fontWeight: '800', color: colors.ink },
  washLeft: { fontSize: 13, lineHeight: 18, color: colors.slateDeep },
  white: { color: colors.white },
  soft: { color: '#D5DCFF' },
  say: { fontSize: 14, lineHeight: 20, fontWeight: '700', textAlign: 'center', color: colors.tealDeep },
  warn: { color: colors.amberDeep },
  renew: { height: 44, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  renewText: { fontSize: 15.5, fontWeight: '700', color: colors.white },
  pressed: { opacity: 0.75 },
});
