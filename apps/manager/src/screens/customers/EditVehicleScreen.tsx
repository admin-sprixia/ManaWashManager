import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { normalizeRegistration } from '@mana/domain';
import {
  Avatar,
  Button,
  IconChevronRight,
  IconTrash,
  IconUsers,
  Notice,
  ScreenContainer,
  TextField,
  colors,
  formatPhone,
  showAlert,
  showToast,
  spacing,
  typography,
} from '@mana/ui';
import { PageHeader } from '../../components/page/PageHeader';
import { look } from '../../components/page/look';
import { loadCustomer, send, tenDigits, type CustomerVehicle } from '../../components/customers/customerApi';
import {
  EMPTY_VEHICLE,
  VehicleFields,
  vehicleProblem,
  type VehicleDraft,
} from '../../components/customers/VehicleFields';
import { NumberPlate } from '../../components/NumberPlate';
import { api } from '../../api/client';
import { useAuth } from '../../api/auth';
import { useDirectory } from '../../offline/DirectoryProvider';
import type { RootStackParamList } from '../../navigation/RootNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'EditVehicle'>;

/** One vehicle of a customer's: add it, correct it, move it to whose it really is, or delete it. */
export function EditVehicleScreen({ navigation, route }: Props) {
  const { customerId, vehicleId } = route.params;
  const { isOwner } = useAuth();
  const directory = useDirectory();
  const [saved, setSaved] = useState<CustomerVehicle | null>(null);
  const [count, setCount] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const [draft, setDraft] = useState<VehicleDraft>(EMPTY_VEHICLE);
  const [moving, setMoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; customerId?: string } | null>(null);

  const load = useCallback(async () => {
    if (!vehicleId) return;
    const r = await loadCustomer(customerId);
    const v = r.ok ? r.body?.vehicles.find((x) => x.id === vehicleId) : undefined;
    if (!v) return setFailed(r.ok ? 'This vehicle isn’t here any more.' : r.message);
    setFailed(null);
    setSaved(v);
    setCount(r.ok ? (r.body?.vehicles.length ?? 0) : 0);
    setDraft({
      plate: v.registrationNumber,
      typeId: v.vehicleTypeId ?? null,
      make: v.make ?? null,
      model: v.make ? (v.model ?? null) : null,
    });
  }, [customerId, vehicleId]);
  useEffect(() => void load(), [load]);

  const plate = normalizeRegistration(draft.plate);
  const changes = saved
    ? {
        ...(plate !== saved.registrationNumber ? { registrationNumber: plate } : {}),
        ...(draft.typeId && draft.typeId !== saved.vehicleTypeId ? { vehicleTypeId: draft.typeId } : {}),
        ...((draft.make ?? null) !== (saved.make ?? null) || (draft.model ?? null) !== (saved.model ?? null)
          ? { make: draft.make, model: draft.model }
          : {}),
      }
    : null;
  const nothing = !!changes && Object.keys(changes).length === 0;

  const done = (message: string) => {
    void directory.refresh({ force: true });
    showToast(message);
    navigation.goBack();
  };

  const save = async () => {
    const problem = vehicleProblem(draft);
    if (problem) return setError({ message: problem });
    setBusy(true);
    setError(null);
    const r = await send<unknown>(
      () =>
        vehicleId
          ? api.customers[':id'].vehicles[':vehicleId'].$patch({
              param: { id: customerId, vehicleId },
              json: changes ?? {},
            })
          : api.customers[':id'].vehicles.$post({
              param: { id: customerId },
              json: {
                registrationNumber: plate,
                vehicleTypeId: draft.typeId!,
                ...(draft.make && draft.model ? { make: draft.make, model: draft.model } : {}),
              },
            }),
      'Couldn’t save the vehicle.',
    );
    setBusy(false);
    if (!r.ok) return setError(r);
    done(vehicleId ? 'Saved' : `${plate} added`);
  };

  const act = async (
    request: () => Promise<{ ok: boolean; json(): Promise<unknown> }>,
    fallback: string,
    message: string,
  ) => {
    setBusy(true);
    setError(null);
    const r = await send<unknown>(request, fallback);
    setBusy(false);
    if (!r.ok) return setError(r);
    done(message);
  };

  const remove = () => {
    if (!saved || !vehicleId) return;
    showAlert(
      `Delete ${saved.registrationNumber}?`,
      `Old washes and bills stay in the reports.${count === 1 ? ' It’s their only vehicle, so they leave the customers list until one is added.' : ''}`,
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            void act(
              () => api.customers[':id'].vehicles[':vehicleId'].$delete({ param: { id: customerId, vehicleId } }),
              'Couldn’t delete the vehicle.',
              `${saved.registrationNumber} deleted`,
            ),
        },
      ],
      { icon: <IconTrash size={26} color={colors.danger} /> },
    );
  };

  const move = (to: { id: string; name: string }) => {
    if (!saved || !vehicleId) return;
    showAlert(`Move ${saved.registrationNumber} to ${to.name}?`, 'All its washes go to them too.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Move',
        onPress: () =>
          void act(
            () =>
              api.customers[':id'].vehicles[':vehicleId'].move.$post({
                param: { id: customerId, vehicleId },
                json: { toCustomerId: to.id },
              }),
            'Couldn’t move the vehicle.',
            `Moved to ${to.name}`,
          ),
      },
    ]);
  };

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <PageHeader
        title={moving ? 'Move to who?' : vehicleId ? 'Edit vehicle' : 'Add a vehicle'}
        onBack={() => (moving ? setMoving(false) : navigation.goBack())}
        foot
      />
      {vehicleId && !saved ? (
        <View style={styles.center}>
          {failed ? (
            <>
              <Text style={look.emptyBody}>{failed}</Text>
              <Button label="Try again" variant="secondary" onPress={() => void load()} />
            </>
          ) : (
            <ActivityIndicator color={colors.indigoTile} size="large" />
          )}
        </View>
      ) : moving && saved ? (
        <MoveList
          plate={saved.registrationNumber}
          from={customerId}
          busy={busy}
          error={error?.message ?? null}
          onPick={move}
        />
      ) : (
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.card}>
              <VehicleFields
                value={draft}
                onChange={(v) => {
                  setDraft(v);
                  setError(null);
                }}
              />
            </View>
            {vehicleId ? (
              <View style={look.card}>
                {isOwner ? (
                  <Row
                    icon={<IconUsers size={21} color={colors.indigoTile} />}
                    label="Move to another customer"
                    onPress={() => {
                      setError(null);
                      setMoving(true);
                    }}
                    line
                  />
                ) : null}
                <Row
                  icon={<IconTrash size={21} color={colors.danger} />}
                  label="Delete vehicle"
                  danger
                  onPress={remove}
                />
              </View>
            ) : null}
          </ScrollView>
          <View style={look.footer}>
            {error ? <Notice tone="danger">{error.message}</Notice> : null}
            {error?.customerId && error.customerId !== customerId ? (
              <Button
                label="Open that customer"
                variant="secondary"
                onPress={() => navigation.push('CustomerProfile', { customerId: error.customerId! })}
              />
            ) : null}
            <Button
              label={vehicleId ? 'Save' : 'Add vehicle'}
              size="lg"
              loading={busy}
              disabled={nothing}
              onPress={() => void save()}
            />
          </View>
        </KeyboardAvoidingView>
      )}
    </ScreenContainer>
  );
}

