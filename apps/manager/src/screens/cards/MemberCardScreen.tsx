import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CARD_SIZE_NAME, FOUNDER_RENEW_DAYS, biggestSize, cardPayment } from '@mana/domain';
import { cardUpgradeable } from '../../components/cards/cardText';
import {
  Button, IconBan, IconCalendar, IconCheck, IconPhone, IconSync, IconUserPlus, IconWallet, Notice, ScreenContainer,
  colors, formatPhone, showAlert, showToast, spacing, typography,
} from '@mana/ui';
import { look } from '../../components/page/look';
import { PageHeader } from '../../components/page/PageHeader';
import { ReasonSheet } from '../../components/ReasonSheet';
import { Tile, TileCard } from '../../components/TileCard';
import { CardCars, type CardCar } from '../../components/cards/CardCars';
import { CardTimeline } from '../../components/cards/CardTimeline';
import { AddCarSheet } from '../../components/cards/AddCarSheet';
import { CardFace, CardStage, WashDrops, washesLine } from '../../components/cards/CardFace';
import { LostCardSheet } from '../../components/cards/LostCardSheet';
import { ExtendSheet, TransferCardSheet } from '../../components/cards/OwnerCardSheets';
import { cardCall, useCardOffers, type CardView, type PickedCar } from '../../components/cards/cardApi';
import { api } from '../../api/client';
import { useAuth } from '../../api/auth';
import { useDirectory } from '../../offline/DirectoryProvider';
import { formatFullDay, formatRupees } from '../../utils/format';
import type { RootStackParamList } from '../../navigation/RootNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'MemberCard'>;
type Sheet = 'car' | 'block' | 'lost' | 'transfer' | 'extend' | null;

const carOf = (c: CardCar): PickedCar => ({ registrationNumber: c.registrationNumber, vehicleTypeId: c.typeId, vehicleName: c.typeName });

