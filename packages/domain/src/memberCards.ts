import { addDaysTo } from './places';
import { planUseBy, roundRupee } from './washPlans';

/**
 * Membership cards for cars: a numbered plastic card (MW 2001) with its own QR code, sold as a
 * prepaid pack of washes. A card is priced for the biggest car on it and can be used by every car
 * registered on it (one wash per car per day). A smaller car's wash saves credit, which comes off
 * the customer's next card. Everything a card was sold with (sizes, credit amounts, limits) is
 * kept on it as its terms, so changing a rule here never changes a card already sold.
 * All money is in paise.
 */

// ─── The four cards ──────────────────────────────────────────────────────────

export type CardTier = 'blue' | 'gold' | 'black' | 'platinum';
export const CARD_TIERS: readonly CardTier[] = ['blue', 'gold', 'black', 'platinum'];
export const parseCardTier = (v: string | null | undefined): CardTier | null =>
  CARD_TIERS.find((t) => t === v) ?? null;

/** The washes a card can hold, by how the credit table knows them. */
export type CardWash = 'express' | 'basic' | 'premium';

export interface CardTierInfo {
  name: string;
  colour: string;
  /** Its pack: the plan's own wash first, then the other one. */
  washes: readonly CardWash[];
}
export const CARD_TIER_INFO: Readonly<Record<CardTier, CardTierInfo>> = {
  blue: { name: 'Smart 6', colour: 'Blue', washes: ['express', 'basic'] },
  gold: { name: 'Smart 12', colour: 'Gold', washes: ['express', 'basic'] },
  black: { name: 'Basic 12', colour: 'Black', washes: ['basic', 'express'] },
  platinum: { name: 'Premium 12', colour: 'Platinum', washes: ['premium'] },
};

// ─── Founder cards ───────────────────────────────────────────────────────────

/** Founder cards there are, for good: numbered 1 to 50 and never printed again. */
export const FOUNDER_CARDS = 50;
/** Days after a founder card finishes to renew it and keep the offer. */
export const FOUNDER_RENEW_DAYS = 30;

/** The plans a founder card can hold: picked when it's sold, at that card's own price. */
export type FounderTier = Exclude<CardTier, 'blue'>;
export const FOUNDER_TIERS: readonly FounderTier[] = ['gold', 'black', 'platinum'];

/** Pay for 10, get 16. */
export const FOUNDER_PACK: Readonly<Record<FounderTier, { name: string; washes: readonly { wash: CardWash; count: number }[] }>> = {
  gold: { name: 'Gold Founder', washes: [{ wash: 'express', count: 10 }, { wash: 'basic', count: 6 }] },
  black: { name: 'Black Founder', washes: [{ wash: 'basic', count: 11 }, { wash: 'express', count: 5 }] },
  platinum: { name: 'Platinum Founder', washes: [{ wash: 'premium', count: 12 }, { wash: 'basic', count: 4 }] },
};

/** "Founder 07", as on the back of the card. */
export const founderLabel = (no: number) => `Founder ${String(no).padStart(2, '0')}`;

/**
 * The last day a founder card can be renewed and keep the offer: counted from its last wash, or
 * from its last day when that came first with washes left.
 */
export function founderRenewBy(order: { washesUsed: number; washesTotal: number; endsOn: string }, lastWashOn: string | null): string {
  const finishedOn = order.washesUsed >= order.washesTotal && lastWashOn ? lastWashOn : order.endsOn;
  return addDaysTo(finishedOn, FOUNDER_RENEW_DAYS);
}

export type CardStatus = 'new' | 'active' | 'blocked';
export const parseCardStatus = (v: string): CardStatus => (v === 'active' || v === 'blocked' ? v : 'new');

/** "MW 2001", as printed on the card. */
export const cardLabel = (number: number) => `MW ${String(number).padStart(4, '0')}`;

/** Where a card's QR code goes: this and its code. */
export const CARD_PAGE_URL = 'https://manawashmanager.com/c/';

// ─── Finding a card ──────────────────────────────────────────────────────────

/** The letters and digits a card's code is made of: nothing that looks like something else. */
const CARD_CODE_RE = /^[2-9A-HJ-NP-Z]{6}$/;
export const isCardCode = (code: string) => CARD_CODE_RE.test(code);

