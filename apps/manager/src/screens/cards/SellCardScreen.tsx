import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CARD_MAX_CARS, CARD_SIZE_NAME, CARD_TIER_INFO, FOUNDER_RENEW_DAYS, FOUNDER_TIERS, type FounderTier } from '@mana/domain';
import {
  Button, IconAlert, IconCheck, IconChevronRight, IconPlus, IconSync, IconWallet, ScreenContainer, colors, showAlert, showToast, spacing, typography,
} from '@mana/ui';
import { NumberPlate } from '../../components/NumberPlate';
import { look } from '../../components/page/look';
import { PageHeader } from '../../components/page/PageHeader';
import { BuyerCard, BuyerSearch, type Buyer } from '../../components/cards/BuyerSection';
import { CardCarSheet } from '../../components/cards/CardCarSheet';
import { CardPaySheet } from '../../components/cards/CardPaySheet';
import { SaleHero } from '../../components/cards/SaleHero';
import type { PayWay } from '../../components/payment/PayButtons';
import { cardCall, carJson, useAllOffers, type CardBuyerView, type CardView, type PickedCar, type SaleQuote } from '../../components/cards/cardApi';
import { api } from '../../api/client';
import { useDirectory } from '../../offline/DirectoryProvider';
import { formatFullDay, formatRupees } from '../../utils/format';
import { vehicleSizeName } from '../../utils/jobs';
import { newId } from '../../utils/id';
import type { RootStackParamList } from '../../navigation/RootNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'SellCard'>;
type Row = PickedCar & { onCard?: { cardId: string | null; label: string } | null };

const phoneOk = (phone: string) => /^[6-9]\d{9}$/.test(phone);

/**
 * Selling a membership card in three taps for a regular: the customer, their cars (the biggest sets
 * the price), and the money. Credit they've saved comes off by itself. The price is always the
 * server's, and nothing is saved until the card is really sold.
 */
