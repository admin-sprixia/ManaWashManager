import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  EXPENSE_UNIT_LABEL,
  STOCK_SUGGESTIONS,
  STOCK_UNITS,
  STOCK_UNIT_LABEL,
  entryUnitsFor,
  formatStock,
  roundStock,
  stockKey,
  stockLevel,
  toStockQuantity,
  unitMargin,
  type ExpenseUnit,
  type StockLevel,
  type StockUnit,
} from '@mana/domain';
import {
  brandGradients,
  ScreenContainer,
  BottomSheet,
  Button,
  showToast,
  showAlert,
  IconAlert,
  IconBox,
  IconCheck,
  IconCloudOff,
  IconEdit,
  IconGift,
  IconMinus,
  IconPlus,
  IconReceipt,
  IconSparkle,
  IconTag,
  IconTrash,
  colors,
  spacing,
  typography,
} from '@mana/ui';
import { PageHero } from '../components/page/PageHero';
import { TILE, look } from '../components/page/look';
import { HeaderButton, PageHeader } from '../components/page/PageHeader';
import { api, apiErrorMessage } from '../api/client';
import { NetworkError } from '../api/network';
import { useAuth } from '../api/auth';
import { useSync } from '../offline/SyncProvider';
import { useShop, type StockItemView } from '../offline/ShopProvider';
import { newId } from '../utils/id';
import { formatDateTime, formatRupees, parseRupees } from '../utils/format';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { Tabs, type TabItem } from '../components/page/Tabs';
import { ProductArt } from '../components/products/ProductArt';
import { StockCard } from '../components/stock/StockCard';

type Props = NativeStackScreenProps<RootStackParamList, 'Inventory'>;

type MoveKind = 'use' | 'in' | 'count';
type Shelf = 'all' | 'needs' | 'use' | 'sale';

const LEVEL_TONE: Record<StockLevel, { fg: string; bg: string; bar: string; label: string }> = {
  out: { fg: colors.danger, bg: '#FEE2E2', bar: colors.danger, label: 'Out' },
  low: { fg: colors.amberDeep, bg: colors.amberPale, bar: colors.amber, label: 'Low' },
  ok: { fg: colors.indigo, bg: colors.indigoPale, bar: TILE, label: 'In stock' },
};

/** Top card turns amber when something is low, red when anything is out — same idea as Cash drawer. */

const MOVE_COPY: Record<MoveKind, { tab: string; title: string; question: string; button: string }> = {
  use: { tab: 'Used', title: 'Log what was used', question: 'How much was used?', button: 'Save' },
  in: { tab: 'Added', title: 'Add stock', question: 'How much was added?', button: 'Save' },
  count: { tab: 'Count', title: 'Count the shelf', question: 'How much is on the shelf now?', button: 'Save' },
};

/** How each kind of history line looks. */
const MOVE_META: Record<string, { label: string; fg: string; bg: string }> = {
  in: { label: 'Added', fg: colors.tealDeep, bg: colors.tealPale },
  use: { label: 'Used', fg: colors.indigo, bg: colors.indigoPale },
  count: { label: 'Counted', fg: colors.amberDeep, bg: colors.amberPale },
  void: { label: 'Taken back off', fg: colors.danger, bg: '#FEE2E2' },
  gift: { label: 'Welcome gift', fg: '#BE185D', bg: '#FCE7F3' },
  sale: { label: 'Sold', fg: colors.indigoTile, bg: colors.indigoPale },
  sale_void: { label: 'Sale voided — back on the shelf', fg: colors.amberDeep, bg: colors.amberPale },
  addon: { label: 'Used by an add-on', fg: '#B45309', bg: colors.amberPale },
  addon_void: { label: 'Add-on put back', fg: colors.tealDeep, bg: colors.tealPale },
};

const QUICK_USE: Record<StockUnit, [number, ExpenseUnit][]> = {
  l: [
    [100, 'ml'],
    [250, 'ml'],
    [500, 'ml'],
    [1, 'l'],
  ],
  kg: [
    [100, 'g'],
    [250, 'g'],
    [500, 'g'],
    [1, 'kg'],
  ],
  pcs: [
    [1, 'pcs'],
    [2, 'pcs'],
    [5, 'pcs'],
    [10, 'pcs'],
  ],
};

function parseAmount(text: string): number | null {
  const n = Number(text.replace(/,/g, '').trim());
  return text.trim() && Number.isFinite(n) && n >= 0 ? n : null;
}

/** How full the bar looks: the alert level sits at a third, so "low" reads low at a glance. */
function fillRatio(balance: number, lowAt: number | null): { fill: number; mark: number | null } {
  const scale = Math.max(lowAt ? lowAt * 3 : 0, balance, 0.0001);
  return { fill: Math.max(0, Math.min(1, balance / scale)), mark: lowAt ? lowAt / scale : null };
}