export type CardRef = { code: string } | { number: number };

/**
 * What was scanned or typed → a card: the QR's address (https://…/c/ABC234), its code alone, or
 * the number on the card ("MW 2001", "mw2001", "2001"). Null when it's none of them.
 */
export function parseCardRef(input: string): CardRef | null {
  const text = input.trim();
  const link = /^(?:https?:\/\/)?(?:www\.)?manawashmanager\.com\/c\/([A-Za-z0-9]{6})\/?(?:[?#].*)?$/i.exec(text);
  if (link) {
    const code = link[1]!.toUpperCase();
    return isCardCode(code) ? { code } : null;
  }
  const compact = text.toUpperCase().replace(/[\s-]+/g, '');
  const number = /^(?:MW)?(\d{1,6})$/.exec(compact);
  if (number) return Number(number[1]) > 0 ? { number: Number(number[1]) } : null;
  return isCardCode(compact) ? { code: compact } : null;
}

// ─── Sizes and credit ────────────────────────────────────────────────────────

/** Card prices and credit know three sizes: hatchback, sedan / compact SUV, SUV / 7-seater. */
export type CardSize = 'S' | 'M' | 'L';
export const CARD_SIZES: readonly CardSize[] = ['S', 'M', 'L'];
export const CARD_SIZE_NAME: Readonly<Record<CardSize, string>> = {
  S: 'Hatchback',
  M: 'Sedan / Compact SUV',
  L: 'SUV / 7-seater',
};
/** A price size's key → the card size (extra large cars are priced as large). */
export const cardSizeOf = (key: string | null | undefined): CardSize | null =>
  key === 'S' || key === 'M' || key === 'L' ? key : key === 'XL' ? 'L' : null;
const rank = (s: CardSize) => CARD_SIZES.indexOf(s);
export const isBiggerCar = (car: CardSize, card: CardSize) => rank(car) > rank(card);
export const biggestSize = (sizes: readonly CardSize[]): CardSize | null =>
  sizes.reduce<CardSize | null>((top, s) => (top == null || isBiggerCar(s, top) ? s : top), null);

/** Credit for one wash, by the card's size and the smaller car that came. */
type SizeStep = 'LS' | 'LM' | 'MS';
export type CreditTable = Readonly<Record<SizeStep, Readonly<Record<CardWash, number>>>>;
export const CARD_CREDIT: CreditTable = {
  LS: { express: 100_00, basic: 260_00, premium: 410_00 },
  LM: { express: 60_00, basic: 170_00, premium: 250_00 },
  MS: { express: 40_00, basic: 80_00, premium: 160_00 },
};

export const CARD_MAX_CARS = 4;
/** Cars that used the card and were then taken off it, a card. */
export const CARD_CAR_CHANGES = 2;
export const CARD_CREDIT_MONTHS = 3;
export const CARD_REPLACEMENT_FEE = 100_00;

/** What a card was sold with, kept on it. */
export interface CardTerms {
  /** Each of its washes: the catalog wash, and which row of the credit table it earns by. */
  washes: { catalogServiceId: string; wash: CardWash }[];
  credit: CreditTable;
  maxCars: number;
  carChanges: number;
  creditMonths: number;
}

/**
 * `catalogServiceIds`: the card's washes in its pack's order (the plan's own wash first), and
 * `kinds` what each of them is.
 */
export function newCardTerms(tier: CardTier, catalogServiceIds: readonly string[], kinds: readonly CardWash[] = CARD_TIER_INFO[tier].washes): CardTerms {
  return {
    washes: catalogServiceIds.flatMap((catalogServiceId, i) => {
      const wash = kinds[i];
      return wash ? [{ catalogServiceId, wash }] : [];
    }),
    credit: CARD_CREDIT,
    maxCars: CARD_MAX_CARS,
    carChanges: CARD_CAR_CHANGES,
    creditMonths: CARD_CREDIT_MONTHS,
  };
}

/** Terms as stored; anything unreadable falls back to today's rules with no credit washes. */
export function parseCardTerms(raw: string | null | undefined): CardTerms {
  const fallback: CardTerms = { washes: [], credit: CARD_CREDIT, maxCars: CARD_MAX_CARS, carChanges: CARD_CAR_CHANGES, creditMonths: CARD_CREDIT_MONTHS };
  if (!raw) return fallback;
  try {
    const t = JSON.parse(raw) as Partial<CardTerms>;
    return { ...fallback, ...t, washes: Array.isArray(t.washes) ? t.washes : [], credit: t.credit ?? CARD_CREDIT };
  } catch {
    return fallback;
  }
}

/** The difference between two sizes for one wash; 0 when `small` isn't smaller. */
function sizeDifference(terms: CardTerms, big: CardSize, small: CardSize, catalogServiceId: string): number {
  if (!isBiggerCar(big, small)) return 0;
  const wash = terms.washes.find((w) => w.catalogServiceId === catalogServiceId)?.wash;
  return wash ? (terms.credit[`${big}${small}` as SizeStep]?.[wash] ?? 0) : 0;
}

/** Credit saved when `car` uses one of the card's washes (0 for the card's own size or bigger). */
export const washCredit = (terms: CardTerms, card: CardSize, car: CardSize, catalogServiceId: string) =>
  sizeDifference(terms, card, car, catalogServiceId);

/** What moving a card up to a bigger car costs now: the same difference, for every wash left. */
export function cardUpgradePrice(
  terms: CardTerms,
  card: CardSize,
  car: CardSize,
  left: readonly { catalogServiceId: string; left: number }[],
): number {
  return roundRupee(left.reduce((sum, w) => sum + w.left * sizeDifference(terms, car, card, w.catalogServiceId), 0));
}

/** How a card's price is paid: credit first, the rest by the customer. */
export function cardPayment(price: number, credit: number): { credit: number; pay: number } {
  const used = Math.max(0, Math.min(price, credit));
  return { credit: used, pay: price - used };
}

/** Takes `amount` from credits, those that run out first going first. */
export function spendCredits<T extends { id: string; left: number; useBy: string }>(
  credits: readonly T[],
  amount: number,
): { id: string; amount: number }[] {
  const out: { id: string; amount: number }[] = [];
  let need = amount;
  for (const c of [...credits].sort((a, b) => a.useBy.localeCompare(b.useBy) || a.id.localeCompare(b.id))) {
    if (need <= 0) break;
    const take = Math.min(need, c.left);
    if (take > 0) out.push({ id: c.id, amount: take });
    need -= take;
  }
  return out;
}

/** The last day credit from a card can be used: `months` after the card's own last day. */
export function creditUseBy(cardEndsOn: string, months: number = CARD_CREDIT_MONTHS): string {
  const [y, m, d] = cardEndsOn.split('-').map(Number) as [number, number, number];
  const lastOfMonth = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastOfMonth))).toISOString().slice(0, 10);
}

