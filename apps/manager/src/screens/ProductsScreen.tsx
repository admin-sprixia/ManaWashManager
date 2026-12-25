import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  MIN_REASON_LENGTH,
  PRODUCT_PAYMENT_LABEL,
  productSplit,
  type ProductPaymentMethod,
} from '@mana/domain';
import {
  BottomSheet,
  Button,
  ScreenContainer,
  showToast,
  IconAlert,
  IconBox,
  IconClose,
  IconCloudOff,
  IconSearch,
  IconTrash,
  colors,
  spacing,
  typography,
} from '@mana/ui';
import { look } from '../components/page/look';
import { PageHeader } from '../components/page/PageHeader';
import { api, apiErrorMessage } from '../api/client';
import { NetworkError } from '../api/network';
import { useAuth } from '../api/auth';
import { useSync } from '../offline/SyncProvider';
import { useShop, type StockItemView } from '../offline/ShopProvider';
import { SellSheet } from '../components/products/SellSheet';
import { useProductCart } from '../components/ProductPicker';
import { ProductArt } from '../components/products/ProductArt';
import { ProductCard } from '../components/products/ProductCard';
import { formatDateTime, formatRupees, parseRupees } from '../utils/format';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { Tabs } from '../components/page/Tabs';

type Props = NativeStackScreenProps<RootStackParamList, 'Products'>;

type Range = 'today' | 'week' | 'month';

const RANGES: { key: Range; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: '7 days' },
  { key: 'month', label: 'This month' },
];

const PURPLE = colors.indigoTile;
const PURPLE_PALE = colors.indigoPale;

interface SaleLine {
  id: string;
  itemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  unitCost: number | null;
}

interface Sale {
  id: string;
  total: number;
  paymentMethod: ProductPaymentMethod;
  cashAmount: number;
  upiAmount: number;
  note: string | null;
  soldBy: { id: string; name: string };
  at: string;
  voided: { at: string; by: string; reason: string | null } | null;
  lines: SaleLine[];
  profit: number | null;
  uncostedRevenue: number | null;
  /** Saved on this phone, not synced yet. */
  pending?: boolean;
}