/** One membership card: wash a car on it, the cars, credit and history, and (owner and manager) its care. */
export function MemberCardScreen({ navigation, route }: Props) {
  const { cardId, sellTo } = route.params;
  const { isOwner, canManageTeam } = useAuth();
  const directory = useDirectory();
  const offers = useCardOffers();
  const [card, setCard] = useState<CardView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [upgradeFor, setUpgradeFor] = useState<PickedCar | null>(null);

  const load = useCallback(async () => {
    const r = await cardCall<{ card: CardView }>(() => api['member-cards'][':id'].$get({ param: { id: cardId } }), 'Couldn’t load the card.');
    if (r.ok) setCard(r.body.card);
    setError(r.ok ? null : r.message);
  }, [cardId]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const changed = (next: CardView) => {
    void directory.refresh({ force: true });
    // A replaced card's plan lives on the new one: show that.
    if (next.id !== cardId) navigation.replace('MemberCard', { cardId: next.id });
    else setCard(next);
  };
  const act = async (request: () => Promise<{ ok: boolean; json(): Promise<unknown> }>, fallback: string): Promise<string | null> => {
    const r = await cardCall<{ card: CardView | null }>(request, fallback);
    if (!r.ok) return r.message;
    if (r.body.card) changed(r.body.card);
    return null;
  };

  const busy = useRef(false);
  const remove = async (c: CardCar): Promise<string | null> => {
    const message = await act(() => api['member-cards'][':id'].cars[':vehicleId'].$delete({ param: { id: cardId, vehicleId: c.vehicleId } }), 'Couldn’t take the car off.');
    if (!message) showToast(`${c.registrationNumber} taken off`, 'success');
    return message;
  };
  const openUpgrade = (car: PickedCar) => {
    setUpgradeFor(car);
    // Once the first sheet has gone down.
    setTimeout(() => setSheet('car'), 350);
  };

  /** Its wash is on the board, not paid: the card pays for it. */
  const payToday = (c: CardCar) => {
    const wash = c.openWash;
    if (!wash) return;
    showAlert('Use the card for this wash?', `${c.registrationNumber} · ${wash.wash} · ${formatRupees(wash.total)}`, [
      { text: 'Not now', style: 'cancel' },
      {
        text: 'Use 1 wash',
        onPress: () => {
          if (busy.current) return;
          busy.current = true;
          void act(() => api['member-cards'][':id'].cover.$post({ param: { id: cardId }, json: { jobId: wash.jobId } }), 'Couldn’t use the card.').then((message) => {
            busy.current = false;
            showToast(message ?? 'The card paid for this wash', message ? 'error' : 'success');
          });
        },
      },
    ]);
  };

  const offer = offers.find((o) => o.tier === card?.tier);
  const plan = card?.plan ?? null;
  const running = card?.state === 'running';
  const washesLeft = plan ? plan.washesTotal - plan.washesUsed : 0;
  const canSell = card && (card.state === 'new' || card.canRenew);
  // What renewing takes today: the price for the biggest car on it now, less their credit.
  const renewSize = card?.canRenew && plan ? biggestSize(plan.cars.flatMap((c) => c.size ?? [])) : null;
  const renewFull = renewSize ? offer?.prices.find((p) => p.size === renewSize)?.price : undefined;
  const renewPrice = card && renewFull != null ? cardPayment(renewFull, card.credit.total).pay : undefined;
  const startSale = () => {
    if (!card) return;
    navigation.navigate('SellCard', {
      card: { id: card.id, label: card.label, tier: card.tier, name: card.name, founder: card.founder ? { no: card.founder.no, keeps: card.founder.keeps } : null },
      // Filling a finished card again: the same customer and cars.
      sellTo: plan ? { customerId: plan.customer.id, phone: plan.customer.phone ?? '', name: plan.customer.name, cars: plan.cars.map(carOf) } : sellTo,
      renew: card.canRenew,
    });
  };

  const unblock = () =>
    void act(() => api['member-cards'][':id'].unblock.$post({ param: { id: cardId } }), 'Couldn’t unblock the card.').then((m) =>
      showToast(m ?? 'Card unblocked', m ? 'error' : 'success'),
    );
  const blocked = card?.state === 'blocked';
  /** The card given in its place ("MW 1004"): this one never works again. */
  const replacedBy = blocked ? card?.events.find((e) => e.kind === 'replaced' && e.note?.startsWith('By '))?.note?.slice(3) : undefined;
  const care: { label: string; Icon: typeof IconBan; onPress: () => void }[] = [
    ...(plan && (running || blocked) ? [{ label: 'Lost card', Icon: IconSync, onPress: () => setSheet('lost') }] : []),
    ...(isOwner && plan ? [{ label: 'More days', Icon: IconCalendar, onPress: () => setSheet('extend') }] : []),
    ...(isOwner && plan && running && !plan.transferred && !card?.founder ? [{ label: 'Give to family', Icon: IconUserPlus, onPress: () => setSheet('transfer') }] : []),
    blocked ? { label: 'Unblock', Icon: IconCheck, onPress: unblock } : { label: 'Block card', Icon: IconBan, onPress: () => setSheet('block') },
  ];

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <PageHeader foot={!card} title={card?.label ?? 'Card'} onBack={() => navigation.goBack()} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            colors={[colors.indigo]}
            onRefresh={() => {
              setRefreshing(true);
              void load().finally(() => setRefreshing(false));
            }}
          />
        }
      >
        {error ? (
          <View style={styles.pad}>
            <Notice tone="danger">{error}</Notice>
          </View>
        ) : null}
        {!card ? (
          error ? null : <ActivityIndicator color={colors.indigo} style={styles.loader} />
        ) : (
          <>
            <CardStage>
              <CardFace
                tier={card.tier}
                founder={card.founder?.no}
                name={card.name}
                label={card.label}
                state={card.state}
                {...(plan ? { left: washesLeft, total: plan.washesTotal, detail: `Till ${formatFullDay(plan.endsOn)}` } : card.founder ? { detail: 'Pay for 10, get 16' } : offer ? { detail: washesLine(offer) } : {})}
              />
              {plan ? <WashDrops washes={plan.washes} /> : null}
            </CardStage>

            {card.state === 'blocked' ? (
              <View style={styles.pad}>
                <Notice tone="danger" title={replacedBy ? `Lost card. The new one is ${replacedBy}` : 'This card is blocked'}>
                  {replacedBy
                    ? 'This one never works again. Everything is on the new card.'
                    : [card.blockedReason, plan ? 'The customer’s cars can still use their washes by car number.' : null].filter(Boolean).join('. ').replace('..', '.')}
                </Notice>
              </View>
            ) : null}
            {card.founder && card.canRenew ? (
              <View style={styles.pad}>
                {card.founder.keeps ? (
                  <Notice title={`Renew by ${formatFullDay(card.founder.renewBy!)}`}>They get 16 washes again. After that day the Founder offer is lost.</Notice>
                ) : (
                  <Notice tone="warning" title="Founder offer is over">
                    {`It wasn’t renewed within ${FOUNDER_RENEW_DAYS} days. Renewing now gives 12 washes.`}
                  </Notice>
                )}
              </View>
            ) : null}
            {canSell ? (
              <View style={styles.pad}>
                <Button
                  label={card.canRenew ? `Renew this card${renewPrice ? ` · ${formatRupees(renewPrice)}` : ''}` : 'Sell this card'}
                  icon={card.canRenew ? <IconSync size={20} color={colors.white} /> : undefined}
                  size="lg"
                  onPress={startSale}
                />
              </View>
            ) : null}

            {plan ? (
              <>
                <CardCars
                  plan={plan}
                  running={running}
                  manage={canManageTeam}
                  onWash={(c) => (c.openWash ? payToday(c) : navigation.navigate('NewWash', { registration: c.registrationNumber, mode: 'hub' }))}
                  onAdd={() => {
                    setUpgradeFor(null);
                    setSheet('car');
                  }}
                  onUpgrade={cardUpgradeable(plan.size) ? (c) => openUpgrade(carOf(c)) : undefined}
                  onRemove={remove}
                />

                {card.credit.total > 0 ? (
                  <View style={styles.credit}>
                    <IconWallet size={22} color={colors.amberDeep} />
                    <View style={styles.copy}>
                      <Text style={styles.creditAmount}>{formatRupees(card.credit.total)} credit</Text>
                      <Text style={look.rowMeta}>
                        Comes off their next card by itself. {card.credit.lots.length ? `Use by ${formatFullDay(card.credit.lots.map((l) => l.useBy).sort()[0]!)}.` : ''}
                      </Text>
                    </View>
                  </View>
                ) : null}

                <Text style={look.section}>Customer</Text>
                <View style={look.card}>
                  <Pressable
                    onPress={() => navigation.navigate('CustomerProfile', { customerId: plan.customer.id })}
                    style={({ pressed }) => [look.row, pressed && styles.pressed]}
                    accessibilityRole="button"
                  >
                    <View style={styles.copy}>
                      <Text style={styles.name} numberOfLines={1}>
                        {plan.customer.name || 'Customer'}
                      </Text>
                      <Text style={look.rowMeta}>{[plan.customer.phone ? formatPhone(plan.customer.phone) : null, `${CARD_SIZE_NAME[plan.size]} card`].filter(Boolean).join(' · ')}</Text>
                    </View>
                    {plan.customer.phone ? (
                      <Pressable onPress={() => void Linking.openURL(`tel:${plan.customer.phone}`)} hitSlop={8} style={styles.call} accessibilityRole="button" accessibilityLabel="Call">
                        <IconPhone size={20} color={colors.indigo} />
                      </Pressable>
                    ) : null}
                  </Pressable>
                </View>
              </>
            ) : null}

            {canManageTeam && !replacedBy ? (
              <TileCard>
                {care.map((x) => (
                  <Tile key={x.label} Icon={x.Icon} label={x.label} onPress={x.onPress} />
                ))}
              </TileCard>
            ) : null}

            <CardTimeline plan={plan} events={canManageTeam ? card.events : NO_EVENTS} onOpenJob={(jobId) => navigation.navigate('JobDetail', { jobId })} />
          </>
        )}
      </ScrollView>

      {card ? (
        <>
          <AddCarSheet
            cardId={cardId}
            plates={plan?.cars.map((c) => c.registrationNumber) ?? []}
            visible={sheet === 'car'}
            upgradeFor={upgradeFor}
            buyerId={plan?.customer.id}
            onClose={() => setSheet(null)}
            onDone={changed}
          />
          <LostCardSheet cardId={cardId} tier={card.tier} founder={card.founder ? card : null} visible={sheet === 'lost'} onClose={() => setSheet(null)} onDone={changed} />
          <TransferCardSheet
            cardId={cardId}
            visible={sheet === 'transfer'}
            onClose={() => setSheet(null)}
            onDone={changed}
            onAddCar={() => {
              setUpgradeFor(null);
              // Once the first sheet has gone down.
              setTimeout(() => setSheet('car'), 350);
            }}
          />
          <ExtendSheet cardId={cardId} visible={sheet === 'extend'} onClose={() => setSheet(null)} onDone={(next) => next && changed(next)} />
          <ReasonSheet
            visible={sheet === 'block'}
            title="Block this card"
            subtitle={plan ? 'Its washes stay safe for the registered cars.' : 'It can’t be sold until you unblock it.'}
            confirmLabel="Block"
            quickReasons={['Customer lost it', 'Card is damaged', 'Used by someone else']}
            onClose={() => setSheet(null)}
            onConfirm={async (reason) => {
              const message = await act(() => api['member-cards'][':id'].block.$post({ param: { id: cardId }, json: { reason } }), 'Couldn’t block the card.');
              if (!message) setSheet(null);
              return message;
            }}
          />
        </>
      ) : null}
    </ScreenContainer>
  );
}

const NO_EVENTS: CardView['events'] = [];

const styles = StyleSheet.create({
  pad: { paddingHorizontal: spacing.md },
  body: { gap: 14, paddingBottom: spacing.xl },
  loader: { marginVertical: spacing.xl },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  name: { ...typography.heading, fontSize: 18, letterSpacing: -0.3, color: colors.ink },
  call: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.indigoPale },
  pressed: { opacity: 0.75 },
  credit: { ...look.notice, paddingVertical: 14 },
  creditAmount: { ...typography.heading, fontSize: 18, color: colors.amberDeep },
});
