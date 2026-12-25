import React, { useDeferredValue, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { NO_NAME, isFullPlate, normalizePhone, normalizeRegistration } from '@mana/domain';
import { IconClose, IconSearch, IconUserPlus, PhoneField, TextField, colors, formatPhone, typography } from '@mana/ui';
import { NumberPlate } from '../NumberPlate';
import { look } from '../page/look';
import { findPeople, usePeople } from '../customers/people';

/** Who a card is being sold to. */
export interface Buyer {
  /** Null for someone new, or while their number is being typed. */
  id: string | null;
  phone: string;
  name: string;
  /** What we have saved for them. */
  saved: { name: string | null; phone: string | null } | null;
  /** Change the saved name to `name`. */
  rename?: boolean;
}

const real = (name: string | null | undefined) => (name && name.trim() && name !== NO_NAME ? name.trim() : null);

/** Finding the customer in one tap: the last to come are there already, or a name, mobile or part of a plate. */
export function BuyerSearch({ onPick, onNew }: { onPick: (b: Buyer, plate: string | null) => void; onNew: (b: Buyer, plate: string | null) => void }) {
  const people = usePeople();
  const [query, setQuery] = useState('');
  const asked = useDeferredValue(query);
  const found = useMemo(() => findPeople(people, asked).slice(0, asked.trim() ? 8 : 4), [people, asked]);
  const tight = asked.replace(/[\s-]+/g, '').toLowerCase();

  const addNew = () => {
    const digits = normalizePhone(query);
    const reg = normalizeRegistration(query);
    const isPlate = isFullPlate(reg);
    // Only digits: a mobile, whole or part. Anything else is their name.
    const isPhone = !isPlate && /^[\d\s+-]+$/.test(query) && digits.length >= 4;
    onNew({ id: null, phone: isPhone ? digits.slice(0, 10) : '', name: isPlate || isPhone ? '' : query.trim(), saved: null }, isPlate ? reg : null);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.search}>
        <IconSearch size={20} color={colors.indigoTile} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Name, mobile or car number"
          placeholderTextColor={colors.slate}
          style={styles.input}
          autoCorrect={false}
          accessibilityLabel="Find the customer"
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear">
            <IconClose size={16} color={colors.slateDeep} />
          </Pressable>
        ) : null}
      </View>
      <View style={[look.card, styles.list]}>
        {found.map((p) => {
          const hit = tight ? p.plates.find((x) => x.toLowerCase().includes(tight)) : undefined;
          const plate = hit ?? p.plates[0];
          return (
            <Pressable
              key={p.id}
              onPress={() => onPick({ id: p.id, phone: p.phone ?? '', name: real(p.name) ?? '', saved: { name: real(p.name), phone: p.phone } }, hit ?? null)}
              style={({ pressed }) => [look.row, look.divider, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`${p.name}, ${p.plates.join(', ')}`}
            >
              <View style={styles.copy}>
                <Text style={look.rowTitle} numberOfLines={1}>
                  {real(p.name) ?? 'No name'}
                </Text>
                <Text style={look.rowMeta}>{p.phone ? formatPhone(p.phone) : 'No mobile number'}</Text>
              </View>
              {plate ? <NumberPlate number={plate} size="sm" /> : null}
              {p.plates.length > 1 ? <Text style={look.rowMeta}>+{p.plates.length - 1}</Text> : null}
            </Pressable>
          );
        })}
        <Pressable onPress={addNew} style={({ pressed }) => [look.row, pressed && styles.pressed]} accessibilityRole="button">
          <View style={styles.newIcon}>
            <IconUserPlus size={19} color={colors.indigo} />
          </View>
          <Text style={[look.rowTitle, styles.newText]}>New customer</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** The customer picked, or the few words a new one needs. */
export function BuyerCard({ buyer, looking, onChange, onClear }: { buyer: Buyer; looking: boolean; onChange: (b: Buyer) => void; /** Left out when it can only be them. */ onClear?: () => void }) {
  const askPhone = !buyer.saved?.phone;
  const askName = !buyer.saved?.name;
  /** The number came with them: only the name is left to type. */
  const [nameNext] = useState(() => !buyer.id && buyer.phone.length === 10 && !buyer.name);
  return (
    <View style={look.panel}>
      <View style={styles.head}>
        <View style={styles.copy}>
          <Text style={styles.name} numberOfLines={1}>
            {buyer.saved ? (buyer.rename ? buyer.name : (buyer.saved.name ?? 'No name yet')) : 'New customer'}
          </Text>
          {buyer.saved?.phone ? <Text style={look.rowMeta}>{formatPhone(buyer.saved.phone)}</Text> : null}
        </View>
        {looking ? <ActivityIndicator color={colors.indigo} /> : null}
        {onClear ? (
          <Pressable onPress={onClear} hitSlop={8} style={({ pressed }) => [styles.change, pressed && styles.pressed]} accessibilityRole="button">
            <Text style={styles.changeText}>Change</Text>
          </Pressable>
        ) : null}
      </View>
      {askPhone ? (
        <PhoneField
          digits={buyer.phone}
          onChangeDigits={(phone) => onChange({ ...buyer, phone })}
          normalize={normalizePhone}
          label="WhatsApp number"
          autoFocus={!buyer.phone}
        />
      ) : null}
      {askName ? (
        <TextField
          label="Name"
          required
          value={buyer.name}
          onChangeText={(name) => onChange({ ...buyer, name })}
          placeholder="Ravi Kumar"
          autoCapitalize="words"
          maxLength={80}
          autoFocus={nameNext}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 54,
    marginHorizontal: 16,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#D3DBF5',
    backgroundColor: colors.white,
  },
  input: { flex: 1, padding: 0, fontSize: 16.5, fontWeight: '600', color: colors.ink },
  list: { marginTop: 0 },
  copy: { flex: 1, minWidth: 0, gap: 1 },
  pressed: { opacity: 0.7, backgroundColor: colors.surface },
  newIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.indigoPale },
  newText: { color: colors.indigo },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { ...typography.heading, fontSize: 19, letterSpacing: -0.3, color: colors.ink },
  change: {
    height: 42,
    paddingHorizontal: 15,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#D3DBF5',
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changeText: { fontSize: 14.5, fontWeight: '700', color: colors.indigo },
});
