import React, { useCallback, useRef, useState } from 'react';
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
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { isValidPhone, normalizePhone, normalizeRegistration } from '@mana/domain';
import {
  Button,
  IconChevronRight,
  IconPlus,
  IconTrash,
  Notice,
  PhoneField,
  ScreenContainer,
  TextField,
  VehicleArt,
  colors,
  showAlert,
  showToast,
  spacing,
  typography,
} from '@mana/ui';
import { NumberPlate } from '../../components/NumberPlate';
import { PageHeader } from '../../components/page/PageHeader';
import { look } from '../../components/page/look';
import {
  isWalkInPlate,
  loadCustomer,
  send,
  tenDigits,
  type CustomerFile,
} from '../../components/customers/customerApi';
import {
  EMPTY_VEHICLE,
  VehicleFields,
  vehicleProblem,
  type VehicleDraft,
} from '../../components/customers/VehicleFields';
import { api } from '../../api/client';
import { useAuth } from '../../api/auth';
import { useDirectory } from '../../offline/DirectoryProvider';
import { vehicleSizeName } from '../../utils/jobs';
import type { RootStackParamList } from '../../navigation/RootNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'EditCustomer'>;

/**
 * Everything saved about a customer: name, number, their vehicles, and (owner) deleting them. Without
 * an id it adds a new customer with their first vehicle.
 */
