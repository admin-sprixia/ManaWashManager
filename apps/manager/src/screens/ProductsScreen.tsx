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
import LinearGradient from 'react-native-linear-gradient';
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
  ScreenHeader,
  showToast,
  IconAlert,
  IconBox,
  IconCloudOff,
  IconEdit,
  IconMinus,
  IconPlus,
  IconTag,
  IconTrash,
  colors,
  radius,
  shadow,
  spacing,
  typography,
} from '@mana/ui';
import { api, apiErrorMessage } from '../api/client';
import { NetworkError } from '../api/network';
import { useAuth } from '../api/auth';
import { useSync } from '../offline/SyncProvider';
import { useShop, type StockItemView } from '../offline/ShopProvider';
import { newId } from '../utils/id';
import { formatDateTime, formatRupees, parseRupees } from '../utils/format';
import type { RootStackParamList } from '../navigation/RootNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'Products'>;

type Range = 'today' | 'week' | 'month';

const RANGES: { key: Range; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: '7 days' },
  { key: 'month', label: 'This month' },
];

const PURPLE = '#7C3AED';
const PURPLE_DEEP = '#5B21B6';
const PURPLE_PALE = '#F3EEFF';
const HERO = ['#7C3AED', '#5B21B6', '#2E1065'];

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

/** Whole pieces the books say are on the shelf. */
function piecesLeft(item: StockItemView): number {
  return Math.max(0, Math.floor(item.balance + 1e-6));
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
  const { stock, refreshStock } = useShop();
  const [range, setRange] = useState<Range>('today');
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [checkout, setCheckout] = useState(false);
  const [viewing, setViewing] = useState<Sale | null>(null);
  const [pricing, setPricing] = useState<StockItemView | null>(null);

  const products = useMemo(
    () =>
      stock
        .filter((s) => s.forSale)
        .sort((a, b) => Number(a.salePrice == null) - Number(b.salePrice == null) || a.name.localeCompare(b.name)),
    [stock],
  );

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

  const cartLines = products
    .filter((p) => (cart[p.id] ?? 0) > 0 && p.salePrice != null)
    .map((p) => ({ item: p, quantity: cart[p.id]!, price: p.salePrice! }));
  const cartTotal = cartLines.reduce((n, l) => n + l.quantity * l.price, 0);
  const cartPieces = cartLines.reduce((n, l) => n + l.quantity, 0);

  const setQty = (item: StockItemView, next: number) => {
    const max = piecesLeft(item);
    const q = Math.max(0, Math.min(max, next));
    setCart((c) => {
      const out = { ...c };
      if (q === 0) delete out[item.id];
      else out[item.id] = q;
      return out;
    });
  };

  // Drop anything the shelf no longer holds (sold on another phone, a count).
  useEffect(() => {
    setCart((c) => {
      let changed = false;
      const out: Record<string, number> = {};
      for (const [id, q] of Object.entries(c)) {
        const item = products.find((p) => p.id === id);
        const max = item && item.salePrice != null ? piecesLeft(item) : 0;
        const keep = Math.min(q, max);
        if (keep !== q) changed = true;
        if (keep > 0) out[id] = keep;
      }
      return changed ? out : c;
    });
  }, [products]);

  const summary = report?.summary;
  const heroValue = isOwner ? formatRupees(summary?.total ?? 0) : plural(summary?.count ?? 0, 'sale');
  const heroMeta = !summary
    ? 'Fuel additives, chain care, fresheners, cloths…'
    : isOwner
      ? summary.profit != null && summary.count > 0
        ? `Profit ${formatRupees(summary.profit)}${summary.uncostedRevenue ? ` · ${formatRupees(summary.uncostedRevenue)} has no cost set` : ''}`
        : `${plural(summary.pieces, 'piece')} sold`
      : `${plural(summary.pieces, 'piece')} sold today`;

  return (
    <ScreenContainer noPadding>
      <View style={styles.headerPad}>
        <ScreenHeader title="Sell products" onBack={() => navigation.goBack()} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.scroll, cartPieces > 0 && styles.scrollWithBar]}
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
        <LinearGradient colors={HERO} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.hero, shadow('md')]}>
          <Text style={styles.heroEyebrow}>
            Product sales · {isOwner ? (RANGES.find((r) => r.key === range)?.label ?? 'Today') : 'Today'}
          </Text>
          <Text style={styles.heroValue} numberOfLines={1} adjustsFontSizeToFit>
            {heroValue}
          </Text>
          <Text style={styles.heroMeta}>{heroMeta}</Text>
          {isOwner && summary ? (
            <View style={styles.heroChips}>
              {[
                { label: 'Cash', value: formatRupees(summary.cash) },
                { label: 'UPI', value: formatRupees(summary.upi) },
                { label: 'Sales', value: String(summary.count) },
              ].map((c) => (
                <View key={c.label} style={styles.heroChip}>
                  <Text style={styles.heroChipLabel}>{c.label}</Text>
                  <Text style={styles.heroChipValue} numberOfLines={1} adjustsFontSizeToFit>
                    {c.value}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
          <Text style={styles.heroFoot}>Kept apart from wash money · cash counts in the drawer</Text>
        </LinearGradient>

        {!online ? (
          <View style={styles.notice}>
            <IconCloudOff size={15} color={colors.amberDeep} />
            <Text style={styles.noticeText}>Offline — sales save on this phone and sync later.</Text>
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>Sell</Text>
        {products.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <IconTag size={26} color={PURPLE} />
            </View>
            <Text style={styles.emptyTitle}>No products for sale yet</Text>
            <Text style={styles.emptyBody}>
              {isOwner
                ? 'In Inventory, open an item counted in pieces, tap Edit and switch on “Sell to customers”.'
                : 'The owner marks the products the shop sells in Inventory.'}
            </Text>
            {isOwner ? (
              <Button label="Open Inventory" variant="secondary" onPress={() => navigation.navigate('Inventory')} />
            ) : null}
          </View>
        ) : (
          <View style={styles.band}>
            {products.map((item, i) => {
              const q = cart[item.id] ?? 0;
              const left = piecesLeft(item);
              const noPrice = item.salePrice == null;
              const out = left === 0;
              const low = !out && item.level === 'low';
              return (
                <View key={item.id} style={[styles.prodRow, i < products.length - 1 && styles.rowDivider]}>
                  <View style={[styles.prodIcon, q > 0 && { backgroundColor: PURPLE }]}>
                    <IconTag size={17} color={q > 0 ? colors.white : PURPLE} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.prodName} numberOfLines={2}>
                      {item.name}
                    </Text>
                    <View style={styles.prodMetaRow}>
                      {isOwner ? (
                        <Pressable
                          onPress={() => setPricing(item)}
                          hitSlop={8}
                          style={({ pressed }) => [styles.priceEdit, pressed && styles.pressed]}
                          accessibilityRole="button"
                          accessibilityLabel={`Change the price of ${item.name}`}
                        >
                          <Text style={[styles.prodPrice, noPrice && styles.prodNoPrice]}>
                            {noPrice ? 'No price yet' : formatRupees(item.salePrice!)}
                          </Text>
                          <IconEdit size={12} color={noPrice ? colors.slate : PURPLE} />
                        </Pressable>
                      ) : (
                        <Text style={[styles.prodPrice, noPrice && styles.prodNoPrice]}>
                          {noPrice ? 'No price yet' : formatRupees(item.salePrice!)}
                        </Text>
                      )}
                      <Text
                        style={[
                          styles.prodLeft,
                          out && { color: colors.danger },
                          low && { color: colors.amberDeep },
                        ]}
                      >
                        {out ? 'Out of stock' : `${left} left${low ? ' · low' : ''}`}
                        {item.pending ? ' · not synced' : ''}
                      </Text>
                    </View>
                  </View>
                  {noPrice && isOwner ? (
                    <Pressable
                      onPress={() => setPricing(item)}
                      style={({ pressed }) => [styles.addChip, pressed && styles.pressed]}
                      accessibilityRole="button"
                      accessibilityLabel={`Set the price of ${item.name}`}
                    >
                      <IconEdit size={13} color={PURPLE} />
                      <Text style={styles.addChipText}>Set price</Text>
                    </Pressable>
                  ) : noPrice || out ? (
                    <Text style={styles.prodBlocked}>{noPrice ? '—' : 'Out'}</Text>
                  ) : q === 0 ? (
                    <Pressable
                      onPress={() => setQty(item, 1)}
                      style={({ pressed }) => [styles.addChip, pressed && styles.pressed]}
                      accessibilityRole="button"
                      accessibilityLabel={`Add ${item.name}`}
                    >
                      <IconPlus size={14} color={PURPLE} />
                      <Text style={styles.addChipText}>Add</Text>
                    </Pressable>
                  ) : (
                    <View style={styles.stepper}>
                      <Pressable
                        onPress={() => setQty(item, q - 1)}
                        hitSlop={6}
                        style={({ pressed }) => [styles.stepBtn, pressed && styles.pressed]}
                        accessibilityRole="button"
                        accessibilityLabel={`One less ${item.name}`}
                      >
                        <IconMinus size={14} color={colors.white} />
                      </Pressable>
                      <Text style={styles.stepQty}>{q}</Text>
                      <Pressable
                        onPress={() => setQty(item, q + 1)}
                        disabled={q >= left}
                        hitSlop={6}
                        style={({ pressed }) => [styles.stepBtn, q >= left && styles.stepBtnOff, pressed && styles.pressed]}
                        accessibilityRole="button"
                        accessibilityLabel={`One more ${item.name}`}
                      >
                        <IconPlus size={14} color={colors.white} />
                      </Pressable>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}

        {isOwner && products.some((p) => p.salePrice == null) ? (
          <Pressable
            onPress={() => navigation.navigate('Inventory')}
            style={({ pressed }) => [styles.tipCard, pressed && styles.pressed]}
          >
            <IconAlert size={16} color={colors.amberDeep} />
            <Text style={styles.tipText}>
              {plural(products.filter((p) => p.salePrice == null).length, 'product')} without a price can’t be sold. Set prices
              in Inventory → the item → Edit.
            </Text>
          </Pressable>
        ) : null}

        <View style={styles.salesHead}>
          <Text style={styles.sectionTitle}>Sales</Text>
          {isOwner ? (
            <View style={styles.rangeRow}>
              {RANGES.map((r) => {
                const on = r.key === range;
                return (
                  <Pressable
                    key={r.key}
                    onPress={() => {
                      setRange(r.key);
                      setLoading(true);
                    }}
                    style={[styles.rangeChip, on && styles.rangeChipOn]}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.rangeText, on && styles.rangeTextOn]}>{r.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>

        {isOwner && report && report.byItem.length > 0 ? (
          <View style={styles.band}>
            {report.byItem.map((b, i) => (
              <View key={b.itemId} style={[styles.byRow, i < report.byItem.length - 1 && styles.rowDivider]}>
                <View style={styles.flex}>
                  <Text style={styles.byName} numberOfLines={1}>
                    {b.name}
                  </Text>
                  <Text style={styles.byMeta}>
                    {plural(b.quantity, 'piece')}
                    {b.profit != null && b.revenue > (b.uncostedRevenue ?? 0)
                      ? ` · profit ${formatRupees(b.profit)}`
                      : b.uncostedRevenue
                        ? ' · no cost set'
                        : ''}
                  </Text>
                </View>
                <Text style={styles.byAmount}>{formatRupees(b.revenue)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {error ? (
          <View style={styles.notice}>
            <IconAlert size={15} color={colors.amberDeep} />
            <Text style={styles.noticeText}>{error}</Text>
          </View>
        ) : null}

        {loading && !report ? (
          <ActivityIndicator style={styles.loader} color={PURPLE} />
        ) : sales.length === 0 ? (
          <Text style={styles.emptyLine}>No product sales {isOwner && range !== 'today' ? 'in this period' : 'today'} yet.</Text>
        ) : (
          <View style={styles.band}>
            {sales.map((s, i) => (
              <Pressable
                key={s.id}
                onPress={() => setViewing(s)}
                android_ripple={{ color: PURPLE_PALE }}
                style={({ pressed }) => [styles.saleRow, i < sales.length - 1 && styles.rowDivider, pressed && styles.pressed]}
                accessibilityRole="button"
              >
                <View style={styles.flex}>
                  <Text style={[styles.saleItems, s.voided && styles.strike]} numberOfLines={2}>
                    {s.lines.map((l) => `${l.quantity} × ${l.name}`).join(', ')}
                  </Text>
                  <Text style={styles.saleMeta} numberOfLines={1}>
                    {s.pending ? 'Not synced · ' : ''}
                    {s.voided ? 'Voided · ' : ''}
                    {s.soldBy.name} · {formatDateTime(s.at)}
                  </Text>
                </View>
                <View style={styles.alignEnd}>
                  <Text style={[styles.saleTotal, s.voided && styles.strike]}>{formatRupees(s.total)}</Text>
                  <View style={[styles.methodPill, s.voided && styles.methodPillVoid]}>
                    <Text style={[styles.methodText, s.voided && { color: colors.danger }]}>
                      {s.voided ? 'Void' : PRODUCT_PAYMENT_LABEL[s.paymentMethod]}
                    </Text>
                  </View>
                </View>
              </Pressable>
            ))}
          </View>
        )}
        {summary && summary.voided > 0 && isOwner ? (
          <Text style={styles.emptyLine}>{plural(summary.voided, 'voided sale')} not counted.</Text>
        ) : null}
      </ScrollView>

      {cartPieces > 0 ? (
        <View style={[styles.cartBar, shadow('lg')]}>
          <View style={styles.flex}>
            <Text style={styles.cartCount}>{plural(cartPieces, 'piece')}</Text>
            <Text style={styles.cartTotal}>{formatRupees(cartTotal)}</Text>
          </View>
          <Pressable onPress={() => setCart({})} hitSlop={8} style={({ pressed }) => [styles.clearBtn, pressed && styles.pressed]}>
            <Text style={styles.clearText}>Clear</Text>
          </Pressable>
          <Pressable
            onPress={() => setCheckout(true)}
            style={({ pressed }) => [styles.checkoutBtn, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Text style={styles.checkoutText}>Take payment</Text>
          </Pressable>
        </View>
      ) : null}

      <CheckoutSheet
        visible={checkout}
        lines={cartLines}
        total={cartTotal}
        onClose={() => setCheckout(false)}
        onDone={() => {
          setCheckout(false);
          setCart({});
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

const METHODS: ProductPaymentMethod[] = ['cash', 'upi', 'split'];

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

/** How the customer paid: cash, UPI or both. Saved offline like every other entry. */
function CheckoutSheet({
  visible,
  lines,
  total,
  onClose,
  onDone,
}: {
  visible: boolean;
  lines: { item: StockItemView; quantity: number; price: number }[];
  total: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const { submit } = useSync();
  const [method, setMethod] = useState<ProductPaymentMethod>('cash');
  const [cashText, setCashText] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setMethod('cash');
    setCashText('');
    setNote('');
    setSaving(false);
    setError(null);
  }, [visible]);

  const cash = parseRupees(cashText);
  const split = productSplit(total, method, method === 'split' && cash != null && !Number.isNaN(cash) ? cash : null);
  const valid = lines.length > 0 && split != null;

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    setError(null);
    const label = lines.map((l) => `${l.quantity} × ${l.item.name}`).join(', ');
    const result = await submit({
      kind: 'product.sale',
      payload: {
        id: newId(),
        lines: lines.map((l) => ({ itemId: l.item.id, quantity: l.quantity, unitPrice: l.price })),
        paymentMethod: method,
        cashAmount: method === 'split' ? split.cash : null,
        note: note.trim() || undefined,
        occurredAt: new Date().toISOString(),
      },
      meta: { label, total, names: Object.fromEntries(lines.map((l) => [l.item.id, l.item.name])) },
    });
    setSaving(false);
    if (result.status === 'rejected') {
      setError(result.message);
      return;
    }
    showToast(result.status === 'queued' ? 'Sale saved on this phone — syncs when online' : `Sold · ${formatRupees(total)}`);
    onDone();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Take payment"
      subtitle={`${lines.length === 1 ? lines[0]!.item.name : plural(lines.length, 'product')} · ${formatRupees(total)}`}
      dismissable={!saving}
      footer={
        <Button
          label={valid ? `Sold · ${formatRupees(total)}` : method === 'split' ? 'Enter the cash part' : 'Pick a product'}
          size="lg"
          onPress={() => void save()}
          disabled={!valid}
          loading={saving}
        />
      }
    >
      <View style={styles.billCard}>
        {lines.map((l) => (
          <View key={l.item.id} style={styles.billRow}>
            <Text style={styles.billName} numberOfLines={2}>
              {l.quantity} × {l.item.name}
            </Text>
            <Text style={styles.billAmount}>{formatRupees(l.quantity * l.price)}</Text>
          </View>
        ))}
        <View style={[styles.billRow, styles.billTotalRow]}>
          <Text style={styles.billTotalLabel}>Total</Text>
          <Text style={styles.billTotal}>{formatRupees(total)}</Text>
        </View>
      </View>

      <Text style={styles.fieldLabel}>Paid with</Text>
      <View style={styles.segment}>
        {METHODS.map((m) => {
          const on = m === method;
          return (
            <Pressable
              key={m}
              onPress={() => {
                setMethod(m);
                setError(null);
              }}
              style={[styles.segmentBtn, on && styles.segmentBtnOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
            >
              <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{PRODUCT_PAYMENT_LABEL[m]}</Text>
            </Pressable>
          );
        })}
      </View>

      {method === 'split' ? (
        <View style={styles.fieldBlock}>
          <Text style={styles.fieldLabel}>Cash part (₹)</Text>
          <TextInput
            style={[styles.textInput, cashText.trim() !== '' && !split && styles.inputBad]}
            value={cashText}
            onChangeText={(t) => setCashText(t.replace(/[^0-9.]/g, ''))}
            placeholder="0"
            placeholderTextColor={colors.slate}
            keyboardType="decimal-pad"
            maxLength={9}
            autoFocus
          />
          <Text style={styles.fieldHint}>
            {split ? `${formatRupees(split.cash)} cash in the box · ${formatRupees(split.upi)} by UPI` : `More than ₹0 and less than ${formatRupees(total)}.`}
          </Text>
        </View>
      ) : (
        <Text style={styles.fieldHint}>
          {method === 'cash' ? `${formatRupees(total)} goes in the cash box.` : `${formatRupees(total)} by UPI to the shop’s QR.`}
        </Text>
      )}

      <View style={styles.fieldBlock}>
        <Text style={styles.fieldLabel}>Note (optional)</Text>
        <TextInput
          style={styles.textInput}
          value={note}
          onChangeText={setNote}
          placeholder="Customer’s bike, with a wash"
          placeholderTextColor={colors.slate}
          maxLength={120}
        />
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

const CARD_SHADOW = {
  shadowColor: '#0C1442',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 2,
} as const;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  alignEnd: { alignItems: 'flex-end', gap: 4 },
  headerPad: { paddingHorizontal: spacing.md },
  scroll: { paddingBottom: spacing.xxl, gap: spacing.md },
  scrollWithBar: { paddingBottom: 120 },
  pressed: { opacity: 0.75 },
  loader: { marginTop: spacing.lg },
  strike: { textDecorationLine: 'line-through', color: colors.slate },

  hero: { marginHorizontal: spacing.md, borderRadius: radius.xl, padding: spacing.md + 2, gap: 4, overflow: 'hidden' },
  heroEyebrow: { ...typography.label, fontSize: 14, color: 'rgba(255,255,255,0.88)' },
  heroValue: { ...typography.display, fontSize: 40, color: colors.white, letterSpacing: -1 },
  heroMeta: { ...typography.label, fontSize: 13.5, color: 'rgba(255,255,255,0.92)' },
  heroChips: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm + 2 },
  heroChip: { flex: 1, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 14, paddingVertical: 8, paddingHorizontal: 10 },
  heroChipLabel: { ...typography.caption, fontSize: 11.5, color: 'rgba(255,255,255,0.8)', letterSpacing: 0 },
  heroChipValue: { ...typography.body, fontSize: 16, fontWeight: '800', color: colors.white },
  heroFoot: { ...typography.caption, fontSize: 11.5, color: 'rgba(255,255,255,0.7)', marginTop: spacing.sm, letterSpacing: 0 },

  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    padding: spacing.sm + 2,
    borderRadius: 14,
    backgroundColor: '#FEF3C7',
  },
  noticeText: { ...typography.caption, flex: 1, fontSize: 12.5, color: colors.amberDeep, letterSpacing: 0 },

  sectionTitle: { ...typography.label, fontSize: 15, fontWeight: '800', color: colors.ink, marginHorizontal: spacing.md + 2 },
  band: { marginHorizontal: spacing.md, backgroundColor: colors.white, borderRadius: 20, overflow: 'hidden', ...CARD_SHADOW },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },

  prodRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 2, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 4 },
  prodIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: PURPLE_PALE, alignItems: 'center', justifyContent: 'center' },
  prodName: { ...typography.body, fontSize: 14.5, fontWeight: '700', color: colors.ink },
  prodMetaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 2 },
  prodPrice: { ...typography.body, fontSize: 14, fontWeight: '800', color: PURPLE_DEEP },
  prodNoPrice: { color: colors.slate, fontWeight: '600' },
  prodLeft: { ...typography.caption, fontSize: 12, color: colors.slate, letterSpacing: 0 },
  priceEdit: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  bigInput: { height: 56, fontSize: 22, fontWeight: '800' },
  prodBlocked: { ...typography.caption, fontSize: 12.5, color: colors.slate, fontWeight: '700', letterSpacing: 0 },
  addChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    height: 34,
    borderRadius: radius.pill,
    backgroundColor: PURPLE_PALE,
    borderWidth: 1,
    borderColor: '#DDD6FE',
  },
  addChipText: { ...typography.label, fontWeight: '800', color: PURPLE },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: PURPLE, alignItems: 'center', justifyContent: 'center' },
  stepBtnOff: { backgroundColor: '#C4B5FD' },
  stepQty: { ...typography.body, fontSize: 16, fontWeight: '800', color: colors.ink, minWidth: 20, textAlign: 'center' },

  tipCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    padding: spacing.sm + 4,
    borderRadius: 16,
    backgroundColor: '#FEF3C7',
  },
  tipText: { ...typography.caption, flex: 1, fontSize: 12.5, color: colors.amberDeep, letterSpacing: 0 },

  salesHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm, paddingRight: spacing.md },
  rangeRow: { flexDirection: 'row', gap: 6 },
  rangeChip: { paddingHorizontal: 10, height: 30, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: colors.surface },
  rangeChipOn: { backgroundColor: PURPLE },
  rangeText: { ...typography.caption, fontSize: 12, fontWeight: '700', color: colors.slateDeep, letterSpacing: 0 },
  rangeTextOn: { color: colors.white },

  byRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2 },
  byName: { ...typography.body, fontSize: 14, fontWeight: '700', color: colors.ink },
  byMeta: { ...typography.caption, fontSize: 12, color: colors.slate, letterSpacing: 0 },
  byAmount: { ...typography.body, fontSize: 15, fontWeight: '800', color: colors.ink },

  saleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 2, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 4 },
  saleItems: { ...typography.body, fontSize: 14, fontWeight: '700', color: colors.ink },
  saleMeta: { ...typography.caption, fontSize: 12, color: colors.slate, marginTop: 2, letterSpacing: 0 },
  saleTotal: { ...typography.body, fontSize: 15.5, fontWeight: '800', color: colors.ink },
  methodPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: PURPLE_PALE },
  methodPillVoid: { backgroundColor: '#FEE2E2' },
  methodText: { ...typography.caption, fontSize: 11, fontWeight: '800', color: PURPLE_DEEP, letterSpacing: 0 },

  emptyCard: {
    marginHorizontal: spacing.md,
    backgroundColor: colors.white,
    borderRadius: 20,
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.sm,
    ...CARD_SHADOW,
  },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: PURPLE_PALE, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { ...typography.body, fontSize: 16, fontWeight: '800', color: colors.ink },
  emptyBody: { ...typography.body, fontSize: 13.5, color: colors.slateDeep, textAlign: 'center' },
  emptyLine: { ...typography.caption, fontSize: 13, color: colors.slate, textAlign: 'center', marginHorizontal: spacing.md, letterSpacing: 0 },

  cartBar: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm + 2,
    paddingLeft: spacing.md,
    borderRadius: 22,
    backgroundColor: colors.ink,
  },
  cartCount: { ...typography.caption, fontSize: 12, color: 'rgba(255,255,255,0.75)', letterSpacing: 0 },
  cartTotal: { ...typography.body, fontSize: 19, fontWeight: '800', color: colors.white },
  clearBtn: { paddingHorizontal: 8, paddingVertical: 6 },
  clearText: { ...typography.label, color: 'rgba(255,255,255,0.75)', fontWeight: '700' },
  checkoutBtn: { backgroundColor: PURPLE, borderRadius: 16, paddingHorizontal: spacing.md, height: 46, justifyContent: 'center' },
  checkoutText: { ...typography.label, fontSize: 15, color: colors.white, fontWeight: '800' },

  // Sheets
  billCard: { backgroundColor: colors.surface, borderRadius: 16, padding: spacing.md, gap: spacing.sm },
  billRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, justifyContent: 'space-between' },
  billName: { ...typography.body, flexShrink: 1, fontSize: 14, fontWeight: '600', color: colors.ink },
  billSub: { ...typography.caption, fontSize: 12, color: colors.slate, letterSpacing: 0 },
  billAmount: { ...typography.body, fontSize: 14, fontWeight: '700', color: colors.ink },
  billTotalRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.sm },
  billTotalLabel: { ...typography.label, fontWeight: '800', color: colors.slateDeep },
  billTotal: { ...typography.body, fontSize: 20, fontWeight: '800', color: colors.ink },
  segment: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: 14, padding: 4, gap: 4 },
  segmentBtn: { flex: 1, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  segmentBtnOn: { backgroundColor: PURPLE },
  segmentText: { ...typography.label, fontWeight: '700', color: colors.slateDeep },
  segmentTextOn: { color: colors.white },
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
  profitBand: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm + 2, borderRadius: 14, backgroundColor: '#DDF5EF' },
  profitText: { ...typography.caption, flex: 1, fontSize: 13, fontWeight: '700', color: colors.tealDeep, letterSpacing: 0 },
  voidBand: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm + 2, borderRadius: 14, backgroundColor: '#FEE2E2' },
  voidText: { ...typography.caption, flex: 1, fontSize: 12.5, color: colors.danger, letterSpacing: 0 },
  noteText: { ...typography.body, fontSize: 13.5, color: colors.slateDeep, fontStyle: 'italic' },
});
