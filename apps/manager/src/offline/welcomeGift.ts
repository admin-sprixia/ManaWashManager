import React from 'react';
import { showAlert, IconGift, colors } from '@mana/ui';
import { giftLine } from '../utils/rewards';
import type { BoardJob } from './types';

/** A first paid visit writes the welcome gift: tell whoever took the money to hand it over. */
export function announceWelcomeGift(data: unknown): void {
  const job = data as Partial<BoardJob> | null;
  const gifts = job?.gifts ?? [];
  const given = gifts.filter((g) => g.status === 'given');
  const owed = gifts.filter((g) => g.status === 'owed');
  if (given.length === 0 && owed.length === 0) return;
  const plate = job?.vehicle?.registrationNumber;
  const lines = [
    given.length > 0 ? `Hand over now: ${given.map(giftLine).join(', ')}.` : null,
    owed.length > 0
      ? `${owed.map((g) => g.itemName).join(', ')} ${owed.length === 1 ? 'is' : 'are'} out of stock — saved as owed for their next visit.`
      : null,
  ].filter(Boolean);
  showAlert(`Welcome gift${plate ? ` · ${plate}` : ''}`, `First visit for this car. ${lines.join(' ')}`, [{ text: 'Done' }], {
    icon: React.createElement(IconGift, { size: 26, color: colors.tealDeep }),
  });
}