function Row({
  icon,
  label,
  danger,
  line,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  danger?: boolean;
  line?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [look.row, line && look.divider, pressed && styles.pressed]}
      accessibilityRole="button"
    >
      <View style={[styles.icon, danger && styles.iconDanger]}>{icon}</View>
      <Text style={[look.rowTitle, styles.flex, danger && styles.danger]}>{label}</Text>
      <IconChevronRight size={18} color={danger ? colors.danger : colors.indigoTile} />
    </Pressable>
  );
}

/** Finding the customer a vehicle really belongs to. */
function MoveList({
  plate,
  from,
  busy,
  error,
  onPick,
}: {
  plate: string;
  from: string;
  busy: boolean;
  error: string | null;
  onPick: (to: { id: string; name: string }) => void;
}) {
  const { entries } = useDirectory();
  const [query, setQuery] = useState('');
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const tight = q.replace(/\s+/g, '');
    const people = new Map<string, { id: string; name: string; phone: string | null; plates: string[] }>();
    for (const e of entries) {
      if (e.customerId === from || e.customerId.startsWith('local:')) continue;
      const text = `${e.customerName} ${e.customerPhone ?? ''} ${e.registrationNumber}`.toLowerCase();
      if (!text.includes(q) && !text.includes(tight)) continue;
      const p = people.get(e.customerId) ?? {
        id: e.customerId,
        name: e.customerName || 'No name',
        phone: e.customerPhone,
        plates: [],
      };
      p.plates.push(e.registrationNumber);
      people.set(e.customerId, p);
    }
    return [...people.values()].slice(0, 12);
  }, [entries, query, from]);
  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        <NumberPlate number={plate} size="lg" />
        <TextField
          label="Find the customer"
          value={query}
          onChangeText={setQuery}
          placeholder="Name, mobile or vehicle number"
          autoFocus
          autoCorrect={false}
        />
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </View>
      {found.length ? (
        <View style={look.card}>
          {found.map((p, i) => (
            <Pressable
              key={p.id}
              onPress={() => onPick(p)}
              disabled={busy}
              style={({ pressed }) => [look.row, i > 0 && look.dividerTop, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Avatar name={p.name} id={p.id} size={44} />
              <View style={styles.flex}>
                <Text style={look.rowTitle}>{p.name}</Text>
                <Text style={look.rowMeta} numberOfLines={1}>
                  {[p.phone ? formatPhone(tenDigits(p.phone)) : 'No number', ...p.plates].join(' · ')}
                </Text>
              </View>
              <IconChevronRight size={18} color={colors.indigoTile} />
            </Pressable>
          ))}
        </View>
      ) : query.trim().length >= 2 ? (
        <Text style={styles.none}>Nobody found. Check the name or number.</Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.lg },
  body: { gap: 12, paddingTop: 2, paddingBottom: spacing.xl },
  card: { ...look.panel, gap: spacing.md, paddingVertical: 18 },
  icon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.indigoPale,
  },
  iconDanger: { backgroundColor: colors.dangerPale },
  danger: { color: colors.danger },
  pressed: { backgroundColor: colors.surface },
  none: {
    ...typography.body,
    fontSize: 14.5,
    color: colors.slateDeep,
    textAlign: 'center',
    marginHorizontal: spacing.lg,
  },
});
