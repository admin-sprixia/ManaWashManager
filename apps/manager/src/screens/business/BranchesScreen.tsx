import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { InferResponseType } from 'hono/client';
import {
  BottomSheet,
  Button,
  ChoiceChips,
  IconPlus,
  IconStore,
  IconTag,
  ScreenContainer,
  TextField,
  colors,
  radius,
  showAlert,
  spacing,
  typography,
} from '@mana/ui';
import { PageHero } from '../../components/page/PageHero';
import { look } from '../../components/page/look';
import { HeaderButton, PageHeader } from '../../components/page/PageHeader';
import { PRICE_BOOK_NAME_MAX } from '@mana/domain';
import { api } from '../../api/client';
import { formatRupees } from '../../utils/format';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { plural, useCatalog, type Catalog } from './shared';

type Props = NativeStackScreenProps<RootStackParamList, 'BusinessBranches'>;
type Book = Catalog['priceBooks'][number];
type Overview = InferResponseType<(typeof api)['business']['overview']['$get'], 200>;

const NO_BOOK = 'none';


function statusTone(status: string): { label: string; fg: string; bg: string } {
  if (status === 'paused') return { label: 'Paused', fg: colors.amberDeep, bg: colors.amberPale };
  if (status === 'closed') return { label: 'Closed', fg: colors.slateDeep, bg: colors.surface };
  return { label: 'Open', fg: colors.tealDeep, bg: colors.tealPale };
}