export function EditCustomerScreen({ navigation, route }: Props) {
  const customerId = route.params?.customerId;
  const { isOwner } = useAuth();
  const directory = useDirectory();
  const [file, setFile] = useState<CustomerFile | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [vehicle, setVehicle] = useState<VehicleDraft>(EMPTY_VEHICLE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; customerId?: string } | null>(null);
  /** Filled once: coming back from a vehicle's page must not wipe what's being typed. */
  const filled = useRef(false);

  const load = useCallback(async () => {
    if (!customerId) return;
    const r = await loadCustomer(customerId);
    if (!r.ok || !r.body) return setFailed(r.ok ? 'This customer isn’t here any more.' : r.message);
    setFailed(null);
    setFile(r.body);
    if (!filled.current) {
      filled.current = true;
      setName(r.body.customer.name ?? '');
      setPhone(tenDigits(r.body.customer.phone));
    }
  }, [customerId]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const nameChanged = !!file && name.trim() !== (file.customer.name ?? '').trim();
  const phoneChanged = !!file && phone !== tenDigits(file.customer.phone);
  const canSave = customerId ? nameChanged || phoneChanged : true;

  const save = async () => {
    if (!name.trim()) return setError({ message: 'Enter the name.' });
    if (phone && !isValidPhone(phone))
      return setError({ message: 'Enter all 10 digits of the mobile number, or leave it empty.' });
    if (!customerId) {
      const problem = vehicleProblem(vehicle);
      if (problem) return setError({ message: problem });
    }
    setBusy(true);
    setError(null);
    const r = customerId
      ? await send<unknown>(
          () =>
            api.customers[':id'].$patch({
              param: { id: customerId },
              json: {
                ...(nameChanged ? { name: name.trim() } : {}),
                ...(phoneChanged ? { phone: phone || null } : {}),
              },
            }),
          'Couldn’t save.',
        )
      : await send<{ customer?: { id: string } }>(
          () =>
            api.customers.$post({
              json: {
                name: name.trim(),
                phone: phone || null,
                vehicle: {
                  registrationNumber: normalizeRegistration(vehicle.plate),
                  vehicleTypeId: vehicle.typeId!,
                  ...(vehicle.make && vehicle.model ? { make: vehicle.make, model: vehicle.model } : {}),
                },
              },
            }),
          'Couldn’t add the customer.',
        );
    setBusy(false);
    if (!r.ok) return setError(r);
    void directory.refresh({ force: true });
    showToast(customerId ? 'Saved' : `${name.trim()} added`);
    const added = customerId ? undefined : (r.body as { customer?: { id: string } }).customer?.id;
    if (added) navigation.replace('CustomerProfile', { customerId: added });
    else navigation.goBack();
  };

  const remove = () => {
    if (!customerId || !file) return;
    const who = file.customer.name?.trim() || 'this customer';
    showAlert(
      `Delete ${who}?`,
      'Their number and vehicles are removed. Old washes and bills stay in the reports. This can’t be undone.',
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            void (async () => {
              setBusy(true);
              setError(null);
              const r = await send<unknown>(
                () => api.customers[':id'].$delete({ param: { id: customerId } }),
                'Couldn’t delete the customer.',
              );
              setBusy(false);
              if (!r.ok) return setError(r);
              void directory.refresh({ force: true });
              showToast(`${who} deleted`);
              // Past their profile, which is gone, to the page it was opened from.
              const { routes } = navigation.getState();
              const under = routes[routes.length - 2];
              navigation.pop(under?.name === 'CustomerProfile' && routes.length > 2 ? 2 : 1);
            })(),
        },
      ],
      { icon: <IconTrash size={26} color={colors.danger} /> },
    );
  };

  const vehicles = file?.vehicles.filter((v) => !isWalkInPlate(v.registrationNumber)) ?? [];
  const waiting = customerId && !file;

  return (
    <ScreenContainer noPadding edges={['bottom']}>
      <PageHeader title={customerId ? 'Edit customer' : 'New customer'} onBack={() => navigation.goBack()} foot />
      {waiting ? (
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
      ) : (
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.card}>
              <TextField
                label="Name"
                value={name}
                onChangeText={(t) => {
                  setName(t);
                  setError(null);
                }}
                placeholder="Ravi Kumar"
                autoCapitalize="words"
                maxLength={60}
              />
              <PhoneField
                digits={phone}
                onChangeDigits={(d) => {
                  setPhone(d);
                  setError(null);
                }}
                normalize={normalizePhone}
                hint={phone ? 'WhatsApp messages and bills go here.' : 'Empty is fine. Then no WhatsApp messages go.'}
              />
            </View>

            {customerId ? (
              <>
                <Text style={look.section}>Vehicles</Text>
                <View style={look.card}>
                  {vehicles.map((v) => {
                    const type = { name: v.vehicleType.name, category: v.vehicleType.category };
                    return (
                      <Pressable
                        key={v.id}
                        onPress={() => navigation.navigate('EditVehicle', { customerId, vehicleId: v.id })}
                        style={({ pressed }) => [look.row, look.divider, pressed && styles.pressed]}
                        accessibilityRole="button"
                        accessibilityLabel={`Edit ${v.registrationNumber}`}
                      >
                        <VehicleArt {...type} style={styles.art} />
                        <View style={styles.copy}>
                          <NumberPlate number={v.registrationNumber} />
                          <Text style={look.rowMeta} numberOfLines={1}>
                            {vehicleSizeName(type)}
                          </Text>
                        </View>
                        <IconChevronRight size={18} color={colors.indigoTile} />
                      </Pressable>
                    );
                  })}
                  <Pressable
                    onPress={() => navigation.navigate('EditVehicle', { customerId })}
                    style={({ pressed }) => [look.row, pressed && styles.pressed]}
                    accessibilityRole="button"
                  >
                    <View style={[styles.art, styles.add]}>
                      <IconPlus size={22} color={colors.indigoTile} />
                    </View>
                    <Text style={styles.addText}>Add a vehicle</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <Text style={look.section}>Vehicle</Text>
                <View style={styles.card}>
                  <VehicleFields
                    value={vehicle}
                    onChange={(v) => {
                      setVehicle(v);
                      setError(null);
                    }}
                  />
                </View>
              </>
            )}

            {customerId && isOwner ? (
              <Pressable
                onPress={remove}
                disabled={busy}
                style={({ pressed }) => [styles.delete, pressed && styles.pressedSoft]}
                accessibilityRole="button"
              >
                <IconTrash size={19} color={colors.danger} />
                <Text style={styles.deleteText}>Delete customer</Text>
              </Pressable>
            ) : null}
          </ScrollView>
          <View style={look.footer}>
            {error ? (
              <View style={styles.errorBox}>
                <Notice tone="danger">{error.message}</Notice>
                {error.customerId && error.customerId !== customerId ? (
                  <Button
                    label="Open that customer"
                    variant="secondary"
                    onPress={() => navigation.push('CustomerProfile', { customerId: error.customerId! })}
                  />
                ) : null}
              </View>
            ) : null}
            <Button
              label={customerId ? 'Save' : 'Add customer'}
              size="lg"
              loading={busy}
              disabled={!canSave}
              onPress={() => void save()}
            />
          </View>
        </KeyboardAvoidingView>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.lg },
  body: { gap: 12, paddingTop: 2, paddingBottom: spacing.xl },
  card: { ...look.panel, gap: spacing.md, paddingVertical: 18 },
  art: { width: 74, height: 50, borderRadius: 15 },
  add: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.indigoPale },
  addText: { ...typography.bodyStrong, fontSize: 16, fontWeight: '700', color: colors.indigoTile },
  copy: { flex: 1, minWidth: 0, gap: 5 },
  pressed: { backgroundColor: colors.surface },
  pressedSoft: { opacity: 0.6 },
  delete: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, marginTop: 6 },
  deleteText: { ...typography.bodyStrong, fontSize: 15.5, fontWeight: '700', color: colors.danger },
  errorBox: { gap: 8 },
});
