import React from 'react';
import { Tabs } from '../page/Tabs';
import { LANE_META, type Lane } from './lanes';

export interface LaneBadge {
  count: number;
  /** `alert`: needs someone (approvals); `soft`: just a count (cars open). */
  tone: 'alert' | 'soft';
}

/** In the home hero: one tab per way this branch washes. */
export function LaneTabs({
  lanes,
  value,
  onChange,
  badges,
}: {
  lanes: readonly Lane[];
  value: Lane;
  onChange: (lane: Lane) => void;
  badges?: Partial<Record<Lane, LaneBadge>>;
}) {
  return (
    <Tabs
      night
      items={lanes.map((lane) => ({
        key: lane,
        label: LANE_META[lane].label,
        Icon: LANE_META[lane].Icon,
        count: badges?.[lane]?.count,
        alert: badges?.[lane]?.tone === 'alert',
      }))}
      value={value}
      onChange={onChange}
    />
  );
}
