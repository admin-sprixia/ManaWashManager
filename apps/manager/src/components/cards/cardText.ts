import type { CardSize } from '@mana/domain';

/** A card for the largest cars has nowhere to move up to. */
export const cardUpgradeable = (size: CardSize) => size !== 'L';
