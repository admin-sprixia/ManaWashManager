import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { IconBan, IconCalendar, IconCheck, IconClose, IconMinus, IconPlus, IconRupee, IconSync, IconUserPlus, IconWallet, colors } from '@mana/ui';
import { look } from '../page/look';
import { firstName, formatTime, isToday, spacedPlate } from '../../utils/jobs';
import { formatFullDay, formatRupees } from '../../utils/format';
import { LogoDrop } from './LogoDrop';
import type { CardView } from './cardApi';

type Plan = NonNullable<CardView['plan']>;
type Event = CardView['events'][number];

const KIND: Record<Event['kind'], { text: string; Icon: typeof IconPlus; bad?: boolean }> = {
  sold: { text: 'Card sold', Icon: IconWallet },
  sale_void: { text: 'Sale cancelled', Icon: IconClose, bad: true },
  car_added: { text: 'Car added', Icon: IconPlus },
  car_removed: { text: 'Car taken off', Icon: IconMinus },
  upgraded: { text: 'Moved to a bigger size', Icon: IconRupee },
  upgrade_void: { text: 'Bigger size cancelled', Icon: IconClose, bad: true },
  blocked: { text: 'Blocked', Icon: IconBan, bad: true },
  unblocked: { text: 'Unblocked', Icon: IconCheck },
  replaced: { text: 'New card given', Icon: IconSync },
  transferred: { text: 'Given to family', Icon: IconUserPlus },
  extended: { text: 'More days', Icon: IconCalendar },
};

/** Lines shown before "Show all". */
const FEW = 5;

interface Line {
  key: string;
  at: string;
  title: string;
  note: string | null;
  /** Money or credit, on the right. */
  value?: string;
  good?: boolean;
  event?: Event['kind'];
  jobId?: string;
}

/** A saved note as people read it: "AP 39 TS 1111", "8 Jul 2027". */
const readable = (note: string) => note.replace(/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}\b/, spacedPlate).replace(/\b\d{4}-\d{2}-\d{2}\b/, formatFullDay);

/** Everything that happened on a card, newest first, day by day: its washes as the logo's drop. */
export function CardTimeline({ plan, events, onOpenJob }: { plan: Plan | null; events: readonly Event[]; onOpenJob: (jobId: string) => void }) {
  const [all, setAll] = useState(false);
  const lines = useMemo(() => {
    const list: Line[] = [
      ...(plan?.uses ?? []).map((u) => ({
        key: u.jobId,
        at: u.at,
        title: u.wash,
        note: spacedPlate(u.registrationNumber),
        ...(u.credit ? { value: `+${formatRupees(u.credit)} credit`, good: true } : {}),
        jobId: u.jobId,
      })),
      ...events.map((e, i): Line => ({
        key: `e${i}`,
        at: e.at,
        title: e.sale?.renewal ? 'Card renewed' : KIND[e.kind].text,
        note: [e.note ? readable(e.note) : null, e.by ? firstName(e.by) : null].filter(Boolean).join(' · ') || null,
        event: e.kind,
        ...(e.sale ? { value: formatRupees(e.sale.price), jobId: e.sale.jobId } : {}),
      })),
    ];
    return list.sort((a, b) => b.at.localeCompare(a.at));
  }, [plan, events]);
  if (!lines.length) return null;
  const shown = all ? lines : lines.slice(0, FEW);
  const dayOf = (at: string) => (isToday(at) ? 'Today' : formatFullDay(new Date(Date.parse(at) + 330 * 60_000).toISOString().slice(0, 10)));

  return (
    <>
      <Text style={look.section}>History</Text>
      <View style={styles.list}>
        {shown.map((l, i) => {
          const day = dayOf(l.at);
          const newDay = i === 0 || dayOf(shown[i - 1]!.at) !== day;
          const last = i === shown.length - 1;
          const kind = l.event ? KIND[l.event] : null;
          return (
            <React.Fragment key={l.key}>
              {newDay ? <Text style={[styles.day, i > 0 && styles.dayNext]}>{day}</Text> : null}
              <Pressable
                onPress={() => l.jobId && onOpenJob(l.jobId)}
                disabled={!l.jobId}
                style={({ pressed }) => [styles.line, pressed && styles.pressed]}
                accessibilityRole={l.jobId ? 'button' : 'text'}
              >
                <View style={styles.rail}>
                  <View style={[styles.node, kind?.bad && styles.nodeBad]}>
                    {kind ? <kind.Icon size={16} color={kind.bad ? colors.danger : colors.indigo} /> : <LogoDrop height={25} />}
                  </View>
                  {last || dayOf(shown[i + 1]!.at) !== day ? null : <View style={styles.thread} />}
                </View>
                <View style={styles.copy}>
                  <View style={styles.top}>
                    <Text style={styles.title} numberOfLines={1}>
                      {l.title}
                    </Text>
                    <Text style={styles.time}>{formatTime(l.at)}</Text>
                  </View>
                  <View style={styles.top}>
                    <Text style={styles.note}>{l.note ?? ''}</Text>
                    {l.value ? <Text style={[styles.value, l.good && styles.good]}>{l.value}</Text> : null}
                  </View>
                </View>
              </Pressable>
            </React.Fragment>
          );
        })}
        {lines.length > FEW ? (
          <Pressable onPress={() => setAll((v) => !v)} hitSlop={8} style={({ pressed }) => [styles.more, pressed && styles.pressed]} accessibilityRole="button">
            <Text style={styles.moreText}>{all ? 'Show less' : `Show all ${lines.length}`}</Text>
          </Pressable>
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  list: { marginHorizontal: 20 },
  day: { marginBottom: 10, fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: colors.slateDeep },
  dayNext: { marginTop: 8 },
  line: { flexDirection: 'row', gap: 13 },
  pressed: { opacity: 0.6 },
  rail: { alignItems: 'center', width: 38 },
  node: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white, borderWidth: 1, borderColor: '#D3DBF5' },
  nodeBad: { backgroundColor: '#FEF2F2', borderColor: '#FBD5D5' },
  thread: { flex: 1, minHeight: 12, width: 2, borderRadius: 1, backgroundColor: '#D3DBF5' },
  copy: { flex: 1, minWidth: 0, paddingBottom: 18 },
  top: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  title: { flexShrink: 1, fontSize: 15.5, lineHeight: 21, fontWeight: '700', color: colors.ink },
  time: { fontSize: 13, lineHeight: 18, color: colors.slateDeep },
  note: { flexShrink: 1, fontSize: 13.5, lineHeight: 19, color: colors.slateDeep },
  value: { fontSize: 13.5, lineHeight: 19, fontWeight: '700', color: colors.ink },
  good: { color: colors.tealDeep },
  more: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 18 },
  moreText: { fontSize: 14.5, fontWeight: '700', color: colors.indigo },
});
