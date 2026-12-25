import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, spacing, typography } from '@mana/ui';
import { TILE, look } from '../page/look';
import { formatRelativeDate } from '../../utils/format';
import type { DirectoryEntry } from '../../offline/directory';
import { MIN_QUERY_LENGTH, type SearchHit } from '../../utils/customerSearch';
import { Highlight, PlateBadge } from './Highlight';

/** Under the plate while it's being typed: the vehicles that match, or the last few seen. */
export function MatchList({
  query,
  hits,
  recents,
  nameless,
  status,
  onPick,
  onNew,
}: {
  query: string;
  hits: SearchHit[];
  recents: DirectoryEntry[];
  /** What a new one would be started with: the plate, number or name typed. */
  nameless: string;
  status: string | null;
  onPick: (entry: DirectoryEntry) => void;
  onNew: () => void;
}) {
  const searching = query.trim().length >= MIN_QUERY_LENGTH;
  const rows: { entry: DirectoryEntry; hit: SearchHit | null }[] = searching
    ? hits.map((hit) => ({ entry: hit.entry, hit }))
    : recents.map((entry) => ({ entry, hit: null }));
  return (
    <View style={styles.wrap}>
      {status ? <Text style={styles.status}>{status}</Text> : null}
      {rows.length ? (
        <>
          {searching ? null : <Text style={look.section}>Last few</Text>}
          <View style={look.card}>
            {rows.map(({ entry, hit }, i) => (
              <Pressable
                key={entry.registrationNumber}
                onPress={() => onPick(entry)}
                style={({ pressed }) => [styles.row, i > 0 && look.dividerTop, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`${entry.customerName}, ${entry.registrationNumber}`}
              >
                <View style={styles.copy}>
                  <Highlight text={entry.customerName || 'No name'} needle={hit?.field === 'name' ? hit.needle : null} style={styles.name} />
                  {hit?.field === 'phone' && entry.customerPhone ? (
                    <Highlight text={entry.customerPhone} needle={hit.needle} style={styles.meta} />
                  ) : (
                    <Text style={styles.meta} numberOfLines={1}>
                      {entry.lastVisit ? formatRelativeDate(entry.lastVisit) : 'No washes yet'}
                    </Text>
                  )}
                </View>
                <PlateBadge plate={entry.registrationNumber} needle={hit?.field === 'plate' ? hit.needle : null} />
              </Pressable>
            ))}
          </View>
        </>
      ) : null}
      {searching ? (
        <Pressable onPress={onNew} style={({ pressed }) => [styles.fresh, rows.length > 0 && styles.freshSoft, pressed && styles.dim]} accessibilityRole="button">
          <Text style={[styles.freshText, rows.length > 0 && styles.freshTextSoft]} numberOfLines={1}>
            New customer · {nameless}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12, paddingTop: 6 },
  status: { ...typography.body, fontSize: 14, color: colors.amberDeep, marginHorizontal: spacing.md + 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: spacing.md, paddingVertical: 10 },
  pressed: { backgroundColor: colors.surface },
  copy: { flex: 1, minWidth: 0 },
  name: { ...typography.bodyStrong, fontSize: 16, fontWeight: '700', color: colors.ink },
  meta: { ...typography.caption, fontSize: 13, letterSpacing: 0, color: colors.slateDeep },
  fresh: {
    minHeight: 56,
    marginHorizontal: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: TILE,
  },
  freshText: { ...typography.bodyStrong, fontSize: 16.5, fontWeight: '800', color: colors.white },
  // Someone matches: they're the likely tap, so this one steps back.
  freshSoft: { backgroundColor: colors.indigoPale },
  freshTextSoft: { color: TILE },
  dim: { opacity: 0.75 },
});