// ─── Where a card stands ─────────────────────────────────────────────────────

/** new: never sold · running · finished: washes used up · ended: time is up · blocked: lost. */
export type CardState = 'new' | 'running' | 'finished' | 'ended' | 'blocked';

export function cardState(
  status: CardStatus,
  order: { washesUsed: number; washesTotal: number; endsOn: string; status: string } | null,
  today: string,
): CardState {
  if (status === 'blocked') return 'blocked';
  if (status === 'new' || !order || order.status === 'void') return 'new';
  if (order.washesUsed >= order.washesTotal) return 'finished';
  // The quiet week after the last day still counts as running.
  return today > planUseBy(order.endsOn) ? 'ended' : 'running';
}

/** Why another car can't go on a card, or null. `cars`: those on it now. */
export function addCarProblem(terms: CardTerms, cars: number): string | null {
  return cars >= terms.maxCars ? `This card already has ${terms.maxCars} cars, the most it can have.` : null;
}

/**
 * Why a car can't be taken off, or null. Only a car that used the card counts as a change (a
 * wrong number corrected doesn't); after the last allowed change, only the owner can.
 */
export function removeCarProblem(terms: CardTerms, input: { changesUsed: number; carUsedCard: boolean; isOwner: boolean }): string | null {
  if (!input.carUsedCard || input.isOwner || input.changesUsed < terms.carChanges) return null;
  return `Cars were already changed ${input.changesUsed} times on this card. Ask the owner to change it.`;
}
