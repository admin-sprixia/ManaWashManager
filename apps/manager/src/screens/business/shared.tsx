import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { InferResponseType } from 'hono/client';
import {
  BottomSheet,
  Button,
  FieldLabel,
  FieldMessage,
  TextField,
  colors,
  radius,
  showToast,
  spacing,
} from '@mana/ui';
import { rowTile } from '../../components/ScreenChrome';
import { PageHero } from '../../components/page/PageHero';
import { look } from '../../components/page/look';
import { BP_PER_PERCENT } from '@mana/domain';
import { api, apiErrorMessage, type ApiResponse } from '../../api/client';
import { NetworkError } from '../../api/network';

export type Catalog = InferResponseType<(typeof api)['business']['catalog']['$get'], 200>;
export type CatalogService = Catalog['services'][number];
export type CatalogClass = Catalog['classes'][number];

export const CARD_SHADOW = {
  shadowColor: '#0C1442',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 2,
} as const;


export function failure(e: unknown): string {
  return e instanceof NetworkError ? 'This needs a connection. Check your internet and try again.' : 'Something went wrong.';
}

export function plural(n: number, word: string): string {
  if (n === 1) return `${n} ${word}`;
  return `${n} ${word}${/(s|x|z|ch|sh)$/.test(word) ? 'es' : 's'}`;
}

/** What an HQ page is about, on the night under its PageHeader. */
export function CatalogHero({
  eyebrow,
  title,
  meta,
  chips,
  right,
}: {
  eyebrow: string;
  title: string;
  meta?: string;
  chips?: { label: string; value: string | number }[];
  right?: React.ReactNode;
}) {
  return <PageHero label={eyebrow} value={title} note={meta} right={right} stats={chips} />;
}

/** White rounded band of rows. */
export function Band({ children }: { children: React.ReactNode }) {
  return <View style={bandStyles.band}>{children}</View>;
}

export function BandRow({
  icon,
  iconBg,
  title,
  subtitle,
  right,
  last,
  muted,
  onPress,
}: {
  icon: React.ReactNode;
  iconBg: string;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  last?: boolean;
  muted?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      android_ripple={onPress ? { color: colors.waterPale } : undefined}
      style={({ pressed }) => [
        bandStyles.row,
        !last && bandStyles.divider,
        pressed && onPress && bandStyles.pressed,
        muted && bandStyles.muted,
      ]}
      accessibilityRole={onPress ? 'button' : undefined}
    >
      {rowTile(icon, iconBg)}
      <View style={bandStyles.copy}>
        <Text style={[bandStyles.title, muted && bandStyles.titleMuted]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={bandStyles.meta} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </Pressable>
  );
}

export function SectionTitle({ children }: { children: string }) {
  return <Text style={bandStyles.section}>{children}</Text>;
}

const bandStyles = StyleSheet.create({
  band: look.card,
  row: look.row,
  divider: look.divider,
  pressed: { backgroundColor: colors.surface },
  muted: { opacity: 0.72 },
  copy: { flex: 1, gap: 3, minWidth: 0 },
  title: look.rowTitle,
  titleMuted: { color: colors.slateDeep },
  meta: look.rowMeta,
  section: { ...look.section, marginTop: spacing.xs },
});

/**
 * The business catalog for an admin screen: loaded whenever the screen comes into view, and
 * `run` sends a change and reloads, so every screen shows what the server now holds.
 */
export function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.business.catalog.$get();
      if (!res.ok) {
        setError(
          res.status === 403
            ? 'Only HQ admins can change services and prices for every branch.'
            : await apiErrorMessage(res, 'Couldn’t load HQ’s services and prices.'),
        );
        return;
      }
      setCatalog(await res.json());
      setError(null);
    } catch (e) {
      setError(failure(e));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  /** Sends a change; resolves with an error message, or null once saved and reloaded. */
  const run = useCallback(
    async (call: () => Promise<ApiResponse>, done?: string): Promise<string | null> => {
      try {
        const res = await call();
        if (!res.ok) return apiErrorMessage(res, 'Couldn’t save that.');
        await load();
        if (done) showToast(done, 'success');
        return null;
      } catch (e) {
        return failure(e);
      }
    },
    [load],
  );

  return { catalog, error, load, run };
}

/** "15" for 1500 basis points, "-7.5" for -750. */
export const bpToText = (bp: number) => String(bp / BP_PER_PERCENT);
/** A typed percentage → basis points; null when it isn't a number. */
export function textToBp(text: string): number | null {
  const t = text.trim();
  if (!t) return 0;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * BP_PER_PERCENT) : null;
}
export const formatPercent = (bp: number) => `${bp > 0 ? '+' : ''}${bp / BP_PER_PERCENT}%`;
export const paiseToText = (paise: number | null | undefined) => (paise == null ? '' : String(paise / 100));

/** Pick any number of options; at least `min` stay picked. */
export function ToggleChips<T extends string>({
  label,
  options,
  value,
  onChange,
  min = 0,
  error,
  hint,
}: {
  label?: string;
  options: readonly { value: T; label: string }[];
  value: readonly T[];
  onChange: (next: T[]) => void;
  min?: number;
  error?: string | null;
  hint?: string;
}) {
  const toggle = (v: T) => {
    const on = value.includes(v);
    if (on && value.length <= min) return;
    onChange(on ? value.filter((x) => x !== v) : [...value, v]);
  };
  return (
    <View style={styles.group}>
      {label ? <FieldLabel>{label}</FieldLabel> : null}
      <View style={styles.chips}>
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <Pressable
              key={o.value}
              onPress={() => toggle(o.value)}
              style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && styles.pressed]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <FieldMessage error={error} hint={hint} />
    </View>
  );
}

/** Renames one thing: a text field, Save, and the server's answer under it. */
export function NameSheet({
  visible,
  title,
  label,
  initial,
  maxLength,
  onClose,
  onSave,
}: {
  visible: boolean;
  title: string;
  label: string;
  initial: string;
  maxLength: number;
  onClose: () => void;
  onSave: (name: string) => Promise<string | null>;
}) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!visible) return;
    setName(initial);
    setError(null);
    setBusy(false);
  }, [visible, initial]);

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) return setError('Enter a name.');
    setBusy(true);
    const message = await onSave(trimmed);
    setBusy(false);
    if (message) setError(message);
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      dismissable={!busy}
      title={title}
      footer={<Button label="Save" size="lg" loading={busy} onPress={() => void save()} />}
    >
      <TextField
        label={label}
        value={name}
        onChangeText={(t) => {
          setName(t);
          if (error) setError(null);
        }}
        maxLength={maxLength}
        autoFocus
        autoCapitalize="words"
        error={error}
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  group: { gap: 7 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  chipOn: { backgroundColor: colors.indigoTile, borderColor: colors.indigoTile },
  chipText: { fontSize: 14.5, fontWeight: '600', color: colors.slateDeep },
  chipTextOn: { color: colors.white },
  pressed: { opacity: 0.7 },
});