export function SellCardScreen({ navigation, route }: Props) {
  const { card, sellTo, renew = false } = route.params;
  const directory = useDirectory();
  const all = useAllOffers();
  /** A founder card's plan is picked here; the one it had last is picked already. */
  const [plan, setPlan] = useState<FounderTier | null>(() => (card.founder && renew ? (FOUNDER_TIERS.find((t) => t === card.tier) ?? null) : null));

  const [buyer, setBuyer] = useState<Buyer | null>(() =>
    sellTo
      ? {
          id: sellTo.customerId ?? null,
          phone: sellTo.phone,
          name: sellTo.name,
          saved: sellTo.customerId ? { name: sellTo.name || null, phone: sellTo.phone || null } : null,
        }
      : null,
  );
  const [known, setKnown] = useState<CardBuyerView | null>(null);
  const [looking, setLooking] = useState(false);
  /** Cars added here, or whose size was corrected here. */
  const [added, setAdded] = useState<PickedCar[]>(sellTo?.cars ?? []);
  const [ticked, setTicked] = useState<string[]>(() => (sellTo?.cars ?? []).map((c) => c.registrationNumber));
  const [sheet, setSheet] = useState<{ edit: PickedCar | null; plate?: string } | null>(null);

  const [quote, setQuote] = useState<SaleQuote | null>(null);
  const [checking, setChecking] = useState(false);
  /** The server's word on it, once it's given a price. */
  const keeps = !!card.founder && (quote?.founder ?? card.founder.keeps);
  const plans = keeps ? (all.founder?.offers ?? []) : all.offers.filter((o) => o.tier !== 'blue');
  const offer = card.founder ? plans.find((o) => o.tier === plan) : all.offers.find((o) => o.tier === card.tier);
  const [problem, setProblem] = useState<{ message: string; retry: boolean } | null>(null);
  /** Bumped to ask the server again: after going back online, or coming back to this page. */
  const [round, setRound] = useState(0);
  /** Washes on the board the customer would rather pay for than take from the card. */
  const [notToday, setNotToday] = useState<string[]>([]);

  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** One id for this sale, so a retry after a lost signal can't sell it twice. */
  const saleId = useRef(newId());
  const sending = useRef(false);

  // Back from another page (a car taken off its old card there): look again.
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (!first.current) setRound((n) => n + 1);
      first.current = false;
    }, []),
  );

  // Typing needs the room: the customer moves to the top, clear of the button.
  const [typing, setTyping] = useState(false);
  const scroller = useRef<ScrollView>(null);
  const customerAt = useRef(0);
  const sheetOpen = useRef(false);
  sheetOpen.current = sheet != null || paying;
  useEffect(() => {
    let wait: ReturnType<typeof setTimeout> | undefined;
    const up = Keyboard.addListener('keyboardDidShow', () => {
      if (sheetOpen.current) return;
      setTyping(true);
      wait = setTimeout(() => scroller.current?.scrollTo({ y: customerAt.current - 6, animated: true }), 90);
    });
    const down = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
    return () => {
      clearTimeout(wait);
      up.remove();
      down.remove();
    };
  }, []);

  // Back by mistake shouldn't lose what was typed.
  const typed = !!buyer && !buyer.id && (!!buyer.name.trim() || !!buyer.phone) && !sellTo;
  const unsaved = useRef(false);
  const sold = useRef(false);
  unsaved.current = !sold.current && (typed || (added.length > 0 && !sellTo));
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (!unsaved.current) return;
        e.preventDefault();
        showAlert('Leave this sale?', 'Nothing is sold yet.', [
          { text: 'Leave', style: 'destructive', onPress: () => navigation.dispatch(e.data.action) },
          { text: 'Stay', style: 'cancel' },
        ]);
      }),
    [navigation],
  );

  // ─── Who it is ─────────────────────────────────────────────────────────────
  const buyerId = buyer?.id ?? null;
  const typedPhone = buyer && !buyer.id && phoneOk(buyer.phone) ? buyer.phone : null;
  const nameRef = useRef('');
  nameRef.current = buyer?.name.trim() ?? '';
  /** The plate they were found by: that's the car they came for. */
  const cameWith = useRef<string | null>(null);
  useEffect(() => {
    if (!buyerId && !typedPhone) {
      setKnown(null);
      setLooking(false);
      return;
    }
    let alive = true;
    setLooking(true);
    void cardCall<{ buyer: CardBuyerView | null }>(
      () => api['member-cards'].buyer.$get({ query: buyerId ? { customerId: buyerId } : { phone: typedPhone! } }),
      'Couldn’t load this customer.',
    ).then((r) => {
      if (!alive) return;
      setLooking(false);
      if (!r.ok) return setProblem({ message: r.message, retry: r.retry });
      const found = r.body.buyer;
      setKnown(found);
      if (!found) return;
      const saved = { name: found.customer.name, phone: found.customer.phone };
      // Read before the saved name takes its place.
      const typed = nameRef.current;
      setBuyer((b) => (b ? { ...b, id: found.customer.id, phone: found.customer.phone ?? b.phone, name: b.rename ? b.name : (found.customer.name ?? b.name), saved } : b));
      // This number is saved under another name: theirs stays unless someone says it's wrong.
      if (!buyerId && typed && saved.name && typed.toLowerCase() !== saved.name.toLowerCase()) {
        showAlert(`Saved as ${saved.name}`, `Change the name to ${typed}?`, [
          { text: 'Change', onPress: () => setBuyer((b) => (b ? { ...b, name: typed, rename: true } : b)) },
          { text: 'Keep', style: 'cancel' },
        ]);
      }
      // One car, or the one they were found by: ticked already.
      const free = found.cars.filter((c) => !c.onCard);
      const pick = free.find((c) => c.registrationNumber === cameWith.current) ?? (free.length === 1 ? free[0] : undefined);
      if (pick && !renew) setTicked((list) => (list.length ? list : [pick.registrationNumber]));
    });
    return () => {
      alive = false;
    };
  }, [buyerId, typedPhone, round, renew]);

  const pickBuyer = (b: Buyer, plate: string | null) => {
    Keyboard.dismiss();
    cameWith.current = plate;
    setProblem(null);
    setBuyer(b);
  };
  const changeBuyer = (b: Buyer) => {
    // The number was the last thing missing: the price and the button come back.
    if (b.phone !== buyer?.phone && phoneOk(b.phone) && b.name.trim()) Keyboard.dismiss();
    setBuyer(b);
  };
  const startAgain = () => {
    cameWith.current = null;
    setBuyer(null);
    setKnown(null);
    setAdded([]);
    setTicked([]);
    setNotToday([]);
    setProblem(null);
  };

  // ─── Their cars ────────────────────────────────────────────────────────────
  const rows = useMemo<Row[]>(() => {
    const mine = (known?.cars ?? []).map((c): Row => {
      const fixed = added.find((a) => a.registrationNumber === c.registrationNumber);
      return fixed?.fixSize ? { ...fixed, onCard: c.onCard } : { registrationNumber: c.registrationNumber, vehicleTypeId: c.vehicleTypeId, vehicleName: c.vehicleName, onCard: c.onCard };
    });
    return [...mine, ...added.filter((a) => !mine.some((m) => m.registrationNumber === a.registrationNumber))];
  }, [known, added]);
  const cars = useMemo(() => rows.filter((r) => ticked.includes(r.registrationNumber)), [rows, ticked]);

  const toggle = (reg: string) => {
    if (ticked.includes(reg)) return setTicked(ticked.filter((x) => x !== reg));
    if (ticked.length >= CARD_MAX_CARS) return showToast(`A card can have ${CARD_MAX_CARS} cars at most.`, 'error');
    setTicked([...ticked, reg]);
  };
  const keepCar = (c: PickedCar) => {
    setSheet(null);
    // Every car, and the place for one more, stay in view above the price.
    setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 450);
    setAdded((list) => [...list.filter((x) => x.registrationNumber !== c.registrationNumber), c]);
    setTicked((list) => (list.includes(c.registrationNumber) ? list : [...list, c.registrationNumber]));
  };
  const openCard = (cardId: string) => navigation.push('MemberCard', { cardId });

  // ─── The price ─────────────────────────────────────────────────────────────
  const givenPhone = buyer && phoneOk(buyer.phone) ? buyer.phone : null;
  const asking = useMemo(
    () => (cars.length && (!card.founder || plan) ? { ...(card.founder && plan ? { plan } : {}), ...(buyerId ? { customerId: buyerId } : {}), ...(givenPhone ? { phone: givenPhone } : {}), cars: cars.map(carJson) } : null),
    [cars, buyerId, givenPhone, card.founder, plan],
  );
  const askKey = JSON.stringify(asking);
  useEffect(() => {
    const json = JSON.parse(askKey) as typeof asking;
    if (!json) {
      setQuote(null);
      setProblem(null);
      setChecking(false);
      return;
    }
    let alive = true;
    setChecking(true);
    void cardCall<SaleQuote>(() => api['member-cards'][':id'].quote.$post({ param: { id: card.id }, json }), 'Couldn’t get the price.').then((r) => {
      if (!alive) return;
      setChecking(false);
      setQuote(r.ok ? r.body : null);
      setProblem(r.ok ? null : { message: r.message, retry: r.retry });
    });
    return () => {
      alive = false;
    };
  }, [askKey, card.id, round]);

  const carProblem = quote?.cars.find((c) => c.problem);
  const setter = quote && cars.length > 1 && new Set(quote.cars.map((c) => c.size)).size > 1 ? quote.cars.find((c) => c.size === quote.size)?.registrationNumber : null;
  const todays = quote?.todayWashes ?? [];
  const running = (known?.running ?? []).filter((o) => o.cardId !== card.id);
  /** A finished card of theirs: filling that one saves giving another. */
  const old = renew ? [] : (known?.renew ?? []).filter((c) => c.id !== card.id);
  const next = card.founder && !plan
    ? 'Pick the plan'
    : !buyer
    ? 'Pick the customer'
    : !phoneOk(buyer.phone)
      ? 'Type the WhatsApp number'
      : !buyer.name.trim()
        ? 'Type the name'
        : !cars.length
          ? 'Pick a car'
          : problem || carProblem
            ? renew ? 'Can’t renew yet' : 'Can’t sell yet'
            : !quote
              ? 'Checking the price'
              : null;
  const canPay = !next && !checking && !looking;

  // It can't be sold any more: the page says why.
  useEffect(() => {
    if (paying && !busy && !checking && next) setPaying(false);
  }, [paying, busy, checking, next]);

  // ─── Selling ───────────────────────────────────────────────────────────────
  const sell = async (way: PayWay, cashAmount: number | null) => {
    if (!quote || !buyer || !canPay || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    const r = await cardCall<{ card: CardView | null; covered: { ok: boolean; message: string | null }[] }>(
      () =>
        api['member-cards'][':id'].sell.$post({
          param: { id: card.id },
          json: {
            id: saleId.current,
            occurredAt: new Date().toISOString(),
            customer: { ...(buyer.id ? { id: buyer.id } : {}), phone: buyer.phone, name: buyer.name.trim(), ...(buyer.rename ? { rename: true } : {}) },
            cars: cars.map(carJson),
            ...(card.founder && plan ? { plan } : {}),
            expectPay: quote.pay,
            expectWashes: quote.washesTotal,
            paymentMethod: way,
            cashAmount,
            coverJobIds: todays.filter((t) => !notToday.includes(t.jobId)).map((t) => t.jobId),
          },
        }),
      renew ? 'Couldn’t renew the card. Try again.' : 'Couldn’t sell the card. Try again.',
    );
    sending.current = false;
    setBusy(false);
    if (!r.ok) {
      setError(r.message);
      // The price or the card changed: show how it stands now. A lost signal just needs another tap.
      if (!r.retry) setRound((n) => n + 1);
      return;
    }
    setPaying(false);
    sold.current = true;
    unsaved.current = false;
    void directory.refresh({ force: true });
    showToast(quote.pay ? `${card.label} ${renew ? 'renewed' : 'sold'} · ${formatRupees(quote.pay)}` : `${card.label} ${renew ? 'renewed' : 'given'}`, 'success');
    const missed = r.body.covered.find((x) => !x.ok);
    if (missed) showAlert(renew ? 'The card is renewed' : 'The card is sold', `It didn’t pay for today’s wash. ${missed.message ?? ''}`.trim());
    navigation.replace('MemberCard', { cardId: card.id });
  };

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <PageHeader title={renew ? `Renew ${card.label}` : 'Sell this card'} onBack={() => navigation.goBack()} />
      <ScrollView ref={scroller} contentContainerStyle={[styles.body, typing && styles.room]} keyboardShouldPersistTaps="handled">
        <SaleHero tier={card.tier} founder={card.founder?.no} name={offer && card.founder ? offer.name : card.name} label={card.label} offer={offer} holder={buyer?.name.trim() || undefined} size={quote?.size ?? null} />

        {card.founder ? (
          <>
            {keeps ? null : (
              <View style={look.notice}>
                <IconAlert size={20} color={colors.amberDeep} />
                <Text style={look.noticeText}>
                  {`More than ${FOUNDER_RENEW_DAYS} days late, so the Founder offer is over. `}
                  <Text style={styles.strong}>This card now gets 12 washes.</Text>
                </Text>
              </View>
            )}
            <Text style={styles.heading}>Plan</Text>
            <View style={styles.plans} accessibilityRole="radiogroup">
              {plans.map((o) => {
                const on = o.tier === plan;
                return (
                  <Pressable
                    key={o.tier}
                    onPress={() => setPlan(FOUNDER_TIERS.find((t) => t === o.tier) ?? null)}
                    disabled={busy}
                    style={({ pressed }) => [styles.plan, on && styles.tileOn, pressed && styles.pressed]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${CARD_TIER_INFO[o.tier].colour}, ${o.washes.map((w) => `${w.count} ${w.name}`).join(' and ')}`}
                  >
                    <Text style={[styles.planName, on && styles.white]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                      {CARD_TIER_INFO[o.tier].colour}
                    </Text>
                    {o.washes.map((w) => (
                      <Text key={w.name} style={[styles.planWash, on && styles.soft]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {`${w.count} ${w.name.replace(/ Wash$/, '')}`}
                      </Text>
                    ))}
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : null}

        <Text style={styles.heading} onLayout={(e) => (customerAt.current = e.nativeEvent.layout.y)}>
          Customer
        </Text>
        {buyer ? (
          <BuyerCard buyer={buyer} looking={looking} onChange={changeBuyer} onClear={renew ? undefined : startAgain} />
        ) : (
          <BuyerSearch
            onPick={pickBuyer}
            onNew={(b, plate) => {
              pickBuyer(b, null);
              if (plate) setSheet({ edit: null, plate });
            }}
          />
        )}
        {old.map((c) => (
          <Pressable key={c.id} onPress={() => openCard(c.id)} style={({ pressed }) => [look.notice, pressed && styles.pressed]} accessibilityRole="button">
            <IconSync size={20} color={colors.amberDeep} />
            <Text style={look.noticeText}>
              <Text style={styles.strong}>{`Renew ${c.label}`}</Text>
              {' instead: they already have this card'}
            </Text>
            <IconChevronRight size={16} color={colors.amberDeep} />
          </Pressable>
        ))}
        {running.map((o) => (
          <Pressable
            key={o.orderId}
            onPress={() => o.cardId && openCard(o.cardId)}
            disabled={!o.cardId}
            style={({ pressed }) => [look.notice, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <IconWallet size={20} color={colors.amberDeep} />
            <Text style={look.noticeText}>
              {`${o.label ?? o.title} still has `}
              <Text style={styles.strong}>{`${o.left} wash${o.left === 1 ? '' : 'es'}`}</Text>
              {`, till ${formatFullDay(o.endsOn)}`}
            </Text>
            {o.cardId ? <IconChevronRight size={16} color={colors.amberDeep} /> : null}
          </Pressable>
        ))}

        {buyer ? (
          <>
            <View style={styles.headLine}>
              <Text style={styles.heading}>Cars</Text>
              {cars.length ? <Text style={look.rowMeta}>{`${cars.length} of ${CARD_MAX_CARS}`}</Text> : null}
            </View>
            <View style={styles.tiles}>
              {rows.map((c) => {
                const on = ticked.includes(c.registrationNumber);
                const info = on ? quote?.cars.find((q) => q.registrationNumber === c.registrationNumber) : undefined;
                const other = info?.onCard ?? c.onCard ?? null;
                const away = !!other && !on;
                const bad = !!info?.problem || (!!other && on);
                const size = info?.size ? CARD_SIZE_NAME[info.size] : vehicleSizeName({ name: c.vehicleName });
                return (
                  <Pressable
                    key={c.registrationNumber}
                    onPress={() => (away ? other.cardId && openCard(other.cardId) : toggle(c.registrationNumber))}
                    style={({ pressed }) => [styles.tile, on && styles.tileOn, away && styles.tileAway, bad && styles.tileBad, pressed && styles.pressed]}
                    accessibilityRole={away ? 'button' : 'checkbox'}
                    accessibilityState={away ? undefined : { checked: on }}
                    accessibilityLabel={`${c.registrationNumber}, ${size}`}
                  >
                    <NumberPlate number={c.registrationNumber} />
                    <Text style={[styles.tileSize, on && !bad && styles.white]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                      {size}
                    </Text>
                    {info?.savedUnder && !c.bought ? <Text style={[styles.tileNote, bad ? styles.tileQuiet : styles.soft]} numberOfLines={1}>{`${info.savedUnder}’s car`}</Text> : null}
                    {info?.leaves ? <Text style={[styles.tileNote, styles.soft]}>{`Comes off ${info.leaves === 'another card' ? 'the other card' : `card ${info.leaves}`}`}</Text> : null}
                    {setter === c.registrationNumber ? <Text style={[styles.tileNote, styles.soft]}>Sets the price</Text> : null}
                    {other ? (
                      <Text style={[styles.tileNote, on ? styles.tileWrong : styles.tileLink]}>{`On ${other.cardId ? `card ${other.label}` : other.label}`}</Text>
                    ) : info?.problem ? (
                      <Text style={[styles.tileNote, styles.tileWrong]}>{info.problem}</Text>
                    ) : on ? (
                      <Pressable onPress={() => setSheet({ edit: c })} hitSlop={10} accessibilityRole="button">
                        <Text style={[styles.tileNote, styles.tileFix]}>Wrong size?</Text>
                      </Pressable>
                    ) : null}
                  </Pressable>
                );
              })}
              {cars.length < CARD_MAX_CARS ? (
                <Pressable onPress={() => setSheet({ edit: null })} style={({ pressed }) => [styles.tile, styles.tileAdd, rows.length % 2 === 0 && styles.tileAddLine, pressed && styles.pressed]} accessibilityRole="button">
                  <IconPlus size={22} color={colors.indigo} />
                  <Text style={styles.tileAddText}>{rows.length ? 'Another car' : 'Add a car'}</Text>
                </Pressable>
              ) : null}
            </View>
          </>
        ) : null}

        {problem ? (
          <View style={styles.trouble}>
            <View style={styles.troubleLine}>
              <IconAlert size={19} color={colors.danger} />
              <Text style={styles.troubleText}>{problem.message}</Text>
            </View>
            {problem.retry ? <Button label="Try again" variant="secondary" loading={checking || looking} onPress={() => { setProblem(null); setRound((n) => n + 1); }} /> : null}
          </View>
        ) : null}

        {!problem && !carProblem
          ? todays.map((t) => {
              const on = !notToday.includes(t.jobId);
              return (
                <Pressable
                  key={t.jobId}
                  onPress={() => setNotToday((list) => (on ? [...list, t.jobId] : list.filter((x) => x !== t.jobId)))}
                  style={({ pressed }) => [look.panel, styles.today, pressed && styles.pressed]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                >
                  <View style={styles.copy}>
                    <Text style={look.rowTitle}>Use it for today’s wash</Text>
                    <Text style={look.rowMeta}>{`${t.registrationNumber} · ${t.wash}`}</Text>
                    <Text style={look.rowMeta}>
                      {on ? `Today’s bill ${formatRupees(t.total)} → ${formatRupees(t.after)}` : `Today’s bill stays ${formatRupees(t.total)}`}
                    </Text>
                  </View>
                  <View style={[styles.box, on && styles.boxOn]}>{on ? <IconCheck size={16} color={colors.white} /> : null}</View>
                </Pressable>
              );
            })
          : null}

        {quote && quote.credit > 0 && !problem && !carProblem ? (
          <View style={look.panel}>
            <Line label={CARD_SIZE_NAME[quote.size]} value={formatRupees(quote.price)} />
            <Line label="Credit from old card" value={`− ${formatRupees(quote.credit)}`} good />
          </View>
        ) : null}
      </ScrollView>
      {typing ? null : <View style={look.footer}>
        <View style={styles.pay}>
          {quote && !next ? (
            <View>
              <Text style={styles.total}>{formatRupees(quote.pay)}</Text>
              <Text style={look.rowMeta}>Till {formatFullDay(quote.endsOn)}</Text>
            </View>
          ) : null}
          <View style={styles.copy}>
            <Button
              label={next ?? (quote!.pay ? 'Take payment' : renew ? 'Renew the card' : 'Give the card')}
              size="lg"
              disabled={!!next}
              loading={!next && (checking || looking || busy)}
              onPress={() => {
                setError(null);
                if (quote?.pay) setPaying(true);
                else void sell('cash', null);
              }}
            />
          </View>
        </View>
        {error && !paying && !problem && !carProblem ? <Text style={styles.badText}>{error}</Text> : null}
      </View>}
      <CardPaySheet
        visible={paying}
        amount={quote?.pay ?? 0}
        who={`${card.label} · ${buyer?.name.trim() ?? ''}`}
        busy={busy}
        checking={!canPay}
        error={error}
        onClose={() => setPaying(false)}
        onPay={(way, cash) => void sell(way, cash)}
      />
      <CardCarSheet
        visible={sheet != null}
        taken={ticked}
        buyerId={buyerId}
        edit={sheet?.edit}
        plate={sheet?.plate}
        onClose={() => setSheet(null)}
        onPicked={keepCar}
      />
    </ScreenContainer>
  );
}

function Line({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={[styles.lineValue, good && styles.good]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12, paddingBottom: spacing.xl },
  room: { paddingBottom: 420 },
  heading: { ...look.section, marginTop: 4 },
  headLine: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingRight: spacing.md + 4 },
  strong: { fontWeight: '800' },
  pressed: { opacity: 0.7 },
  copy: { flex: 1, gap: 4, minWidth: 0 },
  box: { width: 28, height: 28, borderRadius: 9, borderWidth: 2, borderColor: '#C3CDEF', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  boxOn: { borderColor: '#243189', backgroundColor: '#243189' },
  badText: { flexShrink: 1, fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: colors.danger },
  plans: { flexDirection: 'row', gap: 10, paddingHorizontal: spacing.md },
  plan: { flex: 1, minHeight: 92, paddingVertical: 12, paddingHorizontal: 8, alignItems: 'center', borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  planName: { fontSize: 17, lineHeight: 24, fontWeight: '800', color: colors.ink },
  planWash: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.slateDeep },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: spacing.md },
  tile: { flexBasis: '46%', flexGrow: 1, minHeight: 112, padding: 14, gap: 3, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  tileOn: { backgroundColor: '#243189', borderColor: '#243189' },
  tileAway: { backgroundColor: 'transparent' },
  tileBad: { backgroundColor: '#FEF2F2', borderColor: colors.danger },
  tileWrong: { color: colors.danger, fontWeight: '700' },
  tileQuiet: { color: colors.slateDeep },
  tileAdd: { alignItems: 'center', justifyContent: 'center', gap: 6, borderStyle: 'dashed', borderWidth: 1.5, borderColor: '#A9B7EA', backgroundColor: 'transparent' },
  tileAddLine: { minHeight: 62, flexDirection: 'row' },
  tileAddText: { fontSize: 15.5, fontWeight: '700', color: colors.indigo },
  tileSize: { marginTop: 6, fontSize: 16, lineHeight: 22, fontWeight: '800', color: colors.ink },
  tileNote: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  tileLink: { color: colors.indigo },
  tileFix: { color: colors.white, textDecorationLine: 'underline' },
  white: { color: colors.white },
  soft: { color: '#D5DCFF' },
  pay: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  total: { ...typography.heading, fontSize: 25, lineHeight: 31, letterSpacing: -0.5, color: colors.ink },
  trouble: { marginHorizontal: spacing.md, padding: 14, gap: 12, borderRadius: 18, backgroundColor: '#FEF2F2' },
  troubleLine: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  troubleText: { ...typography.body, flex: 1, fontSize: 14.5, lineHeight: 20, fontWeight: '600', color: colors.danger },
  today: { flexDirection: 'row', alignItems: 'center' },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  lineLabel: { ...typography.label, fontSize: 14.5, color: colors.slateDeep, flexShrink: 1 },
  lineValue: { ...typography.bodyStrong, fontSize: 15.5, color: colors.ink },
  good: { color: colors.tealDeep },
});