/** L, kg or pcs — the unit stock is kept in, offered for counts and alert levels. */
function bigUnit(unit: StockUnit): ExpenseUnit {
  const units = entryUnitsFor(unit);
  return units[units.length - 1]!;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** Roughly how many days the shelf lasts at last week's pace, if it was used. */
function daysLeft(item: StockItemView): number | null {
  if (item.usedWeek <= 0 || item.balance <= 0) return null;
  return Math.max(1, Math.floor(item.balance / (item.usedWeek / 7)));
}

/** The level bar with the alert mark. */
function Gauge({ item, height = 8 }: { item: StockItemView; height?: number }) {
  const tone = LEVEL_TONE[item.level];
  const { fill, mark } = fillRatio(item.balance, item.lowAt);
  return (
    <View style={[styles.track, { height, borderRadius: height / 2 }]}>
      <View style={[styles.trackFill, { width: `${fill * 100}%`, backgroundColor: tone.bar, borderRadius: height / 2 }]} />
      {mark != null ? <View style={[styles.trackMark, { left: `${mark * 100}%`, height: height + 6, top: -3 }]} /> : null}
    </View>
  );
}

/**
 * Stock on the shelf. Purchases come in from Expenses ("Add to stock"), staff log what they use,
 * the owner counts the shelf to fix the balance. Items below their alert level move to "Buy soon".
 */
export function InventoryScreen({ navigation }: Props) {
  const { isOwner } = useAuth();
  const { online } = useSync();
  const { stock, stockAddons, refreshStock } = useShop();
  const [loading, setLoading] = useState(stock.length === 0);
  const [refreshing, setRefreshing] = useState(false);
  const [moving, setMoving] = useState<{ item: StockItemView; kind: MoveKind } | null>(null);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [form, setForm] = useState<{ item: StockItemView | null; name?: string } | null>(null);
  const [linking, setLinking] = useState<{ item: StockItemView; serviceId: string | null } | null>(null);
  const [tab, setTab] = useState<Shelf>('all');

  useEffect(() => {
    void refreshStock().finally(() => setLoading(false));
  }, [refreshStock]);

  const sorted = useMemo(() => {
    const rank: Record<StockLevel, number> = { out: 0, low: 1, ok: 2 };
    return [...stock].sort((a, b) => rank[a.level] - rank[b.level] || a.name.localeCompare(b.name));
  }, [stock]);
  const needs = sorted.filter((s) => s.level !== 'ok');
  const forUse = sorted.filter((s) => !s.forSale);
  const forSale = sorted.filter((s) => s.forSale);
  const outCount = stock.filter((s) => s.level === 'out').length;
  const noAlert = stock.filter((s) => s.lowAt == null).length;
  const viewing = viewingId ? (stock.find((s) => s.id === viewingId) ?? null) : null;
  const mixed = forUse.length > 0 && forSale.length > 0;
  const shelves: TabItem<Shelf>[] = [
    { key: 'all', label: 'All' },
    ...(needs.length ? [{ key: 'needs' as const, label: 'To buy', count: needs.length, alert: true }] : []),
    ...(mixed ? [{ key: 'use' as const, label: 'We use' }, { key: 'sale' as const, label: 'We sell' }] : []),
  ];
  // A shelf that has emptied (everything bought) falls back to the whole list.
  const shelf = shelves.some((t) => t.key === tab) ? tab : 'all';
  const list = { all: sorted, needs, use: forUse, sale: forSale }[shelf];

  const heroValue = stock.length === 0 ? 'Nothing yet' : needs.length > 0 ? `${needs.length} to buy` : 'All stocked up';

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <PageHeader
        title="Inventory"
        onBack={() => navigation.goBack()}
        right={
          isOwner ? (
            <HeaderButton Icon={IconPlus} text="Item" label="Add stock item" onPress={() => setForm({ item: null })} />
          ) : undefined
        }
      />

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void refreshStock().finally(() => setRefreshing(false));
            }}
            tintColor={colors.indigo}
            colors={[colors.indigo]}
          />
        }
      >
        <PageHero
          label="On the shelf"
          value={heroValue}
          note={stock.length === 0 ? 'Shampoo, wax, cloths, bill books…' : plural(stock.length, 'item')}
          pill={outCount > 0 ? { label: `${outCount} finished`, tone: 'bad' } : needs.length > 0 ? { label: 'Buy soon', tone: 'warn' } : null}
        />

        {!online ? (
          <View style={styles.notice}>
            <IconCloudOff size={15} color={colors.amberDeep} />
            <Text style={styles.noticeText}>Offline — what you log saves on this phone and syncs later.</Text>
          </View>
        ) : null}

        {loading && stock.length === 0 ? (
          <ActivityIndicator style={styles.loader} color={colors.indigo} />
        ) : stock.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <IconBox size={28} color={colors.white} />
            </View>
            <Text style={styles.emptyTitle}>Start tracking stock</Text>
            <Text style={styles.emptyBody}>
              {isOwner
                ? 'Save an expense with “Add to stock” on and it appears here. Or add what’s already on the shelf:'
                : 'Nothing is tracked yet. Purchases saved with “Add to stock” show up here.'}
            </Text>
            {isOwner ? (
              <View style={styles.ideaWrap}>
                {STOCK_SUGGESTIONS.map((s) => (
                  <Pressable
                    key={s.name}
                    onPress={() => setForm({ item: null, name: s.name })}
                    style={({ pressed }) => [styles.ideaChip, pressed && styles.pressed]}
                  >
                    <IconPlus size={12} color={colors.indigo} />
                    <Text style={styles.ideaText}>{s.name}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        ) : (
          <>
            {shelves.length > 1 ? <Tabs inset items={shelves} value={shelf} onChange={setTab} label="Which items" /> : null}
            <View style={styles.grid}>
              {list.map((item) => (
                <StockCard
                  key={item.id}
                  item={item}
                  isOwner={isOwner}
                  onOpen={() => setViewingId(item.id)}
                  onUse={() => setMoving({ item, kind: 'use' })}
                />
              ))}
            </View>

            {isOwner && noAlert > 0 && shelf === 'all' ? (
              <Pressable
                onPress={() => {
                  const first = stock.find((s) => s.lowAt == null);
                  if (first) setForm({ item: first });
                }}
                style={({ pressed }) => [styles.tipCard, pressed && styles.pressed]}
              >
                <View style={styles.tipIcon}>
                  <IconAlert size={16} color={colors.indigo} />
                </View>
                <Text style={styles.tipText}>
                  {plural(noAlert, 'item')} {noAlert === 1 ? 'has' : 'have'} no alert level. Set one so you’re
                  warned before it runs out.
                </Text>
              </Pressable>
            ) : null}
            <Text style={look.help}>To add stock, save an expense with “Add to stock” on.</Text>
          </>
        )}
      </ScrollView>

      <MoveSheet
        target={moving}
        isOwner={isOwner}
        onClose={() => setMoving(null)}
        onDone={() => {
          setMoving(null);
          void refreshStock();
        }}
      />

      <ItemSheet
        item={viewing}
        isOwner={isOwner}
        onClose={() => setViewingId(null)}
        onMove={(kind) => {
          if (!viewing) return;
          setViewingId(null);
          setMoving({ item: viewing, kind });
        }}
        onEdit={() => {
          if (!viewing) return;
          setViewingId(null);
          setForm({ item: viewing });
        }}
        onRemoved={() => {
          setViewingId(null);
          void refreshStock();
        }}
        addons={stockAddons}
        onLink={(serviceId) => {
          if (!viewing) return;
          setViewingId(null);
          setLinking({ item: viewing, serviceId });
        }}
      />

      <AddonLinkSheet
        target={linking}
        addons={stockAddons}
        onClose={() => {
          const back = linking?.item.id ?? null;
          setLinking(null);
          setViewingId(back);
        }}
        onSaved={() => {
          const back = linking?.item.id ?? null;
          setLinking(null);
          void refreshStock().finally(() => setViewingId(back));
        }}
      />

      <ItemFormSheet
        target={form}
        existing={stock}
        onClose={() => setForm(null)}
        onSaved={() => {
          setForm(null);
          void refreshStock();
        }}
      />
    </ScreenContainer>
  );
}

function UnitChips({
  units,
  value,
  onChange,
}: {
  units: ExpenseUnit[];
  value: ExpenseUnit;
  onChange: (u: ExpenseUnit) => void;
}) {
  if (units.length < 2) {
    return null;
  }
  return (
    <View style={styles.unitTabs}>
      <Tabs items={units.map((u) => ({ key: u, label: EXPENSE_UNIT_LABEL[u] }))} value={value} onChange={onChange} label="Counted in" />
    </View>
  );
}

/** A big number field with its unit picker underneath, used by every sheet here. */
function AmountField({
  value,
  onChange,
  units,
  unit,
  onUnit,
  autoFocus,
}: {
  value: string;
  onChange: (t: string) => void;
  units: ExpenseUnit[];
  unit: ExpenseUnit;
  onUnit: (u: ExpenseUnit) => void;
  autoFocus?: boolean;
}) {
  return (
    <View style={styles.amountStage}>
      <View style={styles.amountRow}>
        <TextInput
          style={styles.amountInput}
          value={value}
          onChangeText={(t) => onChange(t.replace(/[^0-9.]/g, ''))}
          placeholder="0"
          placeholderTextColor={colors.indigoMist}
          keyboardType="decimal-pad"
          autoFocus={autoFocus}
          maxLength={8}
        />
        <Text style={styles.amountUnit}>{EXPENSE_UNIT_LABEL[unit]}</Text>
      </View>
      <UnitChips units={units} value={unit} onChange={onUnit} />
    </View>
  );
}

/** Used / Added / Count for one item. Queued offline like every other entry. */
function MoveSheet({
  target,
  isOwner,
  onClose,
  onDone,
}: {
  target: { item: StockItemView; kind: MoveKind } | null;
  isOwner: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { submit } = useSync();
  const item = target?.item ?? null;
  const [kind, setKind] = useState<MoveKind>('use');
  const [text, setText] = useState('');
  const [unit, setUnit] = useState<ExpenseUnit>('ml');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickKind = useCallback(
    (k: MoveKind) => {
      setKind(k);
      setText('');
      setError(null);
      if (item) setUnit(k === 'use' ? entryUnitsFor(item.unit)[0]! : bigUnit(item.unit));
    },
    [item],
  );

  useEffect(() => {
    if (!target) return;
    setNote('');
    setSaving(false);
    pickKind(target.kind);
  }, [target, pickKind]);

  if (!item) return <BottomSheet visible={false} onClose={onClose} title="" />;

  const amount = parseAmount(text);
  const q = amount != null ? toStockQuantity(amount, unit, item.unit) : null;
  const after =
    q == null ? null : roundStock(kind === 'use' ? Math.max(0, item.balance - q) : kind === 'in' ? item.balance + q : q);
  const afterLevel = after == null ? null : stockLevel(after, item.lowAt);
  const valid = q != null && (kind === 'count' ? q >= 0 : q > 0);
  const kinds: MoveKind[] = isOwner ? ['use', 'in', 'count'] : ['use'];

  const save = async () => {
    if (!valid || amount == null) return;
    setSaving(true);
    setError(null);
    const result = await submit({
      kind: 'stock.move',
      payload: { id: newId(), itemId: item.id, kind, quantity: amount, unit, note: note.trim() || undefined },
      meta: { itemName: item.name },
    });
    setSaving(false);
    if (result.status === 'rejected') {
      setError(result.message);
      return;
    }
    showToast(
      result.status === 'queued'
        ? 'Saved on this phone — syncs when online'
        : `${item.name}: ${formatStock(after ?? 0, item.unit)} left`,
    );
    onDone();
  };

  return (
    <BottomSheet
      visible={target != null}
      onClose={onClose}
      title={MOVE_COPY[kind].title}
      subtitle={`${item.name} · ${formatStock(item.balance, item.unit)} on the shelf`}
      dismissable={!saving}
      footer={
        <Button
          label={valid ? MOVE_COPY[kind].button : 'Enter an amount'}
          size="lg"
          onPress={() => void save()}
          disabled={!valid}
          loading={saving}
        />
      }
    >
      {kinds.length > 1 ? (
        <Tabs
          items={kinds.map((k) => ({ key: k, label: MOVE_COPY[k].tab, Icon: k === 'use' ? IconMinus : k === 'in' ? IconPlus : IconCheck }))}
          value={kind}
          onChange={pickKind}
        />
      ) : null}

      <Text style={styles.fieldLabel}>{MOVE_COPY[kind].question}</Text>
      <AmountField
        value={text}
        onChange={setText}
        units={entryUnitsFor(item.unit)}
        unit={unit}
        onUnit={setUnit}
        autoFocus
      />

      {kind === 'use' ? (
        <View style={styles.quickRow}>
          {QUICK_USE[item.unit].map(([n, u]) => {
            const on = text === String(n) && unit === u;
            return (
              <Pressable
                key={`${n}${u}`}
                onPress={() => {
                  setUnit(u);
                  setText(String(n));
                }}
                style={({ pressed }) => [styles.quickChip, on && styles.quickChipOn, pressed && styles.pressed]}
              >
                <Text style={[styles.quickText, on && styles.quickTextOn]}>
                  {n} {EXPENSE_UNIT_LABEL[u]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {after != null && afterLevel ? (
        <View style={[styles.preview, { backgroundColor: afterLevel === 'ok' ? colors.indigoPale : LEVEL_TONE[afterLevel].bg }]}>
          <View style={styles.previewRow}>
            <View style={styles.flex}>
              <Text style={styles.previewLabel}>Now</Text>
              <Text style={styles.previewNow}>{formatStock(item.balance, item.unit)}</Text>
            </View>
            <Text style={[styles.previewArrow, { color: afterLevel === 'ok' ? colors.ink : LEVEL_TONE[afterLevel].fg }]}>→</Text>
            <View style={[styles.flex, styles.alignEnd]}>
              <Text style={styles.previewLabel}>After</Text>
              <Text style={[styles.previewAfter, { color: afterLevel === 'ok' ? colors.ink : LEVEL_TONE[afterLevel].fg }]}>
                {formatStock(after, item.unit)}
              </Text>
            </View>
          </View>
          {afterLevel !== 'ok' ? (
            <Text style={[styles.previewWarn, { color: LEVEL_TONE[afterLevel].fg }]}>
              {afterLevel === 'out'
                ? kind === 'use' && q != null && q > item.balance
                  ? 'More than the books show. It’ll show empty — do a count if this is right.'
                  : 'This empties it. Buy more soon.'
                : `Under the alert level (${formatStock(item.lowAt ?? 0, item.unit)}). Buy more soon.`}
            </Text>
          ) : null}
          {kind === 'count' && q != null ? (
            <Text style={styles.previewNote}>
              {q === item.balance
                ? 'Matches the books.'
                : `${q > item.balance ? 'More' : 'Less'} than the books by ${formatStock(Math.abs(q - item.balance), item.unit)}.`}
            </Text>
          ) : null}
        </View>
      ) : null}

      <View style={styles.fieldBlock}>
        <Text style={styles.fieldLabel}>Note (optional)</Text>
        <TextInput
          style={styles.textInput}
          value={note}
          onChangeText={setNote}
          placeholder={kind === 'use' ? 'Foam wash, bay 2' : kind === 'count' ? 'Weekly count' : 'From the old stock'}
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

interface MoveRow {
  id: string;
  kind: string;
  quantity: number;
  balanceAfter: number;
  note: string | null;
  createdAt: string;
  createdBy: { id: string; name: string };
  /** The purchase this came from, if it came in through Expenses. */
  expense?: { id: string; amount: number; date: string; paymentMethod: string; voidedAt: string | null } | null;
}

function paidLabel(method: string): string {
  return method === 'upi' ? 'UPI' : method === 'other' ? 'Other' : 'Cash';
}

/** One history line: what happened, who, when — and for purchases, the expense it came from. */
function HistoryRow({ move, unit, last }: { move: MoveRow; unit: StockUnit; last: boolean }) {
  const meta = MOVE_META[move.kind] ?? MOVE_META.count!;
  const up = move.quantity >= 0;
  const fromExpense = move.kind === 'in' && move.expense;
  const icon =
    move.kind === 'in' ? (
      fromExpense ? <IconReceipt size={14} color={meta.fg} /> : <IconPlus size={14} color={meta.fg} />
    ) : move.kind === 'use' ? (
      <IconMinus size={14} color={meta.fg} />
    ) : move.kind === 'gift' ? (
      <IconGift size={14} color={meta.fg} />
    ) : move.kind === 'void' ? (
      <IconTrash size={13} color={meta.fg} />
    ) : move.kind === 'sale' || move.kind === 'sale_void' ? (
      <IconTag size={13} color={meta.fg} />
    ) : move.kind === 'addon' || move.kind === 'addon_void' ? (
      <IconSparkle size={14} color={meta.fg} />
    ) : (
      <IconCheck size={14} color={meta.fg} />
    );
  return (
    <View style={styles.histRow}>
      <View style={styles.histRail}>
        <View style={[styles.histIcon, { backgroundColor: meta.bg }]}>{icon}</View>
        {!last ? <View style={styles.histLine} /> : null}
      </View>
      <View style={[styles.flex, styles.histBody]}>
        <View style={styles.histTop}>
          <Text style={styles.histKind} numberOfLines={1}>
            {fromExpense ? 'Bought' : move.kind === 'void' && move.note ? move.note : meta.label}
          </Text>
          <Text style={[styles.histQty, { color: up ? colors.tealDeep : colors.ink }]}>
            {up ? '+' : '−'}
            {formatStock(Math.abs(move.quantity), unit)}
          </Text>
        </View>
        <Text style={styles.histMeta} numberOfLines={1}>
          {move.createdBy.name} · {formatDateTime(move.createdAt)} · leaves {formatStock(move.balanceAfter, unit)}
        </Text>
        {fromExpense && move.expense ? (
          <View style={styles.expenseTag}>
            <IconReceipt size={12} color={move.expense.voidedAt ? colors.slate : colors.tealDeep} />
            <Text style={[styles.expenseTagText, move.expense.voidedAt ? styles.strike : null]}>
              From expense · {formatRupees(move.expense.amount)} · {paidLabel(move.expense.paymentMethod)}
            </Text>
            {move.expense.voidedAt ? <Text style={styles.expenseDeleted}>Deleted</Text> : null}
          </View>
        ) : move.note && move.kind !== 'void' && move.note !== 'Bought' && move.note !== 'Sold' && move.note !== 'Sale voided' ? (
          <Text style={styles.histNote} numberOfLines={2}>
            “{move.note}”
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** One item: balance, alert level, recent history, and the owner's actions. */
function ItemSheet({
  item,
  isOwner,
  onClose,
  onMove,
  onEdit,
  onRemoved,
  addons,
  onLink,
}: {
  item: StockItemView | null;
  isOwner: boolean;
  onClose: () => void;
  onMove: (kind: MoveKind) => void;
  onEdit: () => void;
  onRemoved: () => void;
  /** The branch's add-ons, for linking. */
  addons: { id: string; name: string }[];
  /** Owner: link an add-on (null = pick one) or change how much it takes. */
  onLink: (serviceId: string | null) => void;
}) {
  const [moves, setMoves] = useState<MoveRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const itemId = item?.id ?? null;

  useEffect(() => {
    if (!itemId) return;
    let cancelled = false;
    setMoves(null);
    setError(null);
    void (async () => {
      try {
        const res = await api.stock[':id'].moves.$get({ param: { id: itemId } });
        if (!res.ok) throw new Error(await apiErrorMessage(res, 'Couldn’t load the history.'));
        const body = await res.json();
        if (!cancelled && 'moves' in body) setMoves(body.moves as unknown as MoveRow[]);
      } catch (e) {
        if (!cancelled) setError(e instanceof NetworkError ? 'History needs a connection.' : (e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [itemId]);

  if (!item) return <BottomSheet visible={false} onClose={onClose} title="" />;
  const tone = LEVEL_TONE[item.level];
  const days = daysLeft(item);
  const spent = (moves ?? [])
    .filter((m) => m.kind === 'in' && m.expense && !m.expense.voidedAt)
    .reduce((sum, m) => sum + (m.expense?.amount ?? 0), 0);

  const remove = () =>
    showAlert(
      `Remove ${item.name}?`,
      'It leaves the stock list. Its history is kept, and purchases with this name will start a new item.',
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                const res = await api.stock[':id'].$delete({ param: { id: item.id } });
                if (!res.ok) throw new Error(await apiErrorMessage(res, 'Couldn’t remove it.'));
                showToast(`${item.name} removed`);
                onRemoved();
              } catch (e) {
                showToast(e instanceof NetworkError ? 'Removing needs a connection.' : (e as Error).message);
              }
            })();
          },
        },
      ],
      { icon: <IconTrash size={26} color={colors.danger} /> },
    );

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={item.name}
      subtitle={`Counted in ${STOCK_UNIT_LABEL[item.unit].toLowerCase()}`}
      footer={
        <View style={styles.footerRow}>
          <Pressable
            onPress={() => onMove('use')}
            style={({ pressed }) => [styles.actBtn, styles.actGhost, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <IconMinus size={16} color={colors.indigo} />
            <Text style={[styles.actText, { color: colors.indigo }]}>Used</Text>
          </Pressable>
          {isOwner ? (
            <>
              <Pressable
                onPress={() => onMove('in')}
                style={({ pressed }) => [styles.actBtn, styles.actGhost, pressed && styles.pressed]}
                accessibilityRole="button"
              >
                <IconPlus size={16} color={colors.indigo} />
                <Text style={[styles.actText, { color: colors.indigo }]}>Add</Text>
              </Pressable>
              <Pressable onPress={() => onMove('count')} style={({ pressed }) => [styles.flex, pressed && styles.pressed]} accessibilityRole="button">
                <LinearGradient
                  colors={brandGradients.primary.colors as unknown as string[]}
                  start={brandGradients.primary.start}
                  end={brandGradients.primary.end}
                  style={styles.actBtn}
                >
                  <IconCheck size={16} color={colors.white} />
                  <Text style={[styles.actText, { color: colors.white }]}>Count</Text>
                </LinearGradient>
              </Pressable>
            </>
          ) : null}
        </View>
      }
    >
      <View style={[styles.detailHero, item.level !== 'ok' && { backgroundColor: tone.bg }]}>
        <View style={styles.detailTop}>
          <ProductArt name={item.name} size={72} />
          <View style={styles.flex}>
            <Text style={styles.detailLabel}>On the shelf{item.pending ? ' · not synced yet' : ''}</Text>
            <Text style={[styles.detailBalance, { color: item.level === 'ok' ? colors.ink : tone.fg }]}>
              {formatStock(item.balance, item.unit)}
            </Text>
          </View>
          <View style={styles.detailChip}>
            <Text style={[styles.levelPillText, { color: item.level === 'ok' ? colors.indigo : tone.fg }]}>{tone.label}</Text>
          </View>
        </View>
        <Gauge item={item} height={10} />
        <Text style={[styles.detailHint, { color: item.level === 'ok' ? colors.slateDeep : tone.fg }]}>
          {item.lowAt != null ? `Alert at ${formatStock(item.lowAt, item.unit)} — the line on the bar` : 'No alert level set'}
        </Text>
      </View>

      <View style={styles.statRow}>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>{item.forSale ? 'Gone, 7 days' : 'Used, 7 days'}</Text>
          <Text style={styles.statValue}>{formatStock(item.usedWeek, item.unit)}</Text>
        </View>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>Lasts about</Text>
          <Text style={styles.statValue}>{days != null ? plural(days, 'day') : '—'}</Text>
        </View>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>Spent (recent)</Text>
          <Text style={styles.statValue}>{spent > 0 ? formatRupees(spent) : '—'}</Text>
        </View>
      </View>

      {item.giftsOwed > 0 ? (
        <View style={styles.giftBand}>
          <IconGift size={15} color="#BE185D" />
          <Text style={styles.giftBandText}>
            {plural(item.giftsOwed, 'customer')} waiting for {formatStock(item.giftsOwedQuantity, item.unit)} as a welcome gift.
          </Text>
        </View>
      ) : null}

      {item.forSale ? (
        <View style={styles.saleBand}>
          <IconTag size={15} color={colors.indigoTile} />
          <View style={styles.flex}>
            <Text style={styles.saleBandTitle}>
              {item.salePrice != null ? `Sells at ${formatRupees(item.salePrice)} a piece` : 'For sale — no price set yet'}
            </Text>
            {isOwner ? (
              <Text style={styles.saleBandText}>
                {item.costPrice == null
                  ? 'Add what a piece cost to see the profit.'
                  : (() => {
                      const m = unitMargin(item.salePrice, item.costPrice);
                      return `Costs ${formatRupees(item.costPrice)}${m != null ? ` · ${m >= 0 ? 'profit' : 'loss'} ${formatRupees(Math.abs(m))} a piece` : ''}`;
                    })()}
              </Text>
            ) : item.salePrice == null ? (
              <Text style={styles.saleBandText}>The owner sets the price before it can be sold.</Text>
            ) : null}
          </View>
        </View>
      ) : null}

      {item.addonUses.length > 0 || (isOwner && addons.length > 0) ? (
        <View style={styles.addonBand}>
          <View style={styles.addonHead}>
            <IconSparkle size={15} color="#B45309" />
            <Text style={[styles.addonTitle, styles.flex]}>
              {item.addonUses.length ? 'Used by add-ons' : 'Not used by any add-on'}
            </Text>
            {isOwner && addons.some((a) => !item.addonUses.some((u) => u.serviceId === a.id)) ? (
              <Pressable onPress={() => onLink(null)} hitSlop={8} accessibilityRole="button" style={({ pressed }) => pressed && styles.pressed}>
                <Text style={styles.addonLink}>+ Link add-on</Text>
              </Pressable>
            ) : null}
          </View>
          {item.addonUses.length ? (
            item.addonUses.map((u) => (
              <Pressable
                key={u.serviceId}
                onPress={isOwner ? () => onLink(u.serviceId) : undefined}
                disabled={!isOwner}
                style={({ pressed }) => [styles.addonRow, pressed && styles.pressed]}
                accessibilityRole={isOwner ? 'button' : undefined}
                accessibilityHint={isOwner ? 'Change how much one wash takes, or unlink' : undefined}
              >
                <Text style={[styles.addonName, styles.flex]} numberOfLines={1}>
                  {u.name}
                </Text>
                <Text style={styles.addonQty}>{formatStock(u.quantity, item.unit)} a wash</Text>
                {isOwner ? <IconEdit size={13} color="#B45309" /> : null}
              </Pressable>
            ))
          ) : (
            <Text style={styles.addonText}>Link one and it comes off the shelf by itself each time a wash with it is paid.</Text>
          )}
          {item.addonUses.length ? (
            <Text style={styles.addonText}>Taken off by itself when the wash is paid; put back if that wash is voided.</Text>
          ) : null}
        </View>
      ) : null}

      {isOwner ? (
        <View style={styles.ownerRow}>
          <Pressable onPress={onEdit} style={({ pressed }) => [styles.linkBtn, pressed && styles.pressed]} accessibilityRole="button">
            <IconEdit size={14} color={colors.indigo} />
            <Text style={styles.linkText}>{item.forSale ? 'Edit item / price' : 'Edit name / alert'}</Text>
          </Pressable>
          <Pressable onPress={remove} style={({ pressed }) => [styles.linkBtn, styles.linkDanger, pressed && styles.pressed]} accessibilityRole="button">
            <IconTrash size={14} color={colors.danger} />
            <Text style={[styles.linkText, { color: colors.danger }]}>Remove</Text>
          </Pressable>
        </View>
      ) : null}

      <Text style={styles.historyTitle}>History</Text>
      {error ? (
        <Text style={styles.historyEmpty}>{error}</Text>
      ) : moves == null ? (
        <ActivityIndicator color={colors.indigo} />
      ) : moves.length === 0 ? (
        <Text style={styles.historyEmpty}>Nothing logged yet.</Text>
      ) : (
        <View style={styles.historyCard}>
          {moves.map((m, i) => (
            <HistoryRow key={m.id} move={m} unit={item.unit} last={i === moves.length - 1} />
          ))}
        </View>
      )}
    </BottomSheet>
  );
}

/** Owner: which add-on takes this item when its wash is paid, and how much one wash takes. */
function AddonLinkSheet({
  target,
  addons,
  onClose,
  onSaved,
}: {
  target: { item: StockItemView; serviceId: string | null } | null;
  addons: { id: string; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const item = target?.item ?? null;
  const editing = target?.serviceId ? (item?.addonUses.find((u) => u.serviceId === target.serviceId) ?? null) : null;
  const units = item ? entryUnitsFor(item.unit) : [];
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState<ExpenseUnit>('pcs');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    const small = entryUnitsFor(target.item.unit)[0]!;
    const existing = target.serviceId ? target.item.addonUses.find((u) => u.serviceId === target.serviceId) : null;
    setServiceId(target.serviceId);
    setUnit(small);
    // Shown in the small unit (50 ml, 30 g) — what a person measures out for one wash.
    setAmount(existing ? String(roundStock(target.item.unit === 'pcs' ? existing.quantity : existing.quantity * 1000)) : '');
    setError(null);
    setBusy(false);
  }, [target]);

  if (!item) return <BottomSheet visible={false} onClose={onClose} title="" />;
  const choices = addons.filter((a) => a.id === target?.serviceId || !item.addonUses.some((u) => u.serviceId === a.id));
  const entered = parseAmount(amount);
  const quantity = entered != null ? toStockQuantity(entered, unit, item.unit) : null;
  const wholeOk = item.unit !== 'pcs' || (quantity != null && Number.isInteger(quantity));
  const valid = serviceId != null && quantity != null && quantity > 0 && quantity <= 1000 && wholeOk;
  const name = addons.find((a) => a.id === serviceId)?.name ?? editing?.name ?? 'This add-on';

  const save = async () => {
    if (!valid || busy || quantity == null || !serviceId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.stock[':id'].addons.$put({ param: { id: item.id }, json: { serviceId, quantity } });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'Couldn’t save it.'));
      showToast(`${name} takes ${formatStock(quantity, item.unit)} a wash`);
      onSaved();
    } catch (e) {
      setError(e instanceof NetworkError ? 'Linking needs a connection.' : (e as Error).message);
      setBusy(false);
    }
  };

  const unlink = () => {
    if (!editing) return;
    showAlert(
      `Unlink ${editing.name}?`,
      `Washes with it stop taking ${item.name} off the shelf. What was already taken stays taken.`,
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Unlink',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusy(true);
              try {
                const res = await api.stock[':id'].addons[':serviceId'].$delete({ param: { id: item.id, serviceId: editing.serviceId } });
                if (!res.ok) throw new Error(await apiErrorMessage(res, 'Couldn’t unlink it.'));
                showToast(`${editing.name} unlinked`);
                onSaved();
              } catch (e) {
                setError(e instanceof NetworkError ? 'Unlinking needs a connection.' : (e as Error).message);
                setBusy(false);
              }
            })();
          },
        },
      ],
    );
  };

  return (
    <BottomSheet
      visible
      onClose={onClose}
      dismissable={!busy}
      title={editing ? editing.name : 'Link an add-on'}
      subtitle={`Uses ${item.name}`}
      footer={
        <View style={styles.footerRow}>
          {editing ? (
            <Pressable
              onPress={unlink}
              disabled={busy}
              style={({ pressed }) => [styles.actBtn, styles.actGhost, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <IconTrash size={15} color={colors.danger} />
              <Text style={[styles.actText, { color: colors.danger }]}>Unlink</Text>
            </Pressable>
          ) : null}
          <View style={styles.flex}>
            <Button label={busy ? 'Saving…' : 'Save'} onPress={() => void save()} disabled={!valid || busy} />
          </View>
        </View>
      }
    >
      {!editing ? (
        <>
          <Text style={styles.fieldLabel}>Which add-on?</Text>
          {choices.length === 0 ? (
            <Text style={styles.historyEmpty}>Every add-on is already linked to this item.</Text>
          ) : (
            <View style={styles.addonChoices}>
              {choices.map((a) => {
                const on = a.id === serviceId;
                return (
                  <Pressable
                    key={a.id}
                    onPress={() => setServiceId(a.id)}
                    style={({ pressed }) => [styles.addonChoice, on && styles.addonChoiceOn, pressed && styles.pressed]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.addonChoiceText, on && styles.addonChoiceTextOn]}>{a.name}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </>
      ) : null}

      <Text style={styles.fieldLabel}>How much does one wash use?</Text>
      <AmountField value={amount} onChange={setAmount} units={units} unit={unit} onUnit={setUnit} autoFocus={editing != null} />
      {!wholeOk ? <Text style={styles.addonError}>Pieces are counted whole: 1, 2, 3…</Text> : null}
      {quantity != null && quantity > 1000 ? <Text style={styles.addonError}>That looks too large for one wash.</Text> : null}
      <Text style={styles.addonText}>
        {quantity != null && quantity > 0 && wholeOk
          ? `Each paid wash with ${name} takes ${formatStock(quantity, item.unit)} off ${item.name}${
              quantity < item.balance ? ` — about ${Math.floor(item.balance / quantity)} washes from what’s on the shelf now` : ''
            }.`
          : 'Taken off the shelf by itself when the wash is paid, and put back if a paid wash is voided.'}
      </Text>
      {error ? <Text style={styles.addonError}>{error}</Text> : null}
    </BottomSheet>
  );
}

/** Owner: add a new item (name, unit, what's on the shelf, alert level) or edit one. */
function ItemFormSheet({
  target,
  existing,
  onClose,
  onSaved,
}: {
  target: { item: StockItemView | null; name?: string } | null;
  existing: StockItemView[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = target?.item ?? null;
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<StockUnit>('l');
  const [openingText, setOpeningText] = useState('');
  const [openingUnit, setOpeningUnit] = useState<ExpenseUnit>('l');
  const [lowText, setLowText] = useState('');
  const [lowUnit, setLowUnit] = useState<ExpenseUnit>('l');
  const [forSale, setForSale] = useState(false);
  const [priceText, setPriceText] = useState('');
  const [costText, setCostText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    const item = target.item;
    const suggestion = STOCK_SUGGESTIONS.find((s) => s.name === target.name);
    const u = item?.unit ?? suggestion?.unit ?? 'l';
    const big = bigUnit(u);
    setName(item?.name ?? target.name ?? '');
    setUnit(u);
    setOpeningText('');
    setOpeningUnit(big);
    setLowText(item?.lowAt != null ? String(item.lowAt) : suggestion ? String(suggestion.lowAt) : '');
    setLowUnit(big);
    setForSale(item?.forSale ?? false);
    setPriceText(item?.salePrice != null ? String(item.salePrice / 100) : '');
    setCostText(item?.costPrice != null ? String(item.costPrice / 100) : '');
    setSaving(false);
    setError(null);
  }, [target]);

  const changeUnit = (u: StockUnit) => {
    setUnit(u);
    if (u !== 'pcs') setForSale(false);
    const big = bigUnit(u);
    setOpeningUnit(big);
    setLowUnit(big);
  };

  const trimmed = name.trim();
  const duplicate = existing.some((s) => s.id !== editing?.id && stockKey(s.name) === stockKey(trimmed));
  const opening = parseAmount(openingText);
  const low = parseAmount(lowText);
  const openingQty = opening != null ? toStockQuantity(opening, openingUnit, unit) : null;
  const lowQty = low != null ? toStockQuantity(low, lowUnit, unit) : null;
  const salePrice = parseRupees(priceText);
  const costPrice = parseRupees(costText);
  const sellable = unit === 'pcs';
  const priceBad = forSale && (Number.isNaN(salePrice) || Number.isNaN(costPrice));
  const margin = forSale ? unitMargin(salePrice != null && !Number.isNaN(salePrice) ? salePrice : null, costPrice != null && !Number.isNaN(costPrice) ? costPrice : null) : null;
  const missing = [
    trimmed.length < 2 ? 'Name' : null,
    !editing && openingText.trim() === '' ? 'On the shelf now' : null,
    lowText.trim() === '' ? 'Alert level' : null,
  ].filter((x): x is string => x != null);
  const canSave = missing.length === 0 && !duplicate && !priceBad;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      // Prices only travel while the item is for sale; turning it off keeps them for next time.
      const sale = forSale
        ? { forSale: true, salePrice: salePrice ?? null, costPrice: costPrice ?? null }
        : { forSale: false };
      const res = editing
        ? await api.stock[':id'].$patch({ param: { id: editing.id }, json: { name: trimmed, lowAt: lowQty, ...sale } })
        : await api.stock.$post({ json: { name: trimmed, unit, lowAt: lowQty, opening: openingQty ?? 0, ...sale } });
      if (!res.ok) throw new Error(await apiErrorMessage(res, 'Couldn’t save the item.'));
      showToast(editing ? 'Saved' : `${trimmed} added to stock`);
      onSaved();
    } catch (e) {
      setError(e instanceof NetworkError ? 'Setting up items needs a connection.' : (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      visible={target != null}
      onClose={onClose}
      title={editing ? 'Edit item' : 'Add stock item'}
      subtitle={editing ? `Counted in ${STOCK_UNIT_LABEL[editing.unit].toLowerCase()}` : 'Something the shop keeps, uses up or sells.'}
      dismissable={!saving}
      footer={
        <>
          <Button
            label={
              canSave
                ? editing
                  ? 'Save changes'
                  : 'Add to stock'
                : duplicate
                  ? 'Name already in stock'
                  : priceBad
                    ? 'Check the price'
                    : `${plural(missing.length, 'thing')} left`
            }
            size="lg"
            onPress={() => void save()}
            disabled={!canSave}
            loading={saving}
          />
          {!canSave && missing.length > 0 ? <Text style={styles.footMissing}>Still needed: {missing.join(', ')}</Text> : null}
        </>
      }
    >
      <View style={styles.fieldBlock}>
        <Text style={styles.fieldLabel}>
          Name <Text style={styles.required}>*</Text>
        </Text>
        <TextInput
          style={[styles.textInput, trimmed.length >= 2 && !duplicate && styles.inputOk, duplicate && styles.inputBad]}
          value={name}
          onChangeText={setName}
          placeholder="Foam shampoo"
          placeholderTextColor={colors.slate}
          maxLength={60}
          autoFocus={!editing && !target?.name}
        />
        <Text style={[styles.fieldHint, duplicate && { color: colors.danger }]}>
          {duplicate ? 'There’s already an item with this name.' : 'Use the same name you write on expenses, so purchases add up here.'}
        </Text>
      </View>

      {!editing ? (
        <View style={styles.fieldBlock}>
          <Text style={styles.fieldLabel}>
            Counted in <Text style={styles.required}>*</Text>
          </Text>
          <Tabs items={STOCK_UNITS.map((u) => ({ key: u, label: STOCK_UNIT_LABEL[u] }))} value={unit} onChange={changeUnit} label="Counted in" />
          <Text style={styles.fieldHint}>Liquids in litres, powders in kg, cloths and bill books in pieces.</Text>
        </View>
      ) : null}

      {!editing ? (
        <View style={styles.fieldBlock}>
          <Text style={styles.fieldLabel}>
            On the shelf now <Text style={styles.required}>*</Text>
          </Text>
          <AmountField value={openingText} onChange={setOpeningText} units={entryUnitsFor(unit)} unit={openingUnit} onUnit={setOpeningUnit} />
          <Text style={styles.fieldHint}>Type 0 if you have none yet.</Text>
        </View>
      ) : null}

      <View style={styles.fieldBlock}>
        <Text style={styles.fieldLabel}>
          Warn me when it’s down to <Text style={styles.required}>*</Text>
        </Text>
        <AmountField value={lowText} onChange={setLowText} units={entryUnitsFor(unit)} unit={lowUnit} onUnit={setLowUnit} />
        <Text style={styles.fieldHint}>
          {lowQty != null && lowQty > 0
            ? `At ${formatStock(lowQty, unit)} or less it moves to “Buy soon” and More shows a badge.`
            : 'Enough to last until the next purchase arrives — about a week’s use.'}
        </Text>
      </View>

      {sellable ? (
        <View style={styles.fieldBlock}>
          <Pressable
            onPress={() => setForSale((v) => !v)}
            style={[styles.saleToggle, forSale && styles.saleToggleOn]}
            accessibilityRole="switch"
            accessibilityState={{ checked: forSale }}
          >
            <View style={[styles.tipIcon, forSale && { backgroundColor: colors.indigoTile }]}>
              <IconTag size={16} color={forSale ? colors.white : colors.indigoTile} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.saleToggleTitle}>Sell to customers</Text>
              <Text style={styles.fieldHint}>Shows it in Sell products, under its own brand name.</Text>
            </View>
            <Switch
              value={forSale}
              onValueChange={setForSale}
              trackColor={{ false: colors.border, true: colors.indigoTile }}
              thumbColor={forSale ? colors.indigoTile : colors.white}
            />
          </Pressable>
        </View>
      ) : null}

      {sellable && forSale ? (
        <View style={styles.priceRow}>
          <View style={[styles.fieldBlock, styles.flex]}>
            <Text style={styles.fieldLabel}>Selling price (₹)</Text>
            <TextInput
              style={[styles.textInput, Number.isNaN(salePrice) && styles.inputBad]}
              value={priceText}
              onChangeText={(t) => setPriceText(t.replace(/[^0-9.]/g, ''))}
              placeholder="Set later"
              placeholderTextColor={colors.slate}
              keyboardType="decimal-pad"
              maxLength={8}
            />
            <Text style={styles.fieldHint}>For one piece. Can’t be sold until it’s set.</Text>
          </View>
          <View style={[styles.fieldBlock, styles.flex]}>
            <Text style={styles.fieldLabel}>It cost you (₹)</Text>
            <TextInput
              style={[styles.textInput, Number.isNaN(costPrice) && styles.inputBad]}
              value={costText}
              onChangeText={(t) => setCostText(t.replace(/[^0-9.]/g, ''))}
              placeholder="Optional"
              placeholderTextColor={colors.slate}
              keyboardType="decimal-pad"
              maxLength={8}
            />
            <Text style={styles.fieldHint}>
              {margin != null ? `${margin >= 0 ? 'Profit' : 'Loss'} ${formatRupees(Math.abs(margin))} a piece` : 'Only you see this, for the profit.'}
            </Text>
          </View>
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
  ideaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  ideaWrap: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm, marginTop: spacing.sm },
  emptyBody: look.emptyBody,
  emptyTitle: look.emptyTitle,
  emptyIcon: look.emptyIcon,
  emptyCard: look.emptyCard,
  noticeText: look.noticeText,
  notice: look.notice,
  flex: { flex: 1 },
  alignEnd: { alignItems: 'flex-end' },
  scroll: { paddingBottom: spacing.xxl, gap: spacing.lg },
  pressed: { opacity: 0.75 },
  loader: { marginTop: spacing.lg },
  strike: { textDecorationLine: 'line-through' },
  ideaText: { ...typography.label, fontSize: 13, color: colors.ink, fontWeight: '600' },


  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: spacing.md },
  levelPillText: { ...typography.caption, fontSize: 12, fontWeight: '700', letterSpacing: 0 },
  track: { backgroundColor: colors.surface, position: 'relative', borderRadius: 3, overflow: 'hidden' },
  trackFill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  trackMark: { position: 'absolute', width: 2, borderRadius: 1, backgroundColor: colors.ink, opacity: 0.4, marginLeft: -1 },

  tipCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    marginHorizontal: spacing.md,
    padding: spacing.md,
    borderRadius: 18,
    backgroundColor: colors.indigoPale,
  },
  tipIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  saleBand: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm + 2, borderRadius: 14, backgroundColor: colors.indigoPale },
  saleBandTitle: { ...typography.body, fontSize: 13.5, fontWeight: '800', color: colors.indigoTile },
  saleBandText: { ...typography.caption, fontSize: 12.5, color: colors.indigoTile, letterSpacing: 0 },
  saleToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    padding: spacing.sm + 4,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  saleToggleOn: { borderColor: colors.indigoMist, backgroundColor: colors.surface },
  saleToggleTitle: { ...typography.body, fontSize: 14, fontWeight: '800', color: colors.ink },
  priceRow: { flexDirection: 'row', gap: spacing.sm + 2 },
  tipText: { ...typography.body, flex: 1, fontSize: 13, color: colors.indigo },

  // Sheets: shared fields
  fieldBlock: { gap: 6 },
  fieldLabel: { ...typography.caption, fontSize: 13, color: colors.slateDeep, fontWeight: '700', letterSpacing: 0 },
  fieldHint: { ...typography.caption, fontSize: 12, color: colors.slate, letterSpacing: 0 },
  required: { color: colors.danger },
  textInput: {
    ...typography.body,
    height: 50,
    paddingHorizontal: spacing.md,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    fontSize: 16,
    color: colors.ink,
  },
  inputOk: { borderColor: colors.indigoTile, backgroundColor: colors.white },
  inputBad: { borderColor: colors.danger },
  footMissing: { ...typography.caption, fontSize: 12, color: colors.amberDeep, textAlign: 'center', marginTop: 6, letterSpacing: 0 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  errorText: { ...typography.caption, flex: 1, fontSize: 12.5, color: colors.danger, letterSpacing: 0 },
  amountStage: { padding: spacing.sm + 2, gap: spacing.sm, borderRadius: 20, backgroundColor: colors.surface, alignItems: 'center' },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  amountInput: { ...typography.display, minWidth: 60, fontSize: 40, color: colors.ink, textAlign: 'center', paddingVertical: 0 },
  amountUnit: { ...typography.label, fontSize: 17, color: colors.slateDeep, fontWeight: '700' },
  unitTabs: { alignSelf: 'stretch' },
  quickRow: { flexDirection: 'row', gap: spacing.sm },
  quickChip: {
    flex: 1,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickChipOn: { borderColor: colors.indigoTile, backgroundColor: colors.indigoPale },
  quickText: { ...typography.label, fontSize: 13.5, color: colors.ink, fontWeight: '700' },
  quickTextOn: { color: colors.indigo, fontWeight: '800' },
  preview: { borderRadius: 18, padding: spacing.md, gap: 6 },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  previewLabel: { ...typography.caption, fontSize: 11.5, color: colors.slateDeep, letterSpacing: 0 },
  previewNow: { ...typography.heading, fontSize: 18, color: colors.slateDeep },
  previewArrow: { ...typography.heading, fontSize: 20 },
  previewAfter: { ...typography.heading, fontSize: 22 },
  previewWarn: { ...typography.caption, fontSize: 12.5, fontWeight: '700', letterSpacing: 0 },
  previewNote: { ...typography.caption, fontSize: 12.5, color: colors.slateDeep, letterSpacing: 0 },

  // Item sheet
  footerRow: { flexDirection: 'row', gap: spacing.sm },
  actBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 54, borderRadius: 18, paddingHorizontal: spacing.md },
  actGhost: { flex: 1, backgroundColor: colors.white, borderWidth: 1, borderColor: '#D3DBF5' },
  actText: { ...typography.bodyStrong, fontSize: 15 },
  detailHero: { backgroundColor: colors.indigoPale, borderRadius: 20, padding: spacing.md, gap: spacing.sm },
  detailTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  detailLabel: { ...typography.caption, fontSize: 12, color: colors.slateDeep, letterSpacing: 0 },
  detailBalance: { ...typography.display, fontSize: 34, letterSpacing: -0.5 },
  detailChip: { paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.75)', justifyContent: 'center' },
  detailHint: { ...typography.caption, fontSize: 12, fontWeight: '600', letterSpacing: 0 },
  statRow: { flexDirection: 'row', gap: spacing.sm },
  stat: { flex: 1, padding: spacing.sm + 2, borderRadius: 16, backgroundColor: colors.surface, gap: 2 },
  statLabel: { ...typography.caption, fontSize: 11.5, color: colors.slateDeep, letterSpacing: 0 },
  statValue: { ...typography.heading, fontSize: 16, color: colors.ink },
  giftBand: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm + 2, borderRadius: 14, backgroundColor: '#FCE7F3' },
  giftBandText: { ...typography.caption, flex: 1, fontSize: 12.5, color: '#9D174D', letterSpacing: 0 },
  ownerRow: { flexDirection: 'row', gap: spacing.sm },
  addonBand: { gap: 6, padding: spacing.sm + 2, borderRadius: 14, backgroundColor: '#FFF7E6' },
  addonHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  addonTitle: { ...typography.body, fontSize: 13.5, fontWeight: '800', color: '#92400E' },
  addonLink: { ...typography.caption, fontSize: 13, fontWeight: '800', color: '#B45309', letterSpacing: 0 },
  addonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 8,
    paddingHorizontal: spacing.sm,
    borderRadius: 10,
    backgroundColor: colors.white,
    minHeight: 40,
  },
  addonName: { ...typography.body, fontSize: 14, fontWeight: '700', color: colors.ink },
  addonQty: { ...typography.caption, fontSize: 13, fontWeight: '800', color: '#B45309', letterSpacing: 0 },
  addonText: { ...typography.caption, fontSize: 12.5, color: '#92400E', letterSpacing: 0 },
  addonError: { ...typography.caption, fontSize: 12.5, color: colors.danger, letterSpacing: 0, marginTop: 4 },
  addonChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  addonChoice: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#D3DBF5',
    backgroundColor: colors.white,
    minHeight: 40,
    justifyContent: 'center',
  },
  addonChoiceOn: { backgroundColor: '#243189', borderColor: '#243189' },
  addonChoiceText: { ...typography.label, fontSize: 14, color: colors.ink, fontWeight: '700' },
  addonChoiceTextOn: { color: colors.white },
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 42,
    borderRadius: 13,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: '#D3DBF5',
  },
  linkDanger: { backgroundColor: '#FEF2F2' },
  linkText: { ...typography.label, fontSize: 13, color: colors.indigo, fontWeight: '700' },
  historyTitle: { ...typography.heading, fontSize: 16, color: colors.ink, marginTop: spacing.xs },
  historyEmpty: { ...typography.body, fontSize: 13.5, color: colors.slate },
  historyCard: { backgroundColor: colors.white, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: spacing.md, paddingBottom: spacing.xs },
  histRow: { flexDirection: 'row', gap: spacing.sm + 2 },
  histRail: { alignItems: 'center', width: 30 },
  histIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  histLine: { flex: 1, width: 2, backgroundColor: colors.border, marginVertical: 2 },
  histBody: { paddingBottom: spacing.md, gap: 2 },
  histTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  histKind: { ...typography.bodyStrong, flex: 1, fontSize: 14, color: colors.ink, fontWeight: '700' },
  histQty: { ...typography.heading, fontSize: 15 },
  histMeta: { ...typography.caption, fontSize: 12, color: colors.slateDeep, letterSpacing: 0 },
  histNote: { ...typography.caption, fontSize: 12, color: colors.slate, fontStyle: 'italic', letterSpacing: 0 },
  expenseTag: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 4,
    paddingHorizontal: 9,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.tealPale,
  },
  expenseTagText: { ...typography.caption, fontSize: 11.5, color: colors.tealDeep, fontWeight: '700', letterSpacing: 0 },
  expenseDeleted: { ...typography.caption, fontSize: 11, color: colors.danger, fontWeight: '800', letterSpacing: 0 },
});
