import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CARD_SIZE_NAME } from '@mana/domain';
import {
  IconCalendar,
  IconChevronRight,
  IconClose,
  IconSearch,
  Notice,
  ScreenContainer,
  colors,
  spacing,
  typography,
  vehicleSizeKey,
} from '@mana/ui';
import { look } from '../../components/page/look';
import { PageHeader } from '../../components/page/PageHeader';
import { PageHero } from '../../components/page/PageHero';
import { CardChip, CardFace, CardStatePill, washesLine } from '../../components/cards/CardFace';
import { cardCall, useAllOffers, type CardHit, type CardOffer, type CardReport, type FounderOffers } from '../../components/cards/cardApi';
import { ExtendSheet } from '../../components/cards/OwnerCardSheets';
import { ScanStage } from '../../components/cards/ScanStage';
import { SCAN_FAILED, scanCard } from '../../components/cards/cardScanner';
import { api } from '../../api/client';
import { useAuth } from '../../api/auth';
import { formatFullDay, formatRupees } from '../../utils/format';
import type { RootStackParamList } from '../../navigation/RootNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'MemberCards'>;

/**
 * Membership cards at the counter: scan one (or type its number, a phone, a name or a plate) to
 * use, sell or look after it. Opened with `sellTo`, the next new card goes to that customer.
 */
