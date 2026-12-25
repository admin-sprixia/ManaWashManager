import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { isValidRegistration, normalizeRegistration } from '@mana/domain';
import { FieldLabel, TextField, colors, spacing, typography, vehicleSizeKey } from '@mana/ui';
import { api } from '../../api/client';
import { CacheKeys, readCache } from '../../offline/cache';
import { SizeGrid, sizeChoicesOf, type SizeType } from '../SizeGrid';
import { SelectField } from '../SelectField';

/** What's typed about one vehicle. A company and model saved earlier stay until the size changes. */
export interface VehicleDraft {
  plate: string;
  typeId: string | null;
  make: string | null;
  model: string | null;
}

export const EMPTY_VEHICLE: VehicleDraft = { plate: '', typeId: null, make: null, model: null };

/** What's still wrong with it, in plain words; null when it can be saved. */
export function vehicleProblem(v: VehicleDraft): string | null {
  if (!isValidRegistration(normalizeRegistration(v.plate))) return 'Enter the vehicle number, like AP39AB1234.';
  if (!v.typeId) return 'Pick the size.';
  return null;
}

interface Catalog {
  vehicleTypes: (SizeType & { active?: boolean })[];
  prices?: { vehicleTypeId: string }[];
}

/** This branch's vehicle types: the copy New Wash saved, then the server's. */
export function useVehicleTypes(): { types: SizeType[]; priced: ReadonlySet<string> | undefined; ready: boolean } {
  const [state, setState] = useState<{ types: SizeType[]; priced?: ReadonlySet<string>; ready: boolean }>({
    types: [],
    ready: false,
  });
  useEffect(() => {
    let alive = true;
    void (async () => {
      const saved = await readCache<Catalog>(CacheKeys.catalog);
      const priced = saved?.prices?.length ? new Set(saved.prices.map((p) => p.vehicleTypeId)) : undefined;
      if (alive && saved?.vehicleTypes?.length) setState({ types: saved.vehicleTypes, priced, ready: true });
      try {
        const res = await api.services['vehicle-types'].$get({ query: {} });
        const fresh = res.ok ? ((await res.json()) as SizeType[]) : null;
        if (alive && fresh) setState({ types: fresh, priced, ready: true });
      } catch {
        if (alive) setState((s) => ({ ...s, ready: true }));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  return { types: state.types, priced: state.priced, ready: state.ready };
}

/** A vehicle's number and its size, by picture. */
export function VehicleFields({ value, onChange }: { value: VehicleDraft; onChange: (next: VehicleDraft) => void }) {
  const { types, priced, ready } = useVehicleTypes();
  const choices = useMemo(() => sizeChoicesOf(types, priced), [types, priced]);
  const picked = types.find((t) => t.id === value.typeId) ?? null;
  const size = picked ? vehicleSizeKey(picked) : null;

  return (
    <View style={styles.form}>
      <TextField
        label="Vehicle number"
        value={value.plate}
        onChangeText={(t) => onChange({ ...value, plate: t.toUpperCase() })}
        placeholder="AP 39 AB 1234"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={15}
      />
      <View style={styles.block}>
        <FieldLabel>Size</FieldLabel>
        {!ready ? (
          <ActivityIndicator color={colors.indigoTile} style={styles.loading} />
        ) : choices.length ? (
          <SizeGrid
            choices={choices}
            value={size}
            onPick={(vt, key) => {
              // The same size again keeps its own type; another size drops a model that doesn't fit it.
              if (key !== size) onChange({ ...value, typeId: vt.id, make: null, model: null });
            }}
          />
        ) : (
          <Text style={styles.note}>The sizes didn’t load. Check the internet and open this page again.</Text>
        )}
        {picked && !size ? (
          <SelectField
            label="Vehicle type"
            options={types.map((t) => ({ value: t.id, label: t.name }))}
            value={value.typeId}
            onChange={(typeId) => onChange({ ...value, typeId, make: null, model: null })}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.md },
  block: { gap: 9 },
  loading: { marginVertical: spacing.lg },
  note: { ...typography.body, fontSize: 14, color: colors.slateDeep },
});
