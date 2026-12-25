import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  Button,
  IconClose,
  IconSearch,
  IconUserPlus,
  ScreenContainer,
  colors,
  spacing,
} from '@mana/ui';
import { HeaderButton, PageHeader } from '../../components/page/PageHeader';
import { look } from '../../components/page/look';
import { CustomerRow, type Person } from '../../components/customers/CustomerRow';
import { useVehicleTypes } from '../../components/customers/VehicleFields';
import { Tabs } from '../../components/page/Tabs';
import { findPeople, usePeople } from '../../components/customers/people';
import { useAuth } from '../../api/auth';
import { useDirectory } from '../../offline/DirectoryProvider';
import { formatRelativeDate, istDate } from '../../utils/format';
import type { RootStackParamList } from '../../navigation/RootNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'Customers'>;

type Show = 'all' | 'regular' | 'away';
type Row = { head: string } | { person: Person; when: string | null };

/** This many visits makes a regular; this many days without one, and they're missed. */
const REGULAR = 3;
const AWAY_DAYS = 30;

const shopDay = (iso: string) => new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 10);

/** Every customer of the branch, the latest first: look one up, open them, or add a new one. */
export function CustomersScreen({ navigation }: Props) {
  const { canManageTeam } = useAuth();
  const { refresh, syncing, ready } = useDirectory();
  const [query, setQuery] = useState('');
  const [pulling, setPulling] = useState(false);
  const [show, setShow] = useState<Show>('all');
  const { types } = useVehicleTypes();
  const typeById = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);
  const asked = useDeferredValue(query);

  useEffect(() => navigation.addListener('focus', () => void refresh()), [navigation, refresh]);

  const people = usePeople();

  const lists = useMemo(() => {
    const cut = istDate(AWAY_DAYS);
    return {
      all: people,
      regular: people.filter((p) => p.visits >= REGULAR),
      away: people.filter((p) => p.last != null && shopDay(p.last) < cut),
    };
  }, [people]);

  const rows = useMemo<Row[]>(() => {
    if (asked.trim()) {
      return findPeople(people, asked).map((person) => ({ person, when: person.last ? formatRelativeDate(person.last) : null }));
    }
    const today = istDate();
    const yesterday = istDate(1);
    const week = istDate(6);
    const out: Row[] = [];
    let under = '';
    for (const person of lists[show]) {
      const day = person.last ? shopDay(person.last) : '';
      const head = !day ? 'Not come yet' : day >= today ? 'Today' : day === yesterday ? 'Yesterday' : day >= week ? 'This week' : 'Earlier';
      if (head !== under) out.push({ head });
      under = head;
      out.push({ person, when: person.last && (head === 'This week' || head === 'Earlier') ? formatRelativeDate(person.last) : null });
    }
    return out;
  }, [people, lists, show, asked]);

  const open = useCallback((customerId: string) => navigation.navigate('CustomerProfile', { customerId }), [navigation]);
  const addNew = () => navigation.navigate('EditCustomer', undefined);
  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <PageHeader
        title="Customers"
        onBack={() => navigation.goBack()}
        foot
        right={
          canManageTeam ? <HeaderButton Icon={IconUserPlus} text="Add" label="Add a customer" onPress={addNew} /> : null
        }
      >
        <View style={styles.search}>
          <IconSearch size={20} color={colors.indigoTile} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Name, mobile or vehicle number"
            placeholderTextColor={colors.slate}
            style={styles.input}
            autoCorrect={false}
            accessibilityLabel="Find a customer"
          />
          {query ? (
            <Pressable onPress={() => setQuery('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear">
              <IconClose size={16} color={colors.slateDeep} />
            </Pressable>
          ) : null}
        </View>
        {query.trim() ? null : (
          <Tabs
            night
            label="Which customers"
            items={[
              { key: 'all' as const, label: 'All', count: lists.all.length },
              { key: 'regular' as const, label: 'Regular', count: lists.regular.length },
              { key: 'away' as const, label: 'Long gone', count: lists.away.length },
            ]}
            value={show}
            onChange={setShow}
            style={styles.tabs}
          />
        )}
      </PageHeader>
      <FlatList
        data={rows}
        keyExtractor={(r) => ('head' in r ? r.head : r.person.id)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        initialNumToRender={10}
        refreshing={pulling}
        onRefresh={() => {
          setPulling(true);
          void refresh({ force: true }).finally(() => setPulling(false));
        }}
        ListEmptyComponent={
          <View style={look.emptyCard}>
            <Text style={look.emptyTitle}>
              {query.trim() ? 'Nobody found' : !ready || syncing ? 'Loading customers…' : show === 'regular' ? 'No regulars yet' : show === 'away' ? 'Everyone came lately' : 'No customers yet'}
            </Text>
            {query.trim() ? <Text style={look.emptyBody}>Check the name or number.</Text> : null}
            {canManageTeam && ready && !syncing && (query.trim() || show === 'all') ? (
              <Button label="Add a customer" variant="secondary" onPress={addNew} />
            ) : null}
          </View>
        }
        renderItem={({ item: r }) =>
          'head' in r ? (
            <Text style={styles.head}>{r.head}</Text>
          ) : (
            <CustomerRow person={r.person} type={typeById.get(r.person.typeId)} when={r.when} onOpen={open} />
          )
        }
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 54,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: colors.white,
  },
  input: { flex: 1, padding: 0, fontSize: 16.5, fontWeight: '600', color: colors.ink },
  tabs: { marginTop: 8, marginBottom: -4 },
  list: { paddingTop: 4, paddingBottom: spacing.xl },
  head: { ...look.section, marginTop: 8, marginBottom: 10 },
});