export function MemberCardsScreen({ navigation, route }: Props) {
  const { isOwner } = useAuth();
  const { offers, founder } = useAllOffers();
  const sellTo = route.params?.sellTo;
  const [query, setQuery] = useState('');
  const [cards, setCards] = useState<CardHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const asked = useRef(0);
  // Come back here for another customer: what was searched before is done with.
  useEffect(() => {
    if (sellTo) setQuery('');
  }, [sellTo]);

  const load = useCallback(async (q: string) => {
    const mine = ++asked.current;
    const r = await cardCall<{ cards: CardHit[] }>(
      () => api['member-cards'].search.$get({ query: { q } }),
      'Couldn’t load the cards.',
    );
    if (mine !== asked.current) return;
    if (r.ok) setCards(r.body.cards);
    setError(r.ok ? null : r.message);
  }, []);
  const queryRef = useRef(query);
  queryRef.current = query;
  useFocusEffect(useCallback(() => void load(queryRef.current.trim()), [load]));
  useEffect(() => {
    const timer = setTimeout(() => void load(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query, load]);

  const open = useCallback(
    (cardId: string) => navigation.navigate('MemberCard', { cardId, ...(sellTo ? { sellTo } : {}) }),
    [navigation, sellTo],
  );

  const scan = useCallback(async () => {
    setError(null);
    let ref: string | null;
    try {
      ref = await scanCard();
    } catch {
      return setError(SCAN_FAILED);
    }
    if (!ref) return;
    setBusy(true);
    const found = ref;
    const r = await cardCall<{ cardId: string }>(
      () => api['member-cards'].find.$get({ query: { ref: found.slice(0, 200) } }),
      'Couldn’t find the card.',
    );
    setBusy(false);
    if (r.ok) open(r.body.cardId);
    else setError(r.message);
  }, [open]);

  // Opened from the board's Card button: straight to the scanner.
  const scanned = useRef(false);
  useEffect(() => {
    if (!route.params?.scan || scanned.current) return;
    scanned.current = true;
    void scan();
  }, [route.params?.scan, scan]);

  // The owner sees the cards that end soon, to tell those customers.
  const [ending, setEnding] = useState<CardReport['endingSoon']>([]);
  const [extending, setExtending] = useState(false);
  const loadEnding = useCallback(async () => {
    if (!isOwner) return;
    const r = await cardCall<CardReport>(() => api['member-cards'].report.$get({ query: { range: 'today' } }), '');
    if (r.ok) setEnding(r.body.endingSoon);
  }, [isOwner]);
  useFocusEffect(useCallback(() => void loadEnding(), [loadEnding]));

  const looking = query.trim().length > 0;
  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <PageHeader title="Membership cards" onBack={() => navigation.goBack()} />
      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <PageHero art>
          <ScanStage busy={busy} onPress={() => void scan()} />
          <View style={styles.search}>
            <IconSearch size={19} color="#B4C2FF" />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Card, mobile, name or car number"
              placeholderTextColor="#B4C2FF"
              style={styles.searchText}
              autoCorrect={false}
              accessibilityLabel="Find a card"
            />
            {looking ? (
              <Pressable
                onPress={() => setQuery('')}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Clear"
              >
                <IconClose size={16} color={colors.white} />
              </Pressable>
            ) : null}
          </View>
        </PageHero>
        {sellTo || error ? (
          <View style={styles.pad}>
            {sellTo ? (
              <Notice title={`New card for ${sellTo.name || 'this customer'}`}>Take a new card from the box and scan it.</Notice>
            ) : null}
            {error ? <Notice tone="danger">{error}</Notice> : null}
          </View>
        ) : null}

        {offers.length && !looking ? <Offers offers={offers} founder={founder} first={sellTo?.cars[0]?.vehicleName ?? sellTo?.priceFor} /> : null}

        {ending.length && !looking ? (
          <>
            <Text style={styles.heading}>Ending soon</Text>
            <View style={look.card}>
              {ending.map((c, i) => (
                <Pressable
                  key={c.cardId}
                  onPress={() => open(c.cardId)}
                  style={({ pressed }) => [look.row, i > 0 && look.dividerTop, pressed && styles.pressed]}
                  accessibilityRole="button"
                >
                  <View style={styles.copy}>
                    <Text style={look.rowTitle} numberOfLines={1}>
                      {c.name || c.phone || c.label}
                    </Text>
                    <Text style={look.rowMeta}>
                      {c.label} · {c.renewBy ? 'renew by' : 'ends'} {formatFullDay(c.endsOn)}
                    </Text>
                  </View>
                  {c.renewBy ? (
                    <IconChevronRight size={16} color={colors.slate} />
                  ) : (
                    <View style={styles.left}>
                      <Text style={styles.leftBig}>{c.washesLeft}</Text>
                      <Text style={look.rowMeta}>left</Text>
                    </View>
                  )}
                </Pressable>
              ))}
            </View>
          </>
        ) : null}

        {cards == null && !error ? <ActivityIndicator color={colors.indigo} style={styles.loader} /> : null}
        {cards?.length ? (
          <>
            <Text style={styles.heading}>{looking ? 'Found' : 'Sold cards'}</Text>
            <View style={look.card}>
              {cards.map((c, i) => (
                <Pressable
                  key={c.id}
                  onPress={() => open(c.id)}
                  style={({ pressed }) => [look.row, i > 0 && look.dividerTop, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`${c.label}, ${c.customer?.name ?? 'not sold'}`}
                >
                  <CardChip tier={c.tier} founder={!!c.founderNo} />
                  <View style={styles.copy}>
                    <Text style={look.rowTitle} numberOfLines={1}>
                      {c.customer ? c.customer.name || c.customer.phone : c.name}
                    </Text>
                    <Text style={look.rowMeta} numberOfLines={1}>
                      {[c.label, ...c.cars].join(' · ')}
                    </Text>
                    {c.washesTotal != null && c.state === 'running' ? (
                      <Text style={look.rowMeta}>Till {formatFullDay(c.endsOn!)}</Text>
                    ) : null}
                  </View>
                  {c.state === 'running' ? (
                    <View style={styles.left}>
                      <Text style={styles.leftBig}>{c.washesLeft}</Text>
                      <Text style={look.rowMeta}>left</Text>
                    </View>
                  ) : (
                    <CardStatePill state={c.state} />
                  )}
                </Pressable>
              ))}
            </View>
          </>
        ) : cards && (looking || offers.length) ? (
          <Text style={styles.none}>{looking ? 'No card found. Check the number.' : 'No cards sold yet'}</Text>
        ) : null}

        {isOwner && cards?.some((c) => c.state === 'running') && !looking ? (
          <View style={look.card}>
            <Pressable
              onPress={() => setExtending(true)}
              style={({ pressed }) => [look.row, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <IconCalendar size={20} color={colors.indigoTile} />
              <View style={styles.copy}>
                <Text style={look.rowTitle}>Shop was closed?</Text>
                <Text style={look.rowMeta}>Give every running card extra days</Text>
              </View>
              <IconChevronRight size={16} color={colors.slate} />
            </Pressable>
          </View>
        ) : null}

        {!offers.length && isOwner && cards && !cards.length && !looking ? (
          <View style={styles.pad}>
            <Notice tone="warning" title="Cards aren’t set up here yet">
              The four card plans and their prices have to be added to this branch first.
            </Notice>
          </View>
        ) : null}
      </ScrollView>
      <ExtendSheet
        visible={extending}
        onClose={() => setExtending(false)}
        onDone={() => {
          void load(queryRef.current.trim());
          void loadEnding();
        }}
      />
    </ScreenContainer>
  );
}

const SIZES = [
  { key: 'S', picture: 'small', label: 'Hatchback' },
  { key: 'M', picture: 'mid', label: 'Sedan' },
  { key: 'L', picture: 'large', label: 'SUV' },
] as const;

/** The cards on offer, to swipe through and show a customer: pick their car's size for the price. */
function Offers({ offers: usual, founder, first }: { offers: readonly CardOffer[]; founder: FounderOffers | null; first?: string }) {
  // The founder cards come first while there are any left.
  const founders = founder?.left ? founder.offers : [];
  const offers = [...founders, ...usual];
  const { width } = useWindowDimensions();
  const [at, setAt] = useState(0);
  const [size, setSize] = useState<(typeof SIZES)[number]['key']>(() => {
    const key = first ? vehicleSizeKey({ name: first }) : null;
    return SIZES.find((x) => x.picture === key)?.key ?? 'S';
  });
  const cardWidth = width - spacing.md * 2 - 26;
  const step = cardWidth + 12;
  const offer = offers[Math.min(at, offers.length - 1)]!;
  const price = offer.prices.find((p) => p.size === size);
  const saves = price ? price.listTotal - price.price : 0;
  return (
    <View style={styles.offers}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={step}
        decelerationRate="fast"
        contentContainerStyle={styles.wallet}
        scrollEventThrottle={32}
        onScroll={(e) => {
          const next = Math.max(0, Math.min(offers.length - 1, Math.round(e.nativeEvent.contentOffset.x / step)));
          if (next !== at) setAt(next);
        }}
      >
        {offers.map((o, i) => (
          <CardFace key={o.name} tier={o.tier} founder={i < founders.length || null} name={o.name} detail={washesLine(o)} width={cardWidth} />
        ))}
      </ScrollView>
      <View style={styles.pages}>
        {offers.map((o, i) => (
          <View key={o.name} style={[styles.page, i === at && styles.pageOn]} />
        ))}
      </View>
      <View style={styles.sizes} accessibilityRole="radiogroup">
        {SIZES.map((x) => {
          const on = x.key === size;
          return (
            <Pressable
              key={x.key}
              onPress={() => setSize(x.key)}
              style={[styles.size, on && styles.sizeOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={CARD_SIZE_NAME[x.key]}
            >
              <Text style={[styles.sizeText, on && styles.sizeTextOn]}>{x.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {price ? (
        <View style={styles.price}>
          <View style={styles.copy}>
            <Text style={styles.priceName}>{at < founders.length ? `${offer.name} · ${founder!.left} left` : offer.name}</Text>
            <Text style={styles.amount}>{formatRupees(price.price)}</Text>
          </View>
          {saves > 0 ? (
            <View style={styles.saves}>
              <Text style={styles.savesText}>Saves {formatRupees(saves)}</Text>
              <Text style={styles.was}>{formatRupees(price.listTotal)}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: spacing.md, gap: spacing.sm + 4 },
  body: { gap: 14, paddingBottom: spacing.xl },
  loader: { marginVertical: spacing.lg },
  pressed: { backgroundColor: colors.surface },
  copy: { flex: 1, minWidth: 0 },
  left: { alignItems: 'center', minWidth: 38 },
  leftBig: { fontSize: 25, lineHeight: 29, fontWeight: '800', letterSpacing: -0.5, color: colors.indigoTile },
  none: {
    ...typography.body,
    fontSize: 15,
    color: colors.slateDeep,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  heading: { ...look.section, marginTop: 6 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 54,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: 'rgba(155,174,245,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(155,174,245,0.22)',
  },
  searchText: { flex: 1, padding: 0, fontSize: 16, color: colors.white },

  offers: { gap: 14 },
  wallet: { gap: 12, paddingHorizontal: spacing.md, paddingVertical: 6 },
  pages: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  page: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.indigoMist },
  pageOn: { width: 22, backgroundColor: colors.indigoTile },
  sizes: { flexDirection: 'row', gap: 10, paddingHorizontal: spacing.md },
  size: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
    paddingVertical: 11,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  sizeOn: { borderColor: '#243189', backgroundColor: '#243189' },
  sizeText: { fontSize: 14, fontWeight: '700', color: colors.slateDeep },
  sizeTextOn: { color: colors.white },
  price: { ...look.panel, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18 },
  priceName: { ...typography.body, fontSize: 15, color: colors.slateDeep },
  amount: { fontSize: 34, lineHeight: 41, fontWeight: '800', letterSpacing: -0.9, color: colors.ink },
  saves: { alignItems: 'flex-end', gap: 3 },
  savesText: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 11,
    overflow: 'hidden',
    fontSize: 15,
    fontWeight: '800',
    color: colors.tealDeep,
    backgroundColor: colors.tealPale,
  },
  was: { fontSize: 14, color: colors.slateDeep, textDecorationLine: 'line-through' },
});