/** Today's and this month's numbers for every branch; quietly left out when offline. */
function useOverview() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const load = useCallback(async () => {
    try {
      const res = await api.business.overview.$get();
      if (res.ok) setOverview(await res.json());
    } catch {
      // Offline: keep the last numbers.
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  return { overview, reload: load };
}

/**
 * Mana Wash HQ's view of every branch: today's numbers, and which price book each uses.
 * Tap a branch to open it — status, owners and prices live on that screen.
 */
export function BranchesScreen({ navigation }: Props) {
  const { catalog, error, load, run } = useCatalog();
  const { overview, reload: reloadOverview } = useOverview();
  const [book, setBook] = useState<Book | 'new' | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  if (!catalog) {
    return (
      <ScreenContainer noPadding edges={['bottom']}>
        <PageHeader title="All branches" onBack={() => navigation.goBack()} />
        {error ? (
          <View style={styles.pad}>
            <Text style={styles.error}>{error}</Text>
            <Button label="Try again" variant="secondary" onPress={() => void load()} />
          </View>
        ) : (
          <ActivityIndicator color={colors.indigo} style={styles.loading} />
        )}
      </ScreenContainer>
    );
  }

  const defaultBook = catalog.priceBooks.find((b) => b.isDefault);
  const bookName = (id: string | null) =>
    (id ? catalog.priceBooks.find((b) => b.id === id)?.name : defaultBook?.name) ?? 'Default';
  const numbersOf = (id: string) => overview?.branches.find((b) => b.id === id);

  const live = overview?.branches.filter((b) => b.status !== 'closed') ?? [];
  const paused = catalog.branches.filter((b) => b.status === 'paused').length;
  const closed = catalog.branches.filter((b) => b.status === 'closed').length;
  const updating = catalog.branches.filter((b) => !b.upToDate).length;
  const needsAttention = paused > 0 || updating > 0;

  const total = live.reduce(
    (sum, b) => ({
      washes: sum.washes + b.today.washes,
      takings: sum.takings + b.today.takings,
      month: sum.month + b.month.takings,
      open: sum.open + b.openWashes,
    }),
    { washes: 0, takings: 0, month: 0, open: 0 },
  );

  const heroValue = needsAttention
    ? paused > 0
      ? `${plural(paused, 'branch')} paused`
      : `${plural(updating, 'menu')} updating`
    : `${plural(catalog.branches.length, 'branch')}`;
  const heroMeta = 'Tap a branch to reopen it or fix its prices.';

  const deleteBook = (b: Book) => {
    showAlert(`Delete ${b.name}?`, 'Its prices are deleted too. Branches using it must be moved to another book first.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            const message = await run(
              () => api.business['price-books'][':id'].$delete({ param: { id: b.id } }),
              'Price book deleted',
            );
            if (message) showAlert('Couldn’t delete', message);
            else setBook(null);
          })();
        },
      },
    ]);
  };

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([load(), reloadOverview()]);
    setRefreshing(false);
  };

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <PageHeader
        title="All branches"
        onBack={() => navigation.goBack()}
        right={
          <HeaderButton Icon={IconPlus} text="Branch" label="Open a branch" onPress={() => navigation.navigate('OpenBranch')} />
        }
      />

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.indigo}
            colors={[colors.indigo]}
          />
        }
      >
        <PageHero
          label={needsAttention ? 'Mana Wash HQ' : heroValue}
          value={needsAttention ? heroValue : overview ? formatRupees(total.takings) : '—'}
          note={needsAttention ? heroMeta : 'Paid today'}
          pill={needsAttention ? { label: 'Look', tone: 'warn' } : null}
          stats={[
            { label: 'Washes', value: overview ? total.washes : '—' },
            { label: 'In progress', value: overview ? total.open : '—' },
            { label: 'This month', value: overview ? formatRupees(total.month) : '—' },
          ]}
        />

        <Text style={styles.sectionLabel}>
          Branches
          {closed > 0 ? ` · ${closed} closed` : ''}
        </Text>
        <View style={styles.band}>
          {catalog.branches.map((b, i) => {
            const numbers = numbersOf(b.id);
            const tone = statusTone(b.status);
            const meta = [
              numbers ? `${formatRupees(numbers.today.takings)} today · ${numbers.today.washes} washes` : null,
              b.code,
              b.city,
              b.owners.length ? b.owners.map((o) => o.name).join(', ') : 'No owner',
              b.ownPrices > 0 ? `${bookName(b.priceBookId)} + ${b.ownPrices} own ${b.ownPrices === 1 ? 'price' : 'prices'}` : `${bookName(b.priceBookId)} prices`,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <Pressable
                key={b.id}
                onPress={() => navigation.navigate('BusinessBranch', { branchId: b.id })}
                android_ripple={{ color: colors.waterPale }}
                style={({ pressed }) => [
                  styles.row,
                  i < catalog.branches.length - 1 && styles.rowDivider,
                  pressed && styles.pressedRow,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`${b.name}, ${tone.label}`}
              >
                <View
                  style={[
                    styles.rowIcon,
                    {
                      backgroundColor:
                        b.status === 'active' ? colors.indigoPale : b.status === 'paused' ? colors.amberPale : colors.surface,
                    },
                  ]}
                >
                  <IconStore
                    size={18}
                    color={b.status === 'active' ? colors.indigo : b.status === 'paused' ? colors.amberDeep : colors.slate}
                  />
                </View>
                <View style={styles.rowCopy}>
                  <View style={styles.rowTitleLine}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {b.name}
                    </Text>
                    <View style={[styles.badge, { backgroundColor: !b.upToDate ? colors.amberPale : tone.bg }]}>
                      <Text style={[styles.badgeText, { color: !b.upToDate ? colors.amberDeep : tone.fg }]}>
                        {!b.upToDate ? 'Updating' : tone.label}
                      </Text>
                    </View>
                  </View>
                  {b.status !== 'active' && b.statusReason ? (
                    <Text style={styles.rowWarn} numberOfLines={1}>
                      {b.statusReason}
                    </Text>
                  ) : null}
                  <Text style={styles.rowMeta} numberOfLines={2}>
                    {meta}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.sectionLabel}>Price books</Text>
        <Text style={styles.help}>
          Most businesses need one. Add another when some branches charge different base prices.
        </Text>
        <View style={styles.band}>
          {catalog.priceBooks.map((b, i) => {
            const onBook = catalog.branches.filter((br) => (br.priceBookId ?? defaultBook?.id) === b.id);
            const using = onBook.length;
            const custom = onBook.filter((br) => br.ownPrices > 0).length;
            return (
              <Pressable
                key={b.id}
                onPress={() => setBook(b)}
                android_ripple={{ color: colors.waterPale }}
                style={({ pressed }) => [
                  styles.row,
                  i < catalog.priceBooks.length - 1 && styles.rowDivider,
                  pressed && styles.pressedRow,
                ]}
                accessibilityRole="button"
              >
                <View style={styles.rowIcon}>
                  <IconTag size={18} color={colors.indigo} />
                </View>
                <View style={styles.rowCopy}>
                  <View style={styles.rowTitleLine}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {b.name}
                    </Text>
                    {b.isDefault ? (
                      <View style={[styles.badge, { backgroundColor: colors.tealPale }]}>
                        <Text style={[styles.badgeText, { color: colors.tealDeep }]}>Default</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.rowMeta}>
                    {plural(using, 'branch')}
                    {custom > 0 ? ` · ${custom} with ${custom === 1 ? 'its' : 'their'} own prices` : ''}
                  </Text>
                </View>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => setBook('new')}
            android_ripple={{ color: colors.waterPale }}
            style={({ pressed }) => [styles.row, styles.rowDivider, pressed && styles.pressedRow]}
            accessibilityRole="button"
          >
            <View style={styles.rowIcon}>
              <IconPlus size={18} color={colors.indigo} />
            </View>
            <Text style={styles.addRowTitle}>Add a price book</Text>
          </Pressable>
        </View>

        <View style={styles.bottomPad} />
      </ScrollView>

      <BookSheet
        catalog={catalog}
        book={book === 'new' ? null : book}
        visible={book != null}
        onClose={() => setBook(null)}
        onDelete={book && book !== 'new' && !book.isDefault ? () => deleteBook(book) : undefined}
        onSave={async ({ name, copyFrom, makeDefault }) => {
          const message =
            book && book !== 'new'
              ? await run(
                  () =>
                    api.business['price-books'][':id'].$patch({
                      param: { id: book.id },
                      json: {
                        ...(name !== book.name ? { name } : {}),
                        ...(makeDefault ? { isDefault: true as const } : {}),
                      },
                    }),
                  'Price book saved',
                )
              : await run(() => api.business['price-books'].$post({ json: { name, copyFrom } }), 'Price book added');
          if (!message) setBook(null);
          return message;
        }}
      />
    </ScreenContainer>
  );
}

function BookSheet({
  catalog,
  book,
  visible,
  onClose,
  onSave,
  onDelete,
}: {
  catalog: Catalog;
  book: Book | null;
  visible: boolean;
  onClose: () => void;
  onSave: (values: { name: string; copyFrom: string | null; makeDefault: boolean }) => Promise<string | null>;
  onDelete?: () => void;
}) {
  const [name, setName] = useState('');
  const [copyFrom, setCopyFrom] = useState(NO_BOOK);
  const [makeDefault, setMakeDefault] = useState<'yes' | 'no'>('no');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setName(book?.name ?? '');
    setCopyFrom(catalog.priceBooks.find((b) => b.isDefault)?.id ?? NO_BOOK);
    setMakeDefault(book?.isDefault ? 'yes' : 'no');
    setErr(null);
    setBusy(false);
  }, [visible, book, catalog.priceBooks]);

  const save = async () => {
    if (!name.trim()) return setErr('Enter a name.');
    setBusy(true);
    setErr(null);
    const message = await onSave({
      name: name.trim(),
      copyFrom: copyFrom === NO_BOOK ? null : copyFrom,
      makeDefault: !book?.isDefault && makeDefault === 'yes',
    });
    setBusy(false);
    if (message) setErr(message);
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      dismissable={!busy}
      title={book ? book.name : 'New price book'}
      footer={
        <View style={styles.footer}>
          <Button label={book ? 'Save' : 'Add price book'} size="lg" loading={busy} onPress={() => void save()} />
          {onDelete ? <Button label="Delete price book" variant="ghost" disabled={busy} onPress={onDelete} /> : null}
        </View>
      }
    >
      <TextField
        label="Name"
        placeholder="Premium"
        value={name}
        onChangeText={setName}
        maxLength={PRICE_BOOK_NAME_MAX}
        autoCapitalize="words"
      />
      {book ? (
        book.isDefault ? (
          <Text style={styles.help}>Branches without a price book of their own use this one.</Text>
        ) : (
          <ChoiceChips
            label="Make it the default"
            options={[
              { value: 'yes', label: 'Yes' },
              { value: 'no', label: 'No' },
            ]}
            value={makeDefault}
            onChange={setMakeDefault}
          />
        )
      ) : (
        <ChoiceChips
          label="Start from"
          options={[
            { value: NO_BOOK, label: 'Empty' },
            ...catalog.priceBooks.map((b) => ({ value: b.id, label: `A copy of ${b.name}` })),
          ]}
          value={copyFrom}
          onChange={setCopyFrom}
        />
      )}
      {err ? <Text style={styles.error}>{err}</Text> : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    height: 22,
    justifyContent: 'center',
    flexShrink: 0,
  },
  rowTitle: look.rowTitle,
  rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowCopy: { flex: 1, gap: 3, minWidth: 0 },
  rowIcon: look.icon,
  rowDivider: look.divider,
  row: look.row,
  band: look.card,
  sectionLabel: look.section,
  scroll: { paddingBottom: spacing.xxl, gap: spacing.md },
  pad: { padding: spacing.md, gap: spacing.md },
  loading: { marginTop: spacing.xl },
  pressedRow: { backgroundColor: colors.surface },
  bottomPad: { height: spacing.lg },
  error: { ...typography.label, color: colors.danger },
  help: look.help,
  footer: { gap: spacing.xs },

  badgeText: { ...typography.caption, fontSize: 11, fontWeight: '800', letterSpacing: 0 },
  rowWarn: { ...typography.caption, fontSize: 12.5, color: colors.amberDeep, fontWeight: '600', letterSpacing: 0 },
  rowMeta: look.rowMeta,
  addRowTitle: { ...typography.bodyStrong, fontSize: 15, color: colors.indigo, fontWeight: '700' },
});