interface Report {
  window: { range: string; label: string };
  summary: {
    count: number;
    pieces: number;
    total: number;
    cash: number;
    upi: number;
    voided: number;
    cost: number | null;
    profit: number | null;
    uncostedRevenue: number | null;
  };
  byItem: { itemId: string; name: string; quantity: number; revenue: number; profit: number | null; uncostedRevenue: number | null }[];
  sales: Sale[];
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/**
 * Products sold at the counter under their own brand names. Anyone picks what the customer
 * takes and how they paid; the pieces come off the shelf and the money is kept apart from wash
 * money (its cash still counts in the drawer). The owner looks back over days, sees the profit
 * and voids a mistaken sale.
 */
export function ProductsScreen({ navigation }: Props) {
  const { isOwner } = useAuth();
  const { online, shopItems, version } = useSync();
  const { refreshStock } = useShop();
  const [tab, setTab] = useState<'sell' | 'sales'>('sell');
  const [query, setQuery] = useState('');
  const [range, setRange] = useState<Range>('today');
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { products, cart, setQty, clear: clearCart, lines: cartLines, total: cartTotal, pieces: cartPieces } = useProductCart();
  const [checkout, setCheckout] = useState(false);
  const [viewing, setViewing] = useState<Sale | null>(null);
  const [pricing, setPricing] = useState<StockItemView | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.products.sales.$get({ query: { range: isOwner ? range : 'today' } });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'Couldn’t load sales.'));
      setReport((await res.json()) as unknown as Report);
      setError(null);
    } catch (e) {
      setError(e instanceof NetworkError ? 'Sales need a connection to load. You can still sell — it syncs later.' : (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [range, isOwner]);

  useFocusEffect(
    useCallback(() => {
      void load();
      void refreshStock();
    }, [load, refreshStock]),
  );

  // Something synced (a sale saved offline reached the server): read again.
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (version > 0) void loadRef.current();
  }, [version]);

  // Sales saved on this phone that haven't reached the server yet.
  const pendingSales = useMemo<Sale[]>(
    () =>
      shopItems.flatMap((i) => {
        if (i.op.kind !== 'product.sale') return [];
        const { payload, meta } = i.op;
        const split = productSplit(meta.total, payload.paymentMethod, payload.cashAmount);
        return [
          {
            id: payload.id,
            total: meta.total,
            paymentMethod: payload.paymentMethod,
            cashAmount: split?.cash ?? 0,
            upiAmount: split?.upi ?? 0,
            note: payload.note ?? null,
            soldBy: { id: i.userId, name: i.userName },
            at: payload.occurredAt,
            voided: null,
            lines: payload.lines.map((l, n) => ({
              id: `${payload.id}-${n}`,
              itemId: l.itemId,
              name: meta.names[l.itemId] ?? 'Product',
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              lineTotal: l.quantity * l.unitPrice,
              unitCost: null,
            })),
            profit: null,
            uncostedRevenue: null,
            pending: true,
          },
        ];
      }),
    [shopItems],
  );

  const serverIds = new Set((report?.sales ?? []).map((s) => s.id));
  const sales = [...pendingSales.filter((s) => !serverIds.has(s.id)), ...(report?.sales ?? [])];

  const summary = report?.summary;
  const showing = isOwner ? range : 'today';
  const found = query.trim().toLowerCase();
  const shown = found ? products.filter((p) => p.name.toLowerCase().includes(found)) : products;

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <PageHeader title="Sell products" onBack={() => navigation.goBack()} foot>
        <Tabs
          night
          items={[
            { key: 'sell', label: 'Sell' },
            { key: 'sales', label: 'Sales' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </PageHeader>

      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void Promise.all([load(), refreshStock()]).finally(() => setRefreshing(false));
            }}
            tintColor={PURPLE}
            colors={[PURPLE]}
          />
        }
      >
        {!online ? (
          <View style={styles.notice}>
            <IconCloudOff size={17} color={colors.amberDeep} />
            <Text style={styles.noticeText}>Offline. Sales save on this phone and go later.</Text>
          </View>
        ) : null}

        {tab === 'sell' ? (
          products.length === 0 ? (
            <View style={styles.emptyCard}>
              <ProductArt name="box" size={84} />
              <Text style={styles.emptyTitle}>No products yet</Text>
              <Text style={styles.emptyBody}>
                {isOwner ? 'In Inventory, edit an item and switch on “Sell to customers”.' : 'The owner adds them in Inventory.'}
              </Text>
              {isOwner ? <Button label="Open Inventory" variant="secondary" onPress={() => navigation.navigate('Inventory')} /> : null}
            </View>
          ) : (
            <>
              {products.length > 6 ? (
                <View style={styles.search}>
                  <IconSearch size={19} color={PURPLE} />
                  <TextInput
                    value={query}
                    onChangeText={setQuery}
                    placeholder="Find a product"
                    placeholderTextColor={colors.slate}
                    style={styles.searchText}
                    autoCorrect={false}
                    accessibilityLabel="Find a product"
                  />
                  {query ? (
                    <Pressable onPress={() => setQuery('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear">
                      <IconClose size={16} color={colors.slateDeep} />
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
              <View style={styles.grid}>
                {shown.map((item) => (
                  <ProductCard
                    key={item.id}
                    item={item}
                    quantity={cart[item.id] ?? 0}
                    onQty={(q) => setQty(item, q)}
                    onSetPrice={isOwner ? () => setPricing(item) : undefined}
                  />
                ))}
              </View>
              {!shown.length ? <Text style={styles.emptyLine}>No product found</Text> : null}
            </>
          )
        ) : (
          <>
            {isOwner ? (
              <Tabs
                inset
                items={RANGES}
                value={range}
                onChange={(next) => {
                  if (next === range) return;
                  setRange(next);
                  setReport(null);
                  setLoading(true);
                }}
              />
            ) : null}

            {error ? (
              <View style={styles.notice}>
                <IconAlert size={17} color={colors.amberDeep} />
                <Text style={styles.noticeText}>{error}</Text>
              </View>
            ) : null}
            {loading && !report ? <ActivityIndicator style={styles.loader} color={PURPLE} /> : null}

            {summary ? (
              <View style={styles.money}>
                <Text style={styles.moneyLabel}>{showing === 'today' ? 'Sold today' : showing === 'week' ? 'Sold in 7 days' : 'Sold this month'}</Text>
                <Text style={styles.moneyBig} numberOfLines={1} adjustsFontSizeToFit>
                  {isOwner ? formatRupees(summary.total) : plural(summary.pieces, 'piece')}
                </Text>
                {isOwner && summary.count > 0 ? (
                  <View style={styles.split}>
                    <Fact label="Cash" value={formatRupees(summary.cash)} />
                    <Fact label="UPI" value={formatRupees(summary.upi)} />
                    <Fact label="Pieces" value={String(summary.pieces)} />
                    {summary.profit != null ? <Fact label="Profit" value={formatRupees(summary.profit)} good /> : null}
                  </View>
                ) : null}
                {isOwner && summary.uncostedRevenue ? (
                  <Text style={styles.moneyNote}>{formatRupees(summary.uncostedRevenue)} is from products with no cost set.</Text>
                ) : null}
              </View>
            ) : null}

            {isOwner && report && report.byItem.length > 0 ? (
              <>
                <Text style={styles.sectionTitle}>What sold</Text>
                <View style={styles.band}>
                  {report.byItem.map((b, i) => (
                    <View key={b.itemId} style={[look.row, i > 0 && look.dividerTop]}>
                      <View style={styles.thumb}>
                        <ProductArt name={b.name} size={38} />
                      </View>
                      <View style={styles.flex}>
                        <Text style={look.rowTitle} numberOfLines={1}>
                          {b.name}
                        </Text>
                        <Text style={look.rowMeta}>
                          {plural(b.quantity, 'piece')}
                          {b.profit != null && b.revenue > (b.uncostedRevenue ?? 0)
                            ? ` · profit ${formatRupees(b.profit)}`
                            : b.uncostedRevenue
                              ? ' · no cost set'
                              : ''}
                        </Text>
                      </View>
                      <Text style={styles.saleTotal}>{formatRupees(b.revenue)}</Text>
                    </View>
                  ))}
                </View>
              </>
            ) : null}

            {sales.length > 0 ? (
              <>
                <Text style={styles.sectionTitle}>Bills</Text>
                <View style={styles.band}>
                  {sales.map((s, i) => (
                    <Pressable
                      key={s.id}
                      onPress={() => setViewing(s)}
                      android_ripple={{ color: PURPLE_PALE }}
                      style={[look.row, i > 0 && look.dividerTop]}
                      accessibilityRole="button"
                    >
                      <View style={styles.flex}>
                        <Text style={[look.rowTitle, s.voided && styles.strike]} numberOfLines={2}>
                          {s.lines.map((l) => (l.quantity > 1 ? `${l.quantity} × ${l.name}` : l.name)).join(', ')}
                        </Text>
                        <Text style={look.rowMeta} numberOfLines={1}>
                          {s.pending ? 'Not sent yet · ' : ''}
                          {s.soldBy.name} · {formatDateTime(s.at)}
                        </Text>
                      </View>
                      <View style={styles.alignEnd}>
                        <Text style={[styles.saleTotal, s.voided && styles.strike]}>{formatRupees(s.total)}</Text>
                        <Text style={[look.rowMeta, s.voided && styles.voidWord]}>{s.voided ? 'Voided' : PRODUCT_PAYMENT_LABEL[s.paymentMethod]}</Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : !loading && !error ? (
              <Text style={styles.emptyLine}>Nothing sold {showing === 'today' ? 'today' : 'in this time'} yet</Text>
            ) : null}
            {summary && summary.voided > 0 && isOwner ? (
              <Text style={styles.emptyLine}>{plural(summary.voided, 'voided bill')} not counted</Text>
            ) : null}
          </>
        )}
      </ScrollView>

      {tab === 'sell' && cartPieces > 0 ? (
        <View style={[look.footer, styles.cart]}>
          <View style={styles.flex}>
            <Text style={styles.cartTotal} numberOfLines={1} adjustsFontSizeToFit>
              {formatRupees(cartTotal)}
            </Text>
            <Pressable onPress={clearCart} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear the bill">
              <Text style={styles.cartCount}>
                {plural(cartPieces, 'piece')} · <Text style={styles.clear}>Clear</Text>
              </Text>
            </Pressable>
          </View>
          <View style={styles.cartButton}>
            <Button label="Take payment" size="lg" onPress={() => setCheckout(true)} />
          </View>
        </View>
      ) : null}

      <SellSheet
        visible={checkout}
        lines={cartLines}
        total={cartTotal}
        onClose={() => setCheckout(false)}
        onDone={() => {
          setCheckout(false);
          clearCart();
          void load();
          void refreshStock();
        }}
      />

      <PriceSheet
        item={pricing}
        onClose={() => setPricing(null)}
        onSaved={() => {
          setPricing(null);
          void refreshStock();
        }}
      />

      <SaleSheet
        sale={viewing}
        isOwner={isOwner}
        onClose={() => setViewing(null)}
        onVoided={() => {
          setViewing(null);
          void load();
          void refreshStock();
        }}
      />
    </ScreenContainer>
  );
}

function Fact({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <View style={styles.fact}>
      <Text style={[styles.factValue, good && styles.good]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={look.rowMeta}>{label}</Text>
    </View>
  );
}


/** Owner: the selling price of one piece and what it cost, right from the sell list. */
function PriceSheet({
  item,
  onClose,
  onSaved,
}: {
  item: StockItemView | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [priceText, setPriceText] = useState('');
  const [costText, setCostText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setPriceText(item.salePrice != null ? String(item.salePrice / 100) : '');
    setCostText(item.costPrice != null ? String(item.costPrice / 100) : '');
    setSaving(false);
    setError(null);
  }, [item]);

  if (!item) return <BottomSheet visible={false} onClose={onClose} title="" />;

  const price = parseRupees(priceText);
  const cost = parseRupees(costText);
  const priceOk = price != null && !Number.isNaN(price);
  const costOk = cost == null || !Number.isNaN(cost);
  const valid = priceOk && costOk;
  const margin = priceOk && cost != null && !Number.isNaN(cost) ? price - cost : null;

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.stock[':id'].$patch({
        param: { id: item.id },
        json: { forSale: true, salePrice: price, costPrice: cost ?? null },
      });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'Couldn’t save the price.'));
      showToast(`${item.name}: ${formatRupees(price)}`);
      onSaved();
    } catch (e) {
      setError(e instanceof NetworkError ? 'Setting a price needs a connection.' : (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={item.salePrice == null ? 'Set the price' : 'Change the price'}
      subtitle={item.name}
      dismissable={!saving}
      footer={
        <Button
          label={valid ? `Save · ${formatRupees(price)}` : 'Enter the selling price'}
          size="lg"
          onPress={() => void save()}
          disabled={!valid}
          loading={saving}
        />
      }
    >
      <View style={styles.fieldBlock}>
        <Text style={styles.fieldLabel}>Selling price for one piece (₹)</Text>
        <TextInput
          style={[styles.textInput, styles.bigInput, priceText.trim() !== '' && !priceOk && styles.inputBad]}
          value={priceText}
          onChangeText={(t) => setPriceText(t.replace(/[^0-9.]/g, ''))}
          placeholder="0"
          placeholderTextColor={colors.slate}
          keyboardType="decimal-pad"
          maxLength={8}
          autoFocus
        />
        <Text style={styles.fieldHint}>What the customer pays. Bills already made keep their old price.</Text>
      </View>
      <View style={styles.fieldBlock}>
        <Text style={styles.fieldLabel}>What one piece cost you (₹, optional)</Text>
        <TextInput
          style={[styles.textInput, !costOk && styles.inputBad]}
          value={costText}
          onChangeText={(t) => setCostText(t.replace(/[^0-9.]/g, ''))}
          placeholder="For the profit"
          placeholderTextColor={colors.slate}
          keyboardType="decimal-pad"
          maxLength={8}
        />
        <Text style={styles.fieldHint}>
          {margin != null ? `${margin >= 0 ? 'Profit' : 'Loss'} ${formatRupees(Math.abs(margin))} a piece · only you see this` : 'Only you see this.'}
        </Text>
      </View>
      {error ? (
        <View style={styles.errorRow}>
          <IconAlert size={15} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
    </BottomSheet>
  );
}

/** One sale: what was sold, how it was paid, and (owner) the profit and Void. */
function SaleSheet({
  sale,
  isOwner,
  onClose,
  onVoided,
}: {
  sale: Sale | null;
  isOwner: boolean;
  onClose: () => void;
  onVoided: () => void;
}) {
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setVoiding(false);
    setReason('');
    setSaving(false);
    setError(null);
  }, [sale]);

  if (!sale) return <BottomSheet visible={false} onClose={onClose} title="" />;
  const canVoid = isOwner && !sale.voided && !sale.pending;
  const reasonOk = reason.trim().length >= MIN_REASON_LENGTH;

  const doVoid = async () => {
    if (!reasonOk) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.products.sales[':id'].void.$post({ param: { id: sale.id }, json: { reason: reason.trim() } });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'Couldn’t void the sale.'));
      showToast('Sale voided · pieces back on the shelf');
      onVoided();
    } catch (e) {
      setError(e instanceof NetworkError ? 'Voiding needs a connection.' : (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={sale.voided ? 'Voided sale' : 'Product sale'}
      subtitle={`${sale.soldBy.name} · ${formatDateTime(sale.at)}${sale.pending ? ' · not synced yet' : ''}`}
      dismissable={!saving}
      footer={
        canVoid ? (
          voiding ? (
            <Button
              label={reasonOk ? 'Void this sale' : 'Write a reason'}
              variant="danger"
              size="lg"
              onPress={() => void doVoid()}
              disabled={!reasonOk}
              loading={saving}
            />
          ) : (
            <Button
              label="Void sale"
              variant="secondary"
              size="lg"
              icon={<IconTrash size={16} color={colors.danger} />}
              onPress={() => setVoiding(true)}
            />
          )
        ) : undefined
      }
    >
      <View style={styles.billCard}>
        {sale.lines.map((l) => (
          <View key={l.id} style={styles.billRow}>
            <View style={styles.flex}>
              <Text style={[styles.billName, sale.voided && styles.strike]} numberOfLines={2}>
                {l.quantity} × {l.name}
              </Text>
              <Text style={styles.billSub}>
                {formatRupees(l.unitPrice)} each
                {isOwner && l.unitCost != null ? ` · cost ${formatRupees(l.unitCost)}` : ''}
              </Text>
            </View>
            <Text style={[styles.billAmount, sale.voided && styles.strike]}>{formatRupees(l.lineTotal)}</Text>
          </View>
        ))}
        <View style={[styles.billRow, styles.billTotalRow]}>
          <Text style={styles.billTotalLabel}>{PRODUCT_PAYMENT_LABEL[sale.paymentMethod]}</Text>
          <Text style={[styles.billTotal, sale.voided && styles.strike]}>{formatRupees(sale.total)}</Text>
        </View>
        {sale.paymentMethod === 'split' ? (
          <Text style={styles.billSub}>
            {formatRupees(sale.cashAmount)} cash · {formatRupees(sale.upiAmount)} UPI
          </Text>
        ) : null}
      </View>

      {isOwner && sale.profit != null && !sale.voided ? (
        <View style={styles.profitBand}>
          <IconBox size={15} color={colors.tealDeep} />
          <Text style={styles.profitText}>
            {sale.total - (sale.uncostedRevenue ?? 0) > 0
              ? `Profit ${formatRupees(sale.profit)}`
              : 'No cost set for these products'}
            {sale.uncostedRevenue && sale.total - sale.uncostedRevenue > 0
              ? ` · ${formatRupees(sale.uncostedRevenue)} has no cost set`
              : ''}
          </Text>
        </View>
      ) : null}

      {sale.note ? <Text style={styles.noteText}>“{sale.note}”</Text> : null}

      {sale.voided ? (
        <View style={styles.voidBand}>
          <IconTrash size={14} color={colors.danger} />
          <Text style={styles.voidText}>
            Voided by {sale.voided.by} · {formatDateTime(sale.voided.at)}
            {sale.voided.reason ? ` — “${sale.voided.reason}”` : ''}
          </Text>
        </View>
      ) : null}

      {voiding ? (
        <View style={styles.fieldBlock}>
          <Text style={styles.fieldLabel}>Why void it?</Text>
          <TextInput
            style={styles.textInput}
            value={reason}
            onChangeText={setReason}
            placeholder="Customer returned it / entered by mistake"
            placeholderTextColor={colors.slate}
            maxLength={200}
            autoFocus
          />
          <Text style={styles.fieldHint}>The pieces go back on the shelf and the money comes off today’s totals.</Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.errorRow}>
          <IconAlert size={15} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
    </BottomSheet>
  );
}


const styles = StyleSheet.create({
  flex: { flex: 1 },
  alignEnd: { alignItems: 'flex-end', gap: 4 },
  scroll: { paddingBottom: spacing.xl, gap: 12 },
  loader: { marginTop: spacing.lg },
  strike: { textDecorationLine: 'line-through', color: colors.slate },

  notice: look.notice,
  noticeText: look.noticeText,

  sectionTitle: look.section,
  band: look.card,
  bigInput: { height: 56, fontSize: 22, fontWeight: '800' },

  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 50,
    marginHorizontal: spacing.md,
    paddingHorizontal: 15,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  searchText: { flex: 1, padding: 0, fontSize: 16, color: colors.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: spacing.md },
  thumb: { width: 50, height: 50, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF1FF' },
  money: { ...look.panel, gap: 2, paddingVertical: 18 },
  moneyLabel: { ...typography.body, fontSize: 15, color: colors.slateDeep },
  moneyBig: { fontSize: 40, lineHeight: 48, fontWeight: '800', letterSpacing: -1.1, color: colors.ink },
  moneyNote: { ...typography.body, fontSize: 13.5, color: colors.slateDeep, marginTop: 6 },
  split: { flexDirection: 'row', gap: 8, marginTop: 10, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border },
  fact: { flex: 1, gap: 1 },
  factValue: { fontSize: 17, fontWeight: '800', letterSpacing: -0.3, color: colors.ink },
  good: { color: colors.tealDeep },
  saleTotal: { ...typography.bodyStrong, fontSize: 16, fontWeight: '800', color: colors.ink },
  voidWord: { color: colors.danger, fontWeight: '700' },

  emptyCard: look.emptyCard,
  emptyTitle: look.emptyTitle,
  emptyBody: look.emptyBody,
  emptyLine: { ...typography.caption, fontSize: 13, color: colors.slate, textAlign: 'center', marginHorizontal: spacing.md, letterSpacing: 0 },

  cart: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  cartTotal: { fontSize: 27, lineHeight: 33, fontWeight: '800', letterSpacing: -0.7, color: colors.ink },
  cartCount: { ...typography.body, fontSize: 14, color: colors.slateDeep },
  clear: { fontWeight: '700', color: PURPLE },
  cartButton: { flex: 1.35 },

  // Sheets
  billCard: { backgroundColor: colors.surface, borderRadius: 16, padding: spacing.md, gap: spacing.sm },
  billRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, justifyContent: 'space-between' },
  billName: { ...typography.body, flexShrink: 1, fontSize: 14, fontWeight: '600', color: colors.ink },
  billSub: { ...typography.caption, fontSize: 12, color: colors.slate, letterSpacing: 0 },
  billAmount: { ...typography.body, fontSize: 14, fontWeight: '700', color: colors.ink },
  billTotalRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.sm },
  billTotalLabel: { ...typography.label, fontWeight: '800', color: colors.slateDeep },
  billTotal: { ...typography.body, fontSize: 20, fontWeight: '800', color: colors.ink },
  fieldBlock: { gap: 6 },
  fieldLabel: { ...typography.caption, fontSize: 13, color: colors.slateDeep, fontWeight: '700', letterSpacing: 0 },
  fieldHint: { ...typography.caption, fontSize: 12, color: colors.slate, letterSpacing: 0 },
  textInput: {
    ...typography.body,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    height: 48,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  inputBad: { borderColor: colors.danger },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  errorText: { ...typography.caption, flex: 1, fontSize: 13, color: colors.danger, letterSpacing: 0 },
  profitBand: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm + 2, borderRadius: 14, backgroundColor: colors.tealPale },
  profitText: { ...typography.caption, flex: 1, fontSize: 13, fontWeight: '700', color: colors.tealDeep, letterSpacing: 0 },
  voidBand: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm + 2, borderRadius: 14, backgroundColor: '#FEE2E2' },
  voidText: { ...typography.caption, flex: 1, fontSize: 12.5, color: colors.danger, letterSpacing: 0 },
  noteText: { ...typography.body, fontSize: 13.5, color: colors.slateDeep, fontStyle: 'italic' },
});
