import React, { forwardRef } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors, typography } from '@mana/ui';
import { formatRelativeDate } from '../../utils/format';
import { maskPhone, ordinal } from '../../utils/customerSearch';
import type { DirectoryEntry } from '../../offline/directory';
import { NumberPlate } from '../NumberPlate';
import { GLASS, GLASS_ON, SOFT } from '../page/look';

interface PlateFieldProps extends TextInputProps {
  value: string;
  onChangeText: (t: string) => void;
  /** Asking the server about it. */
  checking: boolean;
  onClear: () => void;
  /** How most plates here start ("AP 40"): one tap types it. */
  starts: readonly string[];
}

/** The number plate at the top of New Wash: the first thing typed, and the only box that finds people. */
export const PlateField = forwardRef<TextInput, PlateFieldProps>(function PlateField(
  { value, onChangeText, checking, onClear, starts, ...input },
  ref,
) {
  return (
    <View style={styles.wrap}>
      <View style={styles.plate}>
        <View style={styles.band} />
        <TextInput
          ref={ref}
          value={value}
          onChangeText={onChangeText}
          placeholder="AP 40 AB 1234"
          placeholderTextColor="#B4BDDD"
          style={styles.input}
          autoCapitalize="characters"
          autoCorrect={false}
          disableFullscreenUI
          maxFontSizeMultiplier={1.1}
          {...input}
        />
        {checking ? <ActivityIndicator size="small" color={colors.indigoTile} style={styles.end} /> : null}
        {value && !checking ? (
          <Pressable onPress={onClear} hitSlop={12} style={styles.end} accessibilityRole="button" accessibilityLabel="Clear and start again">
            <Text style={styles.clear}>Clear</Text>
          </Pressable>
        ) : null}
      </View>
      {!value && starts.length ? (
        <View style={styles.starts}>
          {starts.map((s) => (
            <Pressable
              key={s}
              onPress={() => onChangeText(s)}
              style={({ pressed }) => [styles.start, pressed && styles.on]}
              accessibilityRole="button"
              accessibilityLabel={`Starts with ${s}`}
            >
              <Text style={styles.startText}>{`${s.slice(0, 2)} ${s.slice(2)}`}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
});

function lastSeen(lastVisit: string | null): string {
  if (!lastVisit) return 'first wash';
  const rel = formatRelativeDate(lastVisit);
  return /^\d/.test(rel) && !rel.includes('ago') ? `came on ${rel}` : `came ${rel.toLowerCase()}`;
}

/** Someone we know: their name, the plate and how often they come. */
export function KnownHeader({
  entry,
  vehicle,
  onEdit,
  onChange,
}: {
  entry: DirectoryEntry;
  /** "Hyundai Creta", or its size. */
  vehicle: string | null;
  onEdit: () => void;
  onChange: () => void;
}) {
  return (
    <View style={styles.known}>
      <View style={styles.knownTop}>
        <Text style={styles.name} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {entry.customerName || 'No name'}
        </Text>
        {[
          { text: 'Edit', label: 'Edit customer details', go: onEdit },
          { text: 'Change', label: 'Choose a different customer', go: onChange },
        ].map((b) => (
          <Pressable
            key={b.text}
            onPress={b.go}
            hitSlop={6}
            style={({ pressed }) => [styles.start, pressed && styles.on]}
            accessibilityRole="button"
            accessibilityLabel={b.label}
          >
            <Text style={styles.startText}>{b.text}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.knownRow}>
        <NumberPlate number={entry.registrationNumber} />
        <Text style={styles.vehicle} numberOfLines={1}>
          {vehicle}
        </Text>
      </View>
      <Text style={styles.meta} numberOfLines={1}>
        {[
          `${ordinal(entry.visitCount + 1)} visit`,
          lastSeen(entry.lastVisit),
          entry.customerPhone ? maskPhone(entry.customerPhone) : 'no mobile',
        ].join(' · ')}
      </Text>
    </View>
  );
}

/** Their other vehicles: a tap changes to it. */
export function OtherVehicles({ vehicles, onPick }: { vehicles: DirectoryEntry[]; onPick: (e: DirectoryEntry) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.others} keyboardShouldPersistTaps="handled">
      {vehicles.map((v) => (
        <Pressable
          key={v.registrationNumber}
          onPress={() => onPick(v)}
          hitSlop={8}
          style={({ pressed }) => pressed && styles.dim}
          accessibilityRole="button"
          accessibilityLabel={`Use ${v.registrationNumber}`}
        >
          <NumberPlate number={v.registrationNumber} />
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  plate: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 64,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: colors.white,
  },
  band: { alignSelf: 'stretch', width: 13, backgroundColor: colors.indigoBright },
  input: {
    flex: 1,
    height: '100%',
    paddingVertical: 0,
    paddingHorizontal: 15,
    fontSize: 25,
    fontWeight: '800',
    letterSpacing: 1.6,
    color: colors.ink,
  },
  end: { paddingRight: 16 },
  clear: { ...typography.label, fontSize: 14, letterSpacing: 0, fontWeight: '700', color: colors.indigoTile },
  starts: { flexDirection: 'row', gap: 9 },
  start: {
    minHeight: 38,
    paddingHorizontal: 15,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS,
  },
  on: { backgroundColor: GLASS_ON },
  startText: { ...typography.label, fontSize: 14.5, letterSpacing: 0.2, fontWeight: '700', color: colors.white },
  known: { gap: 10 },
  knownTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 26, lineHeight: 33, fontWeight: '800', letterSpacing: -0.6, color: colors.white },
  knownRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  vehicle: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.white },
  meta: { fontSize: 14, color: SOFT },
  others: { gap: 10, paddingHorizontal: 16 },
  dim: { opacity: 0.6 },
});
