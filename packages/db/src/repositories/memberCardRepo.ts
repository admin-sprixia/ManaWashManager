import {
  addCarProblem,
  addDaysTo,
  biggestSize,
  CARD_REPLACEMENT_FEE,
  CARD_SIZE_NAME,
  CARD_TIERS,
  CARD_TIER_INFO,
  cardLabel,
  cardPayment,
  cardState,
  cardUpgradePrice,
  creditUseBy,
  FOUNDER_CARDS,
  FOUNDER_PACK,
  FOUNDER_TIERS,
  founderRenewBy,
  isBiggerCar,
  istDay,
  NO_NAME,
  newCardTerms,
  parseCardRef,
  parseCardStatus,
  parseCardTerms,
  parseCardTier,
  planLastDay,
  planUseBy,
  removeCarProblem,
  spendCredits,
  upgradeWashes,
  washCredit,
  type CardRef,
  type CardSize,
  type CardState,
  type CardTier,
  type CardWash,
  type FounderTier,
  type PaymentMethod,
} from '@mana/domain';
import { createPlatformDb, createShopDb, type D1Database, type DbClient } from '../client';
import { newId } from '../ids';
import { isUniqueClash } from '../retryOnClash';
import { insertRows, queryRows, runStatements, SQL_NOW, type SqlStatement } from '../sql';
import { cardSizesOfTypes, catalogNames, customerCredits, customerRunning, hubPrices, onOthersCard } from './cardShared';
import { customerRepo } from './customerRepo';
import { planRepo } from './planRepo';
import { shopPlanRepo, type ShopPlanResult } from './shopPlanRepo';

/** The hidden line a card's bills go on: one per branch, never on the menu. */
const cardServiceId = (shopId: string) => `member-card-${shopId}`;
/** A card fee's bill carries this in place of a plan's id: money, neither a wash nor a plan sold. */
export const CARD_FEE_SALE = 'card-fee:';
export const isCardFeeSale = (planSaleId: string | null | undefined) => !!planSaleId?.startsWith(CARD_FEE_SALE);

type Actor = { userId: string; now: Date };
type Card = NonNullable<Awaited<ReturnType<DbClient['memberCard']['findUnique']>>>;

export type CardEventKind =
  | 'sold' | 'sale_void' | 'car_added' | 'car_removed' | 'upgraded' | 'upgrade_void'
  | 'blocked' | 'unblocked' | 'replaced' | 'transferred' | 'extended';

/** An unpaid wash at the shop today, with nothing taken off its bill yet. */
export interface OpenWash {
  jobId: string;
  wash: string;
  total: number;
}

/** A car as the counter sends it for a card. */
export interface CardCarInput {
  registrationNumber: string;
  vehicleTypeId: string;
  /** The size we had saved is wrong: this is the right one. Without it a saved car keeps its size. */
  fixSize?: boolean;
  /** It was saved under someone else and is the buyer's own now. Without it, it stays theirs (family). */
  bought?: boolean;
}

export interface MemberCardCar {
  vehicleId: string;
  registrationNumber: string;
  typeId: string;
  typeName: string;
  make: string | null;
  model: string | null;
  size: CardSize | null;
  /** Bigger than the card: it pays the counter-price difference each visit. */
  bigger: boolean;
  usedToday: boolean;
  /** Washes it has had on this card. */
  uses: number;
  /** Whose car it is, when it isn't saved under the card's holder. */
  ownerName: string | null;
  /** Its wash on the board today, not paid yet, which the card can still pay for. */
  openWash: OpenWash | null;
}

export interface MemberCardView {
  id: string;
  label: string;
  tier: CardTier;
  name: string;
  state: CardState;
  blockedReason: string | null;
  /** What's on it now (or was last); null for a card never sold. */
  plan: {
    orderId: string;
    size: CardSize;
    sizeName: string;
    washes: { key: string; name: string; service: { id: string; name: string } | null; left: number; total: number }[];
    washesUsed: number;
    washesTotal: number;
    startsOn: string;
    endsOn: string;
    price: number;
    creditUsed: number;
    saleJobId: string;
    customer: { id: string; name: string; phone: string | null };
    cars: MemberCardCar[];
    maxCars: number;
    carChangesLeft: number;
    transferred: boolean;
    uses: { jobId: string; day: string; at: string; registrationNumber: string; wash: string; credit: number }[];
  } | null;
  /** The holder's credit for their next card. */
  credit: { total: number; lots: { amount: number; useBy: string }[] };
  /** `sale`: what a card sale took, and its bill; `renewal`: the same card filled again. */
  events: { kind: CardEventKind; note: string | null; by: string; at: string; sale: { jobId: string; price: number; renewal: boolean } | null }[];
  /** All used or its time is up: the same card can be filled again for its holder. */
  canRenew: boolean;
  /** One of the 50 founder cards; null for every other card. */
  founder: FounderPlace | null;
}

/** A founder card's place in the offer. */
export interface FounderPlace {
  no: number;
  /** Its next sale or renewal holds the founder pack. False once a renewal came too late. */
  keeps: boolean;
  /** The last day to renew it and keep that; null before it's sold, or once it's lost. */
  renewBy: string | null;
}

const no = (message: string) => ({ ok: false as const, message });

/**
 * The same card is filled again once its washes are used or its last day has passed (the quiet
 * week after it included). Before that the washes left are used first.
 */
const renewable = (state: CardState, order: { endsOn: string } | null, today: string) =>
  !!order && (state === 'finished' || state === 'ended' || (state === 'running' && today > order.endsOn));
const stillRunning = (number: number, order: { washesUsed: number; washesTotal: number } | null) => {
  const left = order ? order.washesTotal - order.washesUsed : 0;
  return `${cardLabel(number)} still has ${left} wash${left === 1 ? '' : 'es'}. Renew it when they are finished.`;
};

const event = (shopId: string, e: { cardId: string; orderId?: string | null; kind: CardEventKind; note?: string | null; userId: string }): SqlStatement => ({
  sql: 'INSERT INTO card_events (id, shop_id, card_id, order_id, kind, note, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
  params: [newId(), shopId, e.cardId, e.orderId ?? null, e.kind, e.note ?? null, e.userId],
});

/** A pack of washes a card can be sold with, and what it costs for each vehicle type. */
interface CardPack {
  planId: string;
  name: string;
  months: number;
  washesTotal: number;
  /** The plan's own wash first. */
  washes: { catalogServiceId: string; name: string; count: number; kind: CardWash }[];
  upgradeEvery: number | null;
  prices: { vehicleTypeId: string; total: number; listTotal: number }[];
  founder: boolean;
}

/** The packs this branch sells: each colour's own, and the founder one at the same price. */
async function cardPacks(d1: D1Database, shopId: string): Promise<{ usual: Map<CardTier, CardPack>; founder: Map<FounderTier, CardPack> }> {
  const usual = new Map<CardTier, CardPack>();
  const founder = new Map<FounderTier, CardPack>();
  const pdb = createPlatformDb(d1);
  const shop = await pdb.shop.findUnique({ where: { id: shopId }, select: { businessId: true } });
  if (!shop?.businessId) return { usual, founder };
  const plans = (await planRepo.menu(pdb, shopId, shop.businessId, 'hub', undefined, 'shop')).plans;
  /** Each wash as the cards know it, with its counter price for each vehicle type. */
  const single = new Map<CardWash, { catalogServiceId: string; name: string; price: Map<string, number> }>();
  for (const tier of CARD_TIERS) {
    const plan = plans.find((p) => p.cardTier === tier);
    if (!plan) continue;
    const kinds = CARD_TIER_INFO[tier].washes;
    const other = upgradeWashes(plan.washes, plan.upgrade);
    usual.set(tier, {
      planId: plan.id,
      name: plan.name,
      months: plan.months,
      washesTotal: plan.washes,
      washes: [
        { catalogServiceId: plan.catalogServiceId, name: plan.serviceName, count: plan.washes - other, kind: kinds[0]! },
        ...(other && plan.upgrade && kinds[1] ? [{ catalogServiceId: plan.upgrade.catalogServiceId, name: plan.upgrade.name, count: other, kind: kinds[1] }] : []),
      ],
      upgradeEvery: plan.upgrade?.every ?? null,
      prices: plan.prices.map((p) => ({ vehicleTypeId: p.vehicleTypeId, total: p.total, listTotal: p.listTotal })),
      founder: false,
    });
    if (!single.has(kinds[0]!)) {
      single.set(kinds[0]!, { catalogServiceId: plan.catalogServiceId, name: plan.serviceName, price: new Map(plan.prices.map((p) => [p.vehicleTypeId, p.perWash])) });
    }
  }
  for (const tier of FOUNDER_TIERS) {
    const base = usual.get(tier);
    const washes = FOUNDER_PACK[tier].washes.flatMap((w) => {
      const s = single.get(w.wash);
      return s ? [{ ...s, count: w.count, kind: w.wash }] : [];
    });
    if (!base || washes.length !== FOUNDER_PACK[tier].washes.length) continue;
    founder.set(tier, {
      planId: base.planId,
      name: FOUNDER_PACK[tier].name,
      months: base.months,
      washesTotal: washes.reduce((n, w) => n + w.count, 0),
      washes: washes.map(({ catalogServiceId, name, count, kind }) => ({ catalogServiceId, name, count, kind })),
      upgradeEvery: null,
      // The card's own price today, whatever it is; only what its washes are worth is more.
      prices: base.prices.flatMap((p) => {
        const each = washes.map((w) => w.price.get(p.vehicleTypeId));
        return each.some((x) => x == null) ? [] : [{ vehicleTypeId: p.vehicleTypeId, total: p.total, listTotal: washes.reduce((n, w, i) => n + w.count * each[i]!, 0) }];
      }),
      founder: true,
    });
  }
  return { usual, founder };
}

/** A pack as the counter shows it: its washes, and its price for each size. */
function packOffer(tier: CardTier, pack: CardPack, sizes: ReadonlyMap<string, CardSize | null>) {
  return {
    tier,
    name: pack.name,
    months: pack.months,
    washesTotal: pack.washesTotal,
    washes: pack.washes.map((w) => ({ name: w.name, count: w.count })),
    prices: (['S', 'M', 'L'] as const).flatMap((size) => {
      const of = pack.prices.filter((x) => sizes.get(x.vehicleTypeId) === size);
      return of[0] ? [{ size, price: of[0].total, listTotal: of[0].listTotal, vehicleTypeIds: of.map((x) => x.vehicleTypeId) }] : [];
    }),
  };
}

/** The plan on a card. A founder card's was picked when it was sold; every other card's is printed on it. */
const tierOf = (card: Pick<Card, 'tier' | 'founderNo'>, order: { cardTier: string | null } | null): CardTier =>
  (card.founderNo ? parseCardTier(order?.cardTier) : null) ?? parseCardTier(card.tier)!;

/** Where a founder card stands in the offer, by the order on it now. */
async function founderPlace(
  db: DbClient,
  card: Pick<Card, 'founderNo'>,
  order: { id: string; founder: boolean; washesUsed: number; washesTotal: number; endsOn: string } | null,
  today: string,
): Promise<FounderPlace | null> {
  if (!card.founderNo) return null;
  if (!order) return { no: card.founderNo, keeps: true, renewBy: null };
  // It was renewed too late once: from then on it's a usual card.
  if (!order.founder) return { no: card.founderNo, keeps: false, renewBy: null };
  const last = order.washesUsed >= order.washesTotal ? await db.shopPlanUse.findFirst({ where: { orderId: order.id }, orderBy: { day: 'desc' }, select: { day: true } }) : null;
  const renewBy = founderRenewBy(order, last?.day ?? null);
  return { no: card.founderNo, keeps: today <= renewBy, renewBy };
}

/** The pack this card's next sale holds. `plan`: the one picked, for a founder card. */
async function packFor(d1: D1Database, shopId: string, card: Card, founder: FounderPlace | null, plan: FounderTier | undefined) {
  if (founder && !plan) return no('This is a Founder card. Update the app to sell it.');
  const tier = founder ? plan! : parseCardTier(card.tier)!;
  const packs = await cardPacks(d1, shopId);
  const pack = founder?.keeps ? packs.founder.get(plan!) : packs.usual.get(tier);
  return pack ? { ok: true as const, tier, pack } : no(`The ${CARD_TIER_INFO[tier].name} card isn’t set up at this branch yet.`);
}

/** The price a card is sold at for these cars: the biggest one decides. */
async function priceFor(d1: D1Database, shopId: string, pack: CardPack, typeIds: readonly string[]) {
  const sizes = await cardSizesOfTypes(d1, shopId, typeIds);
  const of = typeIds.map((id) => sizes.get(id) ?? null);
  if (!of.length || of.some((s) => !s)) return no('Membership cards are for cars only.');
  const size = biggestSize(of as CardSize[])!;
  // Of the cars in the biggest size, the dearest one (sizes share a price, unless a branch says otherwise).
  const priced = typeIds
    .filter((_, i) => of[i] === size)
    .flatMap((id) => pack.prices.filter((p) => p.vehicleTypeId === id))
    .sort((a, b) => b.total - a.total)[0];
  if (!priced) return no(`The ${pack.name} card has no price for this car.`);
  return { ok: true as const, size, typeId: priced.vehicleTypeId, price: priced.total, listTotal: priced.listTotal };
}

/** What a card not sold yet is called. */
const cardName = (card: { tier: string; founderNo: number | null }) => (card.founderNo ? 'Founder' : CARD_TIER_INFO[parseCardTier(card.tier)!].name);

const loadOrder = (db: DbClient, card: Pick<Card, 'orderId'>) =>
  card.orderId ? db.shopPlanOrder.findUnique({ where: { id: card.orderId } }) : Promise.resolve(null);

const carsOn = (db: DbClient, orderId: string) =>
  db.cardVehicle.findMany({ where: { orderId, removedAt: null }, orderBy: [{ addedAt: 'asc' }, { id: 'asc' }] });

/** A card with a plan running on it, or why not. */
async function running(d1: D1Database, shopId: string, cardId: string, now: Date) {
  const db = createShopDb(d1, shopId);
  const card = await db.memberCard.findUnique({ where: { id: cardId } });
  const order = card ? await loadOrder(db, card) : null;
  if (!card) return no('Card not found.');
  const state = cardState(parseCardStatus(card.status), order, istDay(now));
  if (state === 'blocked') return no('This card is blocked.');
  if (state === 'new' || !order) return no('This card isn’t sold yet.');
  if (state !== 'running') return no(state === 'finished' ? 'Every wash on this card is used.' : 'This card’s time is over.');
  return { ok: true as const, db, card, order, size: order.cardSize as CardSize, terms: parseCardTerms(order.cardTerms) };
}

const personName = (name: string | null | undefined) => (name?.trim() && name !== NO_NAME ? name.trim() : null);

/** Today's unpaid washes of these cars that a card could pay for, by vehicle id. */
async function openWashes(db: DbClient, vehicleIds: readonly string[], now: Date) {
  if (!vehicleIds.length) return new Map<string, OpenWash & { lines: { catalogServiceId: string | null; price: number; isWash: boolean }[] }>();
  const jobs = await db.job.findMany({
    where: {
      vehicleId: { in: [...vehicleIds] },
      status: { in: ['waiting', 'washing', 'ready'] },
      createdAt: { gte: new Date(`${istDay(now)}T00:00:00+05:30`) },
      deliveryMode: 'hub',
      discount: 0,
      planSaleId: null,
      planServiceId: null,
    },
    orderBy: { createdAt: 'desc' },
    include: { jobServices: { include: { service: { select: { name: true, kind: true, catalogServiceId: true } } } } },
  });
  return new Map(
    jobs.map((j) => {
      const lines = j.jobServices.map((l) => ({ name: l.service.name, catalogServiceId: l.service.catalogServiceId, price: l.priceAtTime, isWash: l.service.kind === 'wash' }));
      const wash = lines.filter((l) => l.isWash).map((l) => l.name).join(' + ') || 'Wash';
      return [j.vehicleId, { jobId: j.id, wash, total: j.total, lines }] as const;
    }),
  );
}

/**
 * The cars of a sale as they'll be on the card. A car we know keeps its saved size unless the
 * counter says it's wrong, and only an owner or manager may make it smaller (that lowers the price).
 */
async function saleCars(d1: D1Database, shopId: string, cars: readonly CardCarInput[], canShrink: boolean) {
  const db = createShopDb(d1, shopId);
  const saved = await db.vehicle.findMany({
    where: { registrationNumber: { in: cars.map((c) => c.registrationNumber) }, removedAt: null },
    select: { id: true, registrationNumber: true, customerId: true, vehicleTypeId: true, customer: { select: { name: true } } },
  });
  const sizes = await cardSizesOfTypes(d1, shopId, [...cars.map((c) => c.vehicleTypeId), ...saved.map((v) => v.vehicleTypeId)]);
  return cars.map((c) => {
    const vehicle = saved.find((v) => v.registrationNumber === c.registrationNumber) ?? null;
    const was = vehicle ? (sizes.get(vehicle.vehicleTypeId) ?? null) : null;
    const next = sizes.get(c.vehicleTypeId) ?? null;
    const smaller = !!c.fixSize && !!was && !!next && isBiggerCar(was, next);
    const vehicleTypeId = vehicle && !c.fixSize ? vehicle.vehicleTypeId : c.vehicleTypeId;
    return {
      ...c,
      vehicleTypeId,
      vehicle,
      size: sizes.get(vehicleTypeId) ?? null,
      problem: smaller && !canShrink ? `${c.registrationNumber} is saved as a bigger car. Only the owner or manager can make it smaller.` : null,
    };
  });
}

/** How many founder cards the branch has and has left to sell; null when it has none. */
async function founderStock(d1: D1Database, shopId: string) {
  const [row] = await queryRows<{ total: number; left: number | null }>(
    d1,
    `SELECT COUNT(*) AS total, SUM(status = 'new') AS left FROM member_cards WHERE shop_id = ? AND founder_no IS NOT NULL`,
    [shopId],
  );
  return row?.total ? { total: Math.min(row.total, FOUNDER_CARDS), left: row.left ?? 0 } : null;
}

export const memberCardRepo = {
  saleCars,

  /** What the counter needs about the buyer: their cars, what they already have running, their credit. */
  async buyer(d1: D1Database, shopId: string, input: { customerId?: string | null; phone?: string | null; now: Date }) {
    const db = createShopDb(d1, shopId);
    const today = istDay(input.now);
    const found = await customerRepo.findBuyer(db, input);
    if (!found.ok) return found;
    const customer = found.customer;
    if (!customer) return { ok: true as const, value: null };
    const [vehicles, plans, lots, renew] = await Promise.all([
      db.vehicle.findMany({
        where: { customerId: customer.id, removedAt: null, NOT: { registrationNumber: { startsWith: 'WALK-IN' } } },
        include: { vehicleType: { select: { name: true, category: true } }, jobs: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } } },
      }),
      customerRunning(d1, shopId, customer.id, today),
      customerCredits(d1, shopId, customer.id, today),
      memberCardRepo.toRenew(d1, shopId, { customerId: customer.id }, input.now),
    ]);
    const [sizes, taken] = await Promise.all([
      cardSizesOfTypes(d1, shopId, vehicles.map((v) => v.vehicleTypeId)),
      onOthersCard(d1, shopId, vehicles.map((v) => v.id), customer.id, today),
    ]);
    const last = (v: (typeof vehicles)[number]) => v.jobs[0]?.createdAt.getTime() ?? 0;
    return {
      ok: true as const,
      value: {
        customer: { id: customer.id, name: personName(customer.name), phone: customer.phone },
        /** Finished cards they hold: better filled again than a new one sold. */
        renew,
        /** Only cars: a card isn't for bikes. The one that came last is first. */
        cars: vehicles
          .filter((v) => sizes.get(v.vehicleTypeId))
          .sort((a, b) => last(b) - last(a))
          .map((v) => ({
            registrationNumber: v.registrationNumber,
            vehicleTypeId: v.vehicleTypeId,
            vehicleName: v.vehicleType.name,
            size: sizes.get(v.vehicleTypeId)!,
            onCard: taken.get(v.id) ?? null,
          })),
        running: plans,
        credit: lots.reduce((n, l) => n + l.left, 0),
      },
    };
  },

  cardServiceId,

  /** Makes sure the hidden bill line cards are sold on exists. */
  async ensureBillLine(db: DbClient, shopId: string) {
    const id = cardServiceId(shopId);
    await db.service.upsert({
      where: { id },
      create: { id, name: 'Membership card', description: 'A membership card sold at the counter.', active: false, appliesTo: 'both', modes: 'hub', kind: 'addon', showInApp: false, sortOrder: 10_002 },
      update: {},
    });
    return id;
  },

  async find(d1: D1Database, shopId: string, ref: CardRef): Promise<Card | null> {
    return createShopDb(d1, shopId).memberCard.findFirst({ where: ref });
  },

  /** The four cards with their price for each size, as the counter shows them; and the founder ones while there are any left. */
  async offers(d1: D1Database, shopId: string) {
    const [packs, stock] = await Promise.all([cardPacks(d1, shopId), founderStock(d1, shopId)]);
    const sizes = await cardSizesOfTypes(d1, shopId, [...packs.usual.values()].flatMap((p) => p.prices.map((x) => x.vehicleTypeId)));
    return {
      offers: CARD_TIERS.flatMap((tier) => (packs.usual.has(tier) ? [packOffer(tier, packs.usual.get(tier)!, sizes)] : [])),
      /** Null where there are no founder cards. `left`: not sold yet. */
      founder: stock
        ? { left: stock.left, offers: FOUNDER_TIERS.flatMap((tier) => (packs.founder.has(tier) ? [packOffer(tier, packs.founder.get(tier)!, sizes)] : [])) }
        : null,
    };
  },

  async view(d1: D1Database, shopId: string, cardId: string, now: Date): Promise<MemberCardView | null> {
    const db = createShopDb(d1, shopId);
    const card = await db.memberCard.findUnique({ where: { id: cardId } });
    if (!card) return null;
    const today = istDay(now);
    const [order, events] = await Promise.all([loadOrder(db, card), db.cardEvent.findMany({ where: { cardId }, orderBy: { createdAt: 'desc' }, take: 30 })]);
    const [people, founder] = await Promise.all([
      db.user.findMany({ where: { id: { in: [...new Set(events.map((e) => e.userId))] } }, select: { id: true, name: true } }),
      founderPlace(db, card, order, today),
    ]);
    const tier = tierOf(card, order);
    const orderIds = [...new Set(events.flatMap((e) => (e.orderId ? [e.orderId] : [])))];
    /** Every sale of this card that stands: the first one, then each renewal. */
    const sales = await db.shopPlanOrder.findMany({
      where: { id: { in: orderIds } },
      select: { id: true, saleJobId: true, price: true, status: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    const state = cardState(parseCardStatus(card.status), order, today);
    const base = {
      id: card.id,
      label: cardLabel(card.number),
      tier,
      name: order?.title ?? cardName(card),
      founder,
      state,
      canRenew: renewable(state, order, today),
      blockedReason: card.blockedReason,
      events: events.map((e) => {
        const sale = e.kind === 'sold' ? sales.find((o) => o.id === e.orderId) : undefined;
        return {
          kind: e.kind as CardEventKind,
          note: e.note,
          by: people.find((p) => p.id === e.userId)?.name ?? '',
          at: e.createdAt.toISOString(),
          sale: sale ? { jobId: sale.saleJobId, price: sale.price, renewal: sales.some((o) => o.status !== 'void' && o.createdAt < sale.createdAt) } : null,
        };
      }),
    };
    if (!order) return { ...base, plan: null, credit: { total: 0, lots: [] } };

    // Its washes before a renewal stay in its history.
    const past = [...new Set([order.id, ...sales.filter((o) => o.status !== 'void').map((o) => o.id)])];
    const [pack, onCard, history, gone, credits, lots, customer, soldOn] = await Promise.all([
      shopPlanRepo.pack(d1, shopId, order),
      carsOn(db, order.id),
      db.shopPlanUse.findMany({ where: { orderId: { in: past } }, orderBy: { createdAt: 'desc' }, take: 80 }),
      db.cardVehicle.count({ where: { orderId: order.id, removedReason: 'changed' } }),
      db.cardCredit.findMany({ where: { orderId: { in: past } }, select: { jobId: true, amount: true } }),
      customerCredits(d1, shopId, order.customerId, today),
      db.customer.findUnique({ where: { id: order.customerId }, select: { id: true, name: true, phone: true } }),
      db.cardVehicle.findMany({ where: { orderId: { in: past }, removedReason: 'new_owner' }, orderBy: { removedAt: 'desc' }, take: 10 }),
    ]);
    const uses = history.filter((u) => u.orderId === order.id);
    const vehicles = await db.vehicle.findMany({
      where: { id: { in: [...new Set([...onCard.map((c) => c.vehicleId), ...history.map((u) => u.vehicleId), ...soldOn.map((c) => c.vehicleId)])] } },
      include: { vehicleType: { select: { name: true } }, customer: { select: { name: true } } },
    });
    const [open, sizes, names, services] = await Promise.all([
      base.state === 'running' ? openWashes(db, onCard.map((c) => c.vehicleId), now) : openWashes(db, [], now),
      cardSizesOfTypes(d1, shopId, vehicles.map((v) => v.vehicleTypeId)),
      catalogNames(d1, pack.map((w) => w.catalogServiceId)),
      db.service.findMany({ where: { catalogServiceId: { in: pack.map((w) => w.catalogServiceId) }, active: true }, select: { id: true, name: true, catalogServiceId: true } }),
    ]);
    const size = order.cardSize as CardSize;
    const terms = parseCardTerms(order.cardTerms);
    // The same last day is one line, however many washes saved it.
    const byDay = new Map<string, number>();
    for (const l of lots) byDay.set(l.useBy, (byDay.get(l.useBy) ?? 0) + l.left);
    // A car sold on to someone else leaves the card by itself; its history says so.
    const left = soldOn.flatMap((c) => {
      const v = vehicles.find((x) => x.id === c.vehicleId);
      return v && c.removedAt
        ? [{ kind: 'car_removed' as const, note: `${v.registrationNumber} · New owner`, by: '', at: c.removedAt.toISOString(), sale: null }]
        : [];
    });
    return {
      ...base,
      events: [...base.events, ...left].sort((a, b) => b.at.localeCompare(a.at)),
      plan: {
        orderId: order.id,
        size,
        sizeName: CARD_SIZE_NAME[size],
        washes: pack.map((w) => {
          const s = services.find((x) => x.catalogServiceId === w.catalogServiceId);
          return {
            key: w.catalogServiceId,
            name: names.get(w.catalogServiceId) ?? 'Wash',
            service: s ? { id: s.id, name: s.name } : null,
            left: Math.max(0, w.washesTotal - w.washesUsed),
            total: w.washesTotal,
          };
        }),
        washesUsed: order.washesUsed,
        washesTotal: order.washesTotal,
        startsOn: order.startsOn,
        endsOn: order.endsOn,
        price: order.price,
        creditUsed: order.creditUsed,
        saleJobId: order.saleJobId,
        customer: { id: order.customerId, name: customer?.name ?? '', phone: customer?.phone ?? null },
        cars: onCard.flatMap((c) => {
          const v = vehicles.find((x) => x.id === c.vehicleId);
          if (!v) return [];
          const carSize = sizes.get(v.vehicleTypeId) ?? null;
          const mine = uses.filter((u) => u.vehicleId === v.id);
          const usedToday = mine.some((u) => u.day === today);
          const wash = usedToday ? undefined : open.get(v.id);
          return [
            {
              vehicleId: v.id,
              registrationNumber: v.registrationNumber,
              typeId: v.vehicleTypeId,
              typeName: v.vehicleType.name,
              make: v.make,
              model: v.model,
              size: carSize,
              bigger: !!carSize && isBiggerCar(carSize, size),
              usedToday,
              uses: mine.length,
              ownerName: v.customerId === order.customerId ? null : v.customer.name,
              openWash: wash ? { jobId: wash.jobId, wash: wash.wash, total: wash.total } : null,
            },
          ];
        }),
        maxCars: terms.maxCars,
        carChangesLeft: Math.max(0, terms.carChanges - gone),
        transferred: order.transferredAt != null,
        uses: history.slice(0, 40).map((u) => ({
          jobId: u.jobId,
          day: u.day,
          at: u.createdAt.toISOString(),
          registrationNumber: vehicles.find((v) => v.id === u.vehicleId)?.registrationNumber ?? '',
          wash: names.get(u.catalogServiceId ?? '') ?? 'Wash',
          credit: credits.find((c) => c.jobId === u.jobId)?.amount ?? 0,
        })),
      },
      credit: {
        total: lots.reduce((n, l) => n + l.left, 0),
        lots: [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([useBy, amount]) => ({ useBy, amount })),
      },
    };
  },

  /** Cards that can be filled again: the ones a car is on, or the ones a customer holds. */
  async toRenew(d1: D1Database, shopId: string, by: { registrationNumber: string } | { customerId: string }, now: Date) {
    const today = istDay(now);
    const car = 'registrationNumber' in by;
    const rows = await queryRows<{ id: string; number: number; tier: string; founderNo: number | null; status: string; title: string; used: number; total: number; endsOn: string; orderStatus: string }>(
      d1,
      `SELECT m.id, m.number, o.card_tier AS tier, m.founder_no AS founderNo, m.status, o.title, o.washes_used AS used, o.washes_total AS total, o.ends_on AS endsOn, o.status AS orderStatus
       FROM member_cards m JOIN shop_plan_orders o ON o.shop_id = m.shop_id AND o.id = m.order_id
       WHERE m.shop_id = ? AND m.status = 'active' AND ${
         car
           ? `EXISTS (SELECT 1 FROM card_vehicles cv JOIN vehicles v ON v.shop_id = cv.shop_id AND v.id = cv.vehicle_id
                WHERE cv.shop_id = o.shop_id AND cv.order_id = o.id AND cv.removed_at IS NULL AND v.registration_number = ?)`
           : 'o.customer_id = ?'
       }
       ORDER BY o.created_at DESC LIMIT 5`,
      [shopId, car ? by.registrationNumber : by.customerId],
    );
    return rows.flatMap((r) => {
      const state = cardState(parseCardStatus(r.status), { washesUsed: r.used, washesTotal: r.total, endsOn: r.endsOn, status: r.orderStatus }, today);
      return state === 'finished' || state === 'ended' ? [{ id: r.id, label: cardLabel(r.number), tier: parseCardTier(r.tier)!, founderNo: r.founderNo, name: r.title, state }] : [];
    });
  },

  /** Cards by number, holder's name or phone, or a registered car; the newest sold when nothing is typed. */
  async search(d1: D1Database, shopId: string, q: string, now: Date) {
    const text = q.trim();
    const ref = text ? parseCardRef(text) : null;
    const like = `%${text.replace(/[%_\\]/g, '')}%`;
    const plate = `%${text.toUpperCase().replace(/[^A-Z0-9]/g, '')}%`;
    const byRef = ref ? ('number' in ref ? 'm.number = ?' : 'm.code = ?') : '0 = ?';
    const byWords = text.length >= 3;
    const rows = await queryRows<{
      id: string; number: number; tier: string; founderNo: number | null; orderTier: string | null; status: string; title: string | null; used: number | null; total: number | null;
      endsOn: string | null; orderStatus: string | null; name: string | null; phone: string | null; cars: string | null;
    }>(
      d1,
      `SELECT m.id, m.number, m.tier, m.founder_no AS founderNo, o.card_tier AS orderTier, m.status, o.title, o.washes_used AS used, o.washes_total AS total, o.ends_on AS endsOn, o.status AS orderStatus,
              c.name, c.phone,
              (SELECT group_concat(v.registration_number, ', ') FROM card_vehicles cv JOIN vehicles v ON v.shop_id = cv.shop_id AND v.id = cv.vehicle_id
               WHERE cv.shop_id = m.shop_id AND cv.order_id = o.id AND cv.removed_at IS NULL) AS cars
       FROM member_cards m
         LEFT JOIN shop_plan_orders o ON o.shop_id = m.shop_id AND o.id = m.order_id
         LEFT JOIN customers c ON c.shop_id = o.shop_id AND c.id = o.customer_id
       WHERE m.shop_id = ? AND ${
         text
           ? `(${byRef}${byWords ? ` OR (m.status != 'new' AND (c.name LIKE ? OR c.phone LIKE ? OR EXISTS (
                SELECT 1 FROM card_vehicles cv JOIN vehicles v ON v.shop_id = cv.shop_id AND v.id = cv.vehicle_id
                WHERE cv.shop_id = m.shop_id AND cv.order_id = o.id AND cv.removed_at IS NULL AND ? != '%%' AND v.registration_number LIKE ?)))` : ''})`
           : `m.status != 'new'`
       }
       ORDER BY o.created_at DESC, m.number LIMIT 30`,
      [shopId, ...(text ? [ref ? ('number' in ref ? ref.number : ref.code) : 1, ...(byWords ? [like, like, plate, plate] : [])] : [])],
    );
    const today = istDay(now);
    return rows.map((r) => {
      return {
        id: r.id,
        label: cardLabel(r.number),
        tier: tierOf(r, r.orderTier ? { cardTier: r.orderTier } : null),
        founderNo: r.founderNo,
        name: r.title ?? cardName(r),
        state: cardState(
          parseCardStatus(r.status),
          r.endsOn != null ? { washesUsed: r.used!, washesTotal: r.total!, endsOn: r.endsOn, status: r.orderStatus! } : null,
          today,
        ),
        washesLeft: r.total != null ? Math.max(0, r.total - r.used!) : null,
        washesTotal: r.total,
        endsOn: r.endsOn,
        customer: r.name != null || r.phone != null ? { name: r.name ?? '', phone: r.phone } : null,
        cars: r.cars ? r.cars.split(', ') : [],
      };
    });
  },

  /** The sale this id already made, or null: a retry goes straight to its bill. */
  async saleOf(db: DbClient, saleId: string) {
    return db.shopPlanOrder.findFirst({ where: { saleJobId: saleId }, select: { id: true, customerId: true } });
  },

  /** What a card costs for these cars and this customer, and anything in the way. Writes nothing. */
  async quote(
    d1: D1Database,
    shopId: string,
    input: { cardId: string; customerId?: string | null; phone: string | null; cars: CardCarInput[]; plan?: FounderTier; canShrink: boolean; now: Date },
  ) {
    const db = createShopDb(d1, shopId);
    const card = await db.memberCard.findUnique({ where: { id: input.cardId } });
    if (!card) return no('Card not found.');
    const today = istDay(input.now);
    const [found, last] = await Promise.all([customerRepo.findBuyer(db, input), loadOrder(db, card)]);
    if (!found.ok) return found;
    const customer = found.customer;
    const state = cardState(parseCardStatus(card.status), last, today);
    if (state === 'blocked') return no('This card is blocked. Use another card.');
    if (state === 'running' && !renewable(state, last, today)) return no(stillRunning(card.number, last));
    // A finished card can be filled again, only for the customer who has it.
    if (last && state !== 'new' && (customer ? customer.id !== last.customerId : input.phone != null)) {
      return no(`${cardLabel(card.number)} belongs to another customer. Use a new card.`);
    }
    const cars = await saleCars(d1, shopId, input.cars, input.canShrink);
    const founder = await founderPlace(db, card, state === 'new' ? null : last, today);
    const picked = await packFor(d1, shopId, card, founder, input.plan);
    if (!picked.ok) return picked;
    const priced = await priceFor(d1, shopId, picked.pack, cars.map((c) => c.vehicleTypeId));
    if (!priced.ok) return priced;
    const known = cars.flatMap((c) => (c.vehicle ? [c.vehicle.id] : []));
    const [lots, taken, plans, open] = await Promise.all([
      customer ? customerCredits(d1, shopId, customer.id, today) : [],
      onOthersCard(d1, shopId, known, customer?.id ?? null, today),
      customer ? customerRunning(d1, shopId, customer.id, today) : [],
      openWashes(db, known, input.now),
    ]);
    const credit = lots.reduce((n, l) => n + l.left, 0);
    const paid = cardPayment(priced.price, credit);
    const pack = new Set(picked.pack.washes.map((w) => w.catalogServiceId));
    return {
      ok: true as const,
      value: {
        size: priced.size,
        price: priced.price,
        listTotal: priced.listTotal,
        creditAvailable: credit,
        credit: paid.credit,
        pay: paid.pay,
        /** What this sale holds: a founder card renewed too late gets the usual pack. */
        washesTotal: picked.pack.washesTotal,
        founder: picked.pack.founder,
        endsOn: planLastDay(today, picked.pack.months),
        customer: customer ? { id: customer.id, name: personName(customer.name), phone: customer.phone } : null,
        /** What they already have with washes left: selling another is fine, but they should know. */
        running: plans,
        /** Washes on the board now that this card can pay for once it's sold. */
        todayWashes: cars.flatMap((c) => {
          const w = c.vehicle ? open.get(c.vehicle.id) : undefined;
          const line = w?.lines.find((l) => l.catalogServiceId && pack.has(l.catalogServiceId));
          return w && line ? [{ jobId: w.jobId, registrationNumber: c.registrationNumber, wash: w.wash, total: w.total, after: w.total - line.price }] : [];
        }),
        cars: cars.map((c) => {
          const other = c.vehicle && !c.bought ? taken.get(c.vehicle.id) : undefined;
          return {
            registrationNumber: c.registrationNumber,
            size: c.size,
            vehicleTypeId: c.vehicleTypeId,
            /** Saved under someone else (a family member's car stays theirs, unless it was bought). */
            savedUnder: c.vehicle && c.vehicle.customerId !== customer?.id ? (personName(c.vehicle.customer.name) ?? 'Another customer') : null,
            onCard: other ?? null,
            /** Bought from its last owner: the card it comes off when this one is sold. */
            leaves: c.vehicle && c.bought ? (taken.get(c.vehicle.id)?.label ?? null) : null,
            problem: c.problem ?? (other ? `${c.registrationNumber} is already on ${other.cardId ? `card ${other.label}` : other.label}. Take it off there first.` : null),
          };
        }),
      },
    };
  },

  /**
   * Sells a card: the pack of washes, the cars on it, the credit that pays for part of it, and the
   * card itself, all in one write. `saleId` is the client's id for the sale (and its bill), so a
   * retry sells it once. `expectPay` is what the counter told the customer: if the price or credit
   * moved since, nothing is sold.
   */
  async sell(
    d1: D1Database,
    shopId: string,
    input: Actor & {
      saleId: string;
      cardId: string;
      customerId: string;
      cars: { vehicleId: string; vehicleTypeId: string }[];
      expectPay: number;
      /** A founder card: the plan picked, and the washes the customer was told. */
      plan?: FounderTier;
      expectWashes?: number;
      paymentMethod: PaymentMethod;
    },
  ): Promise<ShopPlanResult<{ orderId: string; vehicleId: string; price: number; credit: number; pay: number; endsOn: string }>> {
    const db = createShopDb(d1, shopId);
    const done = async () => {
      const o = await db.shopPlanOrder.findFirst({ where: { saleJobId: input.saleId } });
      return o ? { ok: true as const, value: { orderId: o.id, vehicleId: o.vehicleId, price: o.price + o.creditUsed, credit: o.creditUsed, pay: o.price, endsOn: o.endsOn } } : null;
    };
    const already = await done();
    if (already) return already;

    const card = await db.memberCard.findUnique({ where: { id: input.cardId } });
    if (!card) return no('Card not found.');
    const today = istDay(input.now);
    const last = await loadOrder(db, card);
    const state = cardState(parseCardStatus(card.status), last, today);
    if (state === 'blocked') return no('This card is blocked. Use another card.');
    if (state === 'running' && !renewable(state, last, today)) return no(stillRunning(card.number, last));
    // A finished card can be filled again, for the customer who has it.
    if (last && state !== 'new' && last.customerId !== input.customerId) return no(`${cardLabel(card.number)} belongs to another customer. Use a new card.`);

    const founder = await founderPlace(db, card, state === 'new' ? null : last, today);
    const picked = await packFor(d1, shopId, card, founder, input.plan);
    if (!picked.ok) return picked;
    const { tier, pack } = picked;
    if (input.expectWashes != null && input.expectWashes !== pack.washesTotal) return no(`This card now gets ${pack.washesTotal} washes. Check it and sell again.`);
    const priced = await priceFor(d1, shopId, pack, input.cars.map((c) => c.vehicleTypeId));
    if (!priced.ok) return priced;
    const vehicleIds = [...new Set(input.cars.map((c) => c.vehicleId))];
    const terms = newCardTerms(tier, pack.washes.map((w) => w.catalogServiceId), pack.washes.map((w) => w.kind));
    if (vehicleIds.length !== input.cars.length) return no('The same car is there twice.');
    if (vehicleIds.length > terms.maxCars) return no(`A card can have ${terms.maxCars} cars at most.`);
    const [taken, lots] = await Promise.all([
      onOthersCard(d1, shopId, vehicleIds, input.customerId, today),
      customerCredits(d1, shopId, input.customerId, today),
    ]);
    if (taken.size) return no(`A car is already on card ${[...taken.values()][0]!.label}. Take it off there first.`);
    const paid = cardPayment(priced.price, lots.reduce((n, l) => n + l.left, 0));
    if (paid.pay !== input.expectPay) return no('The price just changed. Check it and sell again.');

    const [, other] = pack.washes;
    const orderId = newId();
    const endsOn = planLastDay(today, pack.months);
    const main = input.cars.find((c) => c.vehicleTypeId === priced.typeId)!;
    const spends = spendCredits(lots, paid.credit);
    try {
      await runStatements(d1, [
        {
          // Only while the card is as it was read. If not, no order is written and the rows below
          // (which point at it) make the whole sale fail.
          sql: `INSERT INTO shop_plan_orders (id, shop_id, plan_id, customer_id, vehicle_id, title, catalog_service_id, upgrade_service_id, upgrade_every,
                  washes_total, upgrades_total, price, payment_method, sale_job_id, starts_on, ends_on, sold_by_user_id,
                  card_tier, card_size, card_type_id, card_terms, credit_used, founder)
                SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
                WHERE EXISTS (SELECT 1 FROM member_cards WHERE shop_id = ? AND id = ? AND status = ? AND order_id IS ?)`,
          params: [
            orderId, shopId, pack.planId, input.customerId, main.vehicleId, pack.name, pack.washes[0]!.catalogServiceId,
            other?.catalogServiceId ?? null, pack.upgradeEvery, pack.washesTotal, other?.count ?? 0, paid.pay,
            input.paymentMethod, input.saleId, today, endsOn, input.userId,
            tier, priced.size, priced.typeId, JSON.stringify(terms), paid.credit, pack.founder ? 1 : 0,
            shopId, card.id, card.status, card.orderId,
          ],
        },
        ...insertRows(
          'shop_plan_order_washes',
          ['shop_id', 'order_id', 'catalog_service_id', 'washes_total', 'sort_order'],
          pack.washes.map((w, i) => [shopId, orderId, w.catalogServiceId, w.count, i]),
        ),
        ...insertRows(
          'card_vehicles',
          ['id', 'shop_id', 'order_id', 'vehicle_id', 'added_by_user_id'],
          input.cars.map((c) => [newId(), shopId, orderId, c.vehicleId, input.userId]),
        ),
        // Credit spent twice at once breaks the table's own limit, which undoes the whole sale.
        ...spends.flatMap((s) => [
          { sql: 'UPDATE card_credits SET spent = spent + ? WHERE shop_id = ? AND id = ?', params: [s.amount, shopId, s.id] },
          { sql: 'INSERT INTO card_credit_spends (shop_id, order_id, credit_id, amount) VALUES (?, ?, ?, ?)', params: [shopId, orderId, s.id, s.amount] },
        ]),
        {
          sql: `UPDATE member_cards SET status = 'active', order_id = ?, updated_at = ${SQL_NOW} WHERE shop_id = ? AND id = ?`,
          params: [orderId, shopId, card.id],
        },
        // Washes left when its time ran out end with it, so only the new ones are on the card.
        ...(last && last.status !== 'void'
          ? [{ sql: `UPDATE shop_plan_orders SET status = 'ended', ended_at = COALESCE(ended_at, ${SQL_NOW}) WHERE shop_id = ? AND id = ? AND status = 'active'`, params: [shopId, last.id] }]
          : []),
        event(shopId, { cardId: card.id, orderId, kind: 'sold', note: paid.credit ? `₹${paid.credit / 100} paid with credit` : null, userId: input.userId }),
      ]);
    } catch (e) {
      if (!isUniqueClash(e)) throw e;
      return (await done()) ?? no('This card or its credit was just used on another phone. Check it and try again.');
    }
    return { ok: true, value: { orderId, vehicleId: main.vehicleId, price: priced.price, credit: paid.credit, pay: paid.pay, endsOn } };
  },

  /** What putting a car on a card means: free, or a bigger car's two ways to pay. */
  async carQuote(d1: D1Database, shopId: string, input: { cardId: string; registrationNumber: string; vehicleTypeId: string; bought?: boolean; now: Date }) {
    const on = await running(d1, shopId, input.cardId, input.now);
    if (!on.ok) return on;
    const { db, order, size, terms } = on;
    const [sizes, cars, vehicle, pack] = await Promise.all([
      cardSizesOfTypes(d1, shopId, [input.vehicleTypeId]),
      carsOn(db, order.id),
      db.vehicle.findFirst({ where: { registrationNumber: input.registrationNumber }, select: { id: true, customerId: true, customer: { select: { name: true } } } }),
      shopPlanRepo.pack(d1, shopId, order),
    ]);
    const carSize = sizes.get(input.vehicleTypeId);
    if (!carSize) return no('Membership cards are for cars only.');
    const already = !!vehicle && cars.some((c) => c.vehicleId === vehicle.id);
    if (!already) {
      const full = addCarProblem(terms, cars.length);
      if (full) return no(full);
      const taken = vehicle && !input.bought ? (await onOthersCard(d1, shopId, [vehicle.id], order.customerId, istDay(input.now))).get(vehicle.id) : undefined;
      if (taken) return no(`${input.registrationNumber} is already on card ${taken.label}. Take it off there first.`);
    }
    const bigger = isBiggerCar(carSize, size);
    const [mine, theirs, services, names] = await Promise.all([
      bigger && order.cardTypeId ? hubPrices(d1, shopId, order.cardTypeId) : new Map<string, number>(),
      bigger ? hubPrices(d1, shopId, input.vehicleTypeId) : new Map<string, number>(),
      db.service.findMany({ where: { catalogServiceId: { in: pack.map((w) => w.catalogServiceId) }, active: true }, select: { id: true, catalogServiceId: true } }),
      catalogNames(d1, pack.map((w) => w.catalogServiceId)),
    ]);
    return {
      ok: true as const,
      value: {
        already,
        carSize,
        cardSize: size,
        bigger,
        savedUnder: vehicle && vehicle.customerId !== order.customerId ? vehicle.customer.name : null,
        /** Move the card up now: pays once, for every wash left. */
        upgradePrice: bigger ? cardUpgradePrice(terms, size, carSize, pack.map((w) => ({ catalogServiceId: w.catalogServiceId, left: w.washesTotal - w.washesUsed }))) : 0,
        /** Or leave the card as it is: this much more each visit. */
        eachVisit: bigger
          ? pack.flatMap((w) => {
              const s = services.find((x) => x.catalogServiceId === w.catalogServiceId);
              const extra = s ? (theirs.get(s.id) ?? 0) - (mine.get(s.id) ?? 0) : 0;
              return w.washesUsed < w.washesTotal && extra > 0 ? [{ name: names.get(w.catalogServiceId) ?? 'Wash', extra }] : [];
            })
          : [],
        /** Or a smaller car: the credit each wash saves. */
        credits: pack.flatMap((w) => {
          const amount = washCredit(terms, size, carSize, w.catalogServiceId);
          return amount ? [{ name: names.get(w.catalogServiceId) ?? 'Wash', amount }] : [];
        }),
      },
    };
  },

  /** Registers a car on a card without charging (a bigger one then pays the difference each visit). */
  async addCar(d1: D1Database, shopId: string, input: Actor & { cardId: string; vehicleId: string; registrationNumber: string; vehicleTypeId: string }): Promise<ShopPlanResult<null>> {
    const quote = await memberCardRepo.carQuote(d1, shopId, input);
    if (!quote.ok) return quote;
    if (quote.value.already) return { ok: true, value: null };
    const on = await running(d1, shopId, input.cardId, input.now);
    if (!on.ok) return on;
    const rowId = newId();
    try {
      await runStatements(d1, [
        addCarSql(shopId, { rowId, orderId: on.order.id, vehicleId: input.vehicleId, userId: input.userId, maxCars: on.terms.maxCars }),
        {
          sql: `INSERT INTO card_events (id, shop_id, card_id, order_id, kind, note, user_id)
                SELECT ?, ?, ?, ?, 'car_added', ?, ? WHERE EXISTS (SELECT 1 FROM card_vehicles WHERE id = ?)`,
          params: [newId(), shopId, on.card.id, on.order.id, input.registrationNumber, input.userId, rowId],
        },
      ]);
    } catch (e) {
      if (!isUniqueClash(e)) throw e;
    }
    const there = await on.db.cardVehicle.count({ where: { orderId: on.order.id, vehicleId: input.vehicleId, removedAt: null } });
    return there ? { ok: true, value: null } : no(`This card already has ${on.terms.maxCars} cars, the most it can have.`);
  },

  /**
   * Moves a card up to a bigger car's size for the washes left, and registers the car. `feeId` is
   * the client's id for the payment (and its bill): a retry charges once.
   */
  async upgrade(
    d1: D1Database,
    shopId: string,
    input: Actor & { feeId: string; cardId: string; vehicleId: string; registrationNumber: string; vehicleTypeId: string; expectPay: number },
  ): Promise<ShopPlanResult<{ orderId: string; customerId: string; amount: number; title: string }>> {
    const db = createShopDb(d1, shopId);
    const done = await db.cardFee.findFirst({ where: { jobId: input.feeId } });
    if (done) {
      const o = await db.shopPlanOrder.findUnique({ where: { id: done.orderId } });
      return { ok: true, value: { orderId: done.orderId, customerId: o!.customerId, amount: done.amount, title: o!.title } };
    }
    const quote = await memberCardRepo.carQuote(d1, shopId, input);
    if (!quote.ok) return quote;
    if (!quote.value.bigger) return no('This car isn’t bigger than the card: add it free.');
    const amount = quote.value.upgradePrice;
    if (amount !== input.expectPay) return no('The price just changed. Check it and try again.');
    const on = await running(d1, shopId, input.cardId, input.now);
    if (!on.ok) return on;
    const paid = 'EXISTS (SELECT 1 FROM card_fees WHERE shop_id = ? AND id = ?)';
    const feeRow = newId();
    await runStatements(d1, [
      {
        // Charged only if no wash was used and no size changed since the price was worked out.
        sql: `INSERT INTO card_fees (id, shop_id, order_id, job_id, kind, amount, from_size, from_type_id, created_by_user_id)
              SELECT ?, ?, ?, ?, 'upgrade', ?, ?, ?, ? WHERE EXISTS (
                SELECT 1 FROM shop_plan_orders WHERE shop_id = ? AND id = ? AND status = 'active' AND card_size = ? AND washes_used = ?)`,
        params: [feeRow, shopId, on.order.id, input.feeId, amount, on.size, on.order.cardTypeId, input.userId, shopId, on.order.id, on.size, on.order.washesUsed],
      },
      {
        sql: `UPDATE shop_plan_orders SET card_size = ?, card_type_id = ? WHERE shop_id = ? AND id = ? AND ${paid}`,
        params: [quote.value.carSize, input.vehicleTypeId, shopId, on.order.id, shopId, feeRow],
      },
      ...(quote.value.already ? [] : [addCarSql(shopId, { rowId: newId(), orderId: on.order.id, vehicleId: input.vehicleId, userId: input.userId, maxCars: on.terms.maxCars, feeRow })]),
      {
        sql: `INSERT INTO card_events (id, shop_id, card_id, order_id, kind, note, user_id) SELECT ?, ?, ?, ?, 'upgraded', ?, ? WHERE ${paid}`,
        params: [newId(), shopId, on.card.id, on.order.id, `${input.registrationNumber} · now for ${CARD_SIZE_NAME[quote.value.carSize]} · ₹${amount / 100}`, input.userId, shopId, feeRow],
      },
    ]);
    const fee = await db.cardFee.findFirst({ where: { jobId: input.feeId } });
    return fee ? { ok: true, value: { orderId: on.order.id, customerId: on.order.customerId, amount, title: on.order.title } } : no('This card was just used. Check the price and try again.');
  },

  async removeCar(d1: D1Database, shopId: string, input: Actor & { cardId: string; vehicleId: string; isOwner: boolean }): Promise<ShopPlanResult<null>> {
    const on = await running(d1, shopId, input.cardId, input.now);
    if (!on.ok) return on;
    const { db, order, card, terms } = on;
    const [row, uses, changes, vehicle] = await Promise.all([
      db.cardVehicle.findFirst({ where: { orderId: order.id, vehicleId: input.vehicleId, removedAt: null } }),
      db.shopPlanUse.count({ where: { orderId: order.id, vehicleId: input.vehicleId } }),
      db.cardVehicle.count({ where: { orderId: order.id, removedReason: 'changed' } }),
      db.vehicle.findUnique({ where: { id: input.vehicleId }, select: { registrationNumber: true } }),
    ]);
    if (!row) return { ok: true, value: null };
    const problem = removeCarProblem(terms, { changesUsed: changes, carUsedCard: uses > 0, isOwner: input.isOwner });
    if (problem) return no(problem);
    await runStatements(d1, [
      {
        sql: `UPDATE card_vehicles SET removed_at = ${SQL_NOW}, removed_by_user_id = ?, removed_reason = ? WHERE shop_id = ? AND id = ? AND removed_at IS NULL`,
        params: [input.userId, uses > 0 ? 'changed' : 'mistake', shopId, row.id],
      },
      event(shopId, { cardId: card.id, orderId: order.id, kind: 'car_removed', note: vehicle?.registrationNumber, userId: input.userId }),
    ]);
    return { ok: true, value: null };
  },

  /** A lost card: nobody can open it by scanning. Its cars can still use their washes. */
  async block(d1: D1Database, shopId: string, input: Actor & { cardId: string; reason: string }): Promise<ShopPlanResult<null>> {
    const db = createShopDb(d1, shopId);
    const card = await db.memberCard.findUnique({ where: { id: input.cardId } });
    if (!card) return no('Card not found.');
    if (card.status === 'blocked') return { ok: true, value: null };
    await runStatements(d1, [
      { sql: `UPDATE member_cards SET status = 'blocked', blocked_at = ${SQL_NOW}, blocked_reason = ?, updated_at = ${SQL_NOW} WHERE shop_id = ? AND id = ?`, params: [input.reason, shopId, card.id] },
      event(shopId, { cardId: card.id, orderId: card.orderId, kind: 'blocked', note: input.reason, userId: input.userId }),
    ]);
    return { ok: true, value: null };
  },

  /** The lost card turned up before it was replaced. */
  async unblock(d1: D1Database, shopId: string, input: Actor & { cardId: string }): Promise<ShopPlanResult<null>> {
    const db = createShopDb(d1, shopId);
    const card = await db.memberCard.findUnique({ where: { id: input.cardId } });
    if (!card) return no('Card not found.');
    if (card.status !== 'blocked') return { ok: true, value: null };
    if (card.orderId && (await db.memberCard.count({ where: { orderId: card.orderId, status: 'active' } }))) return no('This card was replaced by a new one, so it can’t be used again.');
    try {
      await runStatements(d1, [
        {
          sql: `UPDATE member_cards SET status = CASE WHEN order_id IS NULL THEN 'new' ELSE 'active' END, blocked_at = NULL, blocked_reason = NULL, updated_at = ${SQL_NOW} WHERE shop_id = ? AND id = ?`,
          params: [shopId, card.id],
        },
        event(shopId, { cardId: card.id, orderId: card.orderId, kind: 'unblocked', userId: input.userId }),
      ]);
    } catch (e) {
      if (isUniqueClash(e)) return no('This card was replaced by a new one, so it can’t be used again.');
      throw e;
    }
    return { ok: true, value: null };
  },

  /**
   * Moves a lost card's plan to a new card of the same colour and blocks the old one. `feeId`: the
   * client's id for the replacement charge's bill; null when it's free. A founder card has no
   * spare: the same card is printed again, so `newCard` is itself and nothing moves.
   */
  async replace(
    d1: D1Database,
    shopId: string,
    input: Actor & { cardId: string; newCard: CardRef; feeId: string | null },
  ): Promise<ShopPlanResult<{ cardId: string; orderId: string; customerId: string; vehicleId: string; amount: number; title: string }>> {
    const db = createShopDb(d1, shopId);
    const [old, next] = await Promise.all([db.memberCard.findUnique({ where: { id: input.cardId } }), db.memberCard.findFirst({ where: input.newCard })]);
    const amount = input.feeId ? CARD_REPLACEMENT_FEE : 0;
    if (!old) return no('Card not found.');
    const order = await loadOrder(db, old);
    if (!order) return no('This card isn’t sold yet: just use another one.');
    const result = (cardId: string) => ({ ok: true as const, value: { cardId, orderId: order.id, customerId: order.customerId, vehicleId: order.vehicleId, amount, title: order.title } });
    if (!next) return no('No card with that number.');
    // A retry after the answer got lost.
    if (next.orderId === order.id && next.status === 'active' && next.id !== old.id) return result(next.id);
    if (old.founderNo) return next.id === old.id ? printAgain(d1, shopId, { ...input, amount }, old, order) : no('Print the same Founder card again. Another one can’t take its place.');
    if (next.founderNo) return no('A Founder card can’t replace another card. Take a new card of the same colour.');
    if (next.tier !== old.tier) return no(`Use a ${CARD_TIER_INFO[parseCardTier(old.tier)!].colour} card, the same as the lost one.`);
    if (next.status !== 'new') return no(`${cardLabel(next.number)} is already used. Take a new card.`);
    if (await db.memberCard.count({ where: { orderId: order.id, status: 'active', NOT: { id: old.id } } })) return no('This card was already replaced.');
    const state = cardState(old.status === 'blocked' ? 'active' : parseCardStatus(old.status), order, istDay(input.now));
    if (state !== 'running') return no('This card has no washes to move.');
    try {
      await runStatements(d1, [
        {
          sql: `UPDATE member_cards SET status = 'blocked', blocked_at = COALESCE(blocked_at, ${SQL_NOW}), blocked_reason = COALESCE(blocked_reason, 'Replaced'), updated_at = ${SQL_NOW} WHERE shop_id = ? AND id = ?`,
          params: [shopId, old.id],
        },
        {
          // The event needs a card that is still new: if another phone just sold it, this is NULL,
          // which the table refuses, and the whole swap is undone.
          sql: `INSERT INTO card_events (id, shop_id, card_id, order_id, kind, note, user_id)
                VALUES (?, ?, (SELECT id FROM member_cards WHERE shop_id = ? AND id = ? AND status = 'new'), ?, 'replaced', ?, ?)`,
          params: [newId(), shopId, shopId, next.id, order.id, `In place of ${cardLabel(old.number)}`, input.userId],
        },
        { sql: `UPDATE member_cards SET status = 'active', order_id = ?, updated_at = ${SQL_NOW} WHERE shop_id = ? AND id = ?`, params: [order.id, shopId, next.id] },
        event(shopId, { cardId: old.id, orderId: order.id, kind: 'replaced', note: `By ${cardLabel(next.number)}`, userId: input.userId }),
        ...(input.feeId
          ? insertRows('card_fees', ['id', 'shop_id', 'order_id', 'job_id', 'kind', 'amount', 'created_by_user_id'], [[newId(), shopId, order.id, input.feeId, 'replacement', amount, input.userId]])
          : []),
      ]);
    } catch (e) {
      if (isUniqueClash(e)) return no('That new card was just used on another phone. Take another one.');
      throw e;
    }
    return result(next.id);
  },

  /** The owner gives a card to a family member, once. Its credit goes with it. */
  async transfer(d1: D1Database, shopId: string, input: Actor & { cardId: string; customerId: string; customerName: string }): Promise<ShopPlanResult<null>> {
    const on = await running(d1, shopId, input.cardId, input.now);
    if (!on.ok) return on;
    if (on.order.customerId === input.customerId) return { ok: true, value: null };
    if (on.card.founderNo) return no('A Founder card can’t be given to anyone else.');
    if (on.order.transferredAt) return no('This card was already given to someone once.');
    await runStatements(d1, [
      { sql: `UPDATE shop_plan_orders SET customer_id = ?, transferred_at = ${SQL_NOW} WHERE shop_id = ? AND id = ? AND transferred_at IS NULL`, params: [input.customerId, shopId, on.order.id] },
      event(shopId, { cardId: on.card.id, orderId: on.order.id, kind: 'transferred', note: `To ${input.customerName}`, userId: input.userId }),
    ]);
    return { ok: true, value: null };
  },

  /** More days on one card, or (no `cardId`) on every running card: the shop was shut. */
  async extend(d1: D1Database, shopId: string, input: Actor & { cardId?: string; days: number; reason: string }): Promise<ShopPlanResult<{ cards: number }>> {
    const db = createShopDb(d1, shopId);
    const today = istDay(input.now);
    const cards = await db.memberCard.findMany({ where: { status: 'active', ...(input.cardId ? { id: input.cardId } : {}) } });
    const orders = await db.shopPlanOrder.findMany({
      where: { id: { in: cards.map((c) => c.orderId!) } },
      select: { id: true, endsOn: true, washesUsed: true, washesTotal: true, status: true },
    });
    const due = cards.flatMap((card) => {
      const order = orders.find((o) => o.id === card.orderId);
      if (!order) return [];
      const state = cardState('active', order, today);
      // The owner may bring one card back after its time; "every card" means those still running.
      return state === 'running' || (state === 'ended' && input.cardId) ? [{ card, order }] : [];
    });
    if (!due.length) return no(input.cardId ? 'This card can’t be extended.' : 'No card is running.');
    await runStatements(
      d1,
      due.flatMap(({ card, order }) => {
        const endsOn = addDaysTo(order.endsOn < today && input.cardId ? today : order.endsOn, input.days);
        return [
          { sql: 'UPDATE shop_plan_orders SET ends_on = ? WHERE shop_id = ? AND id = ?', params: [endsOn, shopId, order.id] },
          event(shopId, { cardId: card.id, orderId: order.id, kind: 'extended', note: `${input.days} days, to ${endsOn} · ${input.reason}`, userId: input.userId }),
        ];
      }),
    );
    return { ok: true, value: { cards: due.length } };
  },

  // ─── Cancelling bills ──────────────────────────────────────────────────────

  /** Why a card's bill (its sale, or a later payment) can't be voided, or null. */
  async billProblem(db: DbClient, jobId: string): Promise<string | null> {
    const fee = await db.cardFee.findFirst({ where: { jobId, voidedAt: null } });
    if (fee?.kind === 'upgrade') {
      const [uses, later] = await Promise.all([
        db.shopPlanUse.count({ where: { orderId: fee.orderId, createdAt: { gt: fee.createdAt } } }),
        db.cardFee.count({ where: { orderId: fee.orderId, kind: 'upgrade', voidedAt: null, createdAt: { gt: fee.createdAt } } }),
      ]);
      if (uses) return 'The card was used after this payment, so it can’t be cancelled.';
      if (later) return 'Cancel the later payment on this card first.';
    }
    if (fee) return null;
    const order = await db.shopPlanOrder.findFirst({ where: { saleJobId: jobId, cardTier: { not: null } }, select: { id: true } });
    const paid = order ? await db.cardFee.count({ where: { orderId: order.id, voidedAt: null, amount: { gt: 0 } } }) : 0;
    return paid ? 'More was paid on this card after it was sold. Cancel that bill first.' : null;
  },

  /**
   * Undoes what a voided bill bought. A sale: the card is new again, its cars come off and the
   * credit it took goes back. An upgrade: the card goes back to its size. Safe to repeat.
   */
  async undoBill(d1: D1Database, shopId: string, jobId: string, userId: string) {
    const db = createShopDb(d1, shopId);
    const fee = await db.cardFee.findFirst({ where: { jobId, voidedAt: null } });
    if (fee) {
      const card = await db.memberCard.findFirst({ where: { orderId: fee.orderId, status: 'active' }, select: { id: true } });
      await runStatements(d1, [
        ...(fee.kind === 'upgrade'
          ? [
              {
                sql: `UPDATE shop_plan_orders SET card_size = ?, card_type_id = ? WHERE shop_id = ? AND id = ? AND EXISTS (SELECT 1 FROM card_fees WHERE shop_id = ? AND id = ? AND voided_at IS NULL)`,
                params: [fee.fromSize, fee.fromTypeId, shopId, fee.orderId, shopId, fee.id],
              },
              ...(card ? [event(shopId, { cardId: card.id, orderId: fee.orderId, kind: 'upgrade_void', userId })] : []),
            ]
          : []),
        { sql: `UPDATE card_fees SET voided_at = ${SQL_NOW} WHERE shop_id = ? AND id = ? AND voided_at IS NULL`, params: [shopId, fee.id] },
      ]);
      return;
    }
    // `shopPlanRepo.cancelSale` has already marked an unused order void.
    const order = await db.shopPlanOrder.findFirst({ where: { saleJobId: jobId, cardTier: { not: null }, status: 'void' }, select: { id: true } });
    if (!order) return;
    const cards = await db.memberCard.findMany({ where: { orderId: order.id }, select: { id: true, status: true } });
    // A cancelled renewal: the card goes back to its holder as it was before.
    const before = new Map(
      await Promise.all(
        cards.map(async (c) => {
          const [prev] = await queryRows<{ id: string }>(
            d1,
            `SELECT o.id FROM card_events e JOIN shop_plan_orders o ON o.shop_id = e.shop_id AND o.id = e.order_id
             WHERE e.shop_id = ? AND e.card_id = ? AND o.id != ? AND o.status != 'void'
               AND NOT EXISTS (SELECT 1 FROM member_cards m WHERE m.shop_id = o.shop_id AND m.order_id = o.id AND m.id != e.card_id AND m.status = 'active')
             ORDER BY o.created_at DESC LIMIT 1`,
            [shopId, c.id, order.id],
          );
          return [c.id, prev?.id ?? null] as const;
        }),
      ),
    );
    await runStatements(d1, [
      { sql: `UPDATE card_vehicles SET removed_at = ${SQL_NOW}, removed_by_user_id = ?, removed_reason = 'sale_void' WHERE shop_id = ? AND order_id = ? AND removed_at IS NULL`, params: [userId, shopId, order.id] },
      {
        sql: `UPDATE card_credits SET spent = spent - (SELECT s.amount FROM card_credit_spends s WHERE s.shop_id = card_credits.shop_id AND s.credit_id = card_credits.id AND s.order_id = ?)
              WHERE shop_id = ? AND id IN (SELECT credit_id FROM card_credit_spends WHERE shop_id = ? AND order_id = ?)`,
        params: [order.id, shopId, shopId, order.id],
      },
      { sql: 'DELETE FROM card_credit_spends WHERE shop_id = ? AND order_id = ?', params: [shopId, order.id] },
      ...cards
        .filter((c) => c.status === 'active')
        .flatMap((c) => [
          event(shopId, { cardId: c.id, orderId: order.id, kind: 'sale_void', userId }),
          ...(before.get(c.id)
            ? [
                { sql: `UPDATE member_cards SET order_id = ?, updated_at = ${SQL_NOW} WHERE shop_id = ? AND id = ?`, params: [before.get(c.id)!, shopId, c.id] },
                {
                  sql: `UPDATE shop_plan_orders SET status = 'active', ended_at = NULL WHERE shop_id = ? AND id = ? AND status = 'ended' AND washes_used < washes_total`,
                  params: [shopId, before.get(c.id)!],
                },
              ]
            : [{ sql: `UPDATE member_cards SET status = 'new', order_id = NULL, updated_at = ${SQL_NOW} WHERE shop_id = ? AND id = ?`, params: [shopId, c.id] }]),
        ]),
    ]);
  },

  // ─── Reports and the customer's page ───────────────────────────────────────

  /** The owner's view of the cards: sold and paid in a period, and everything still owed. */
  async report(d1: D1Database, shopId: string, from: Date, to: Date, now: Date) {
    const today = istDay(now);
    const db = createShopDb(d1, shopId);
    const range = [shopId, from.toISOString().replace('Z', '+00:00'), to.toISOString().replace('Z', '+00:00')];
    const [sold, fees, open, credits, stock, founders, renewals] = await Promise.all([
      queryRows<{ tier: string; n: number; paid: number; credit: number }>(
        d1,
        `SELECT CASE WHEN founder = 1 THEN 'founder' ELSE card_tier END AS tier, COUNT(*) AS n, SUM(price) AS paid, SUM(credit_used) AS credit FROM shop_plan_orders
         WHERE shop_id = ? AND card_tier IS NOT NULL AND status != 'void' AND created_at >= ? AND created_at < ? GROUP BY CASE WHEN founder = 1 THEN 'founder' ELSE card_tier END`,
        range,
      ),
      queryRows<{ kind: string; n: number; paid: number }>(
        d1,
        `SELECT kind, COUNT(*) AS n, SUM(amount) AS paid FROM card_fees WHERE shop_id = ? AND voided_at IS NULL AND created_at >= ? AND created_at < ? GROUP BY kind`,
        range,
      ),
      db.shopPlanOrder.findMany({ where: { cardTier: { not: null }, status: 'active' }, orderBy: { endsOn: 'asc' } }),
      queryRows<{ left: number; endsOn: string; terms: string | null }>(
        d1,
        `SELECT c.amount - c.spent AS left, o.ends_on AS endsOn, o.card_terms AS terms FROM card_credits c
         JOIN shop_plan_orders o ON o.shop_id = c.shop_id AND o.id = c.order_id WHERE c.shop_id = ? AND c.amount > c.spent AND o.status != 'void'`,
        [shopId],
      ),
      queryRows<{ tier: string; n: number }>(d1, `SELECT tier, COUNT(*) AS n FROM member_cards WHERE shop_id = ? AND status = 'new' AND founder_no IS NULL GROUP BY tier`, [shopId]),
      founderStock(d1, shopId),
      foundersToRenew(d1, shopId, today),
    ]);
    const live = open.filter((o) => today <= planUseBy(o.endsOn) && o.washesUsed < o.washesTotal);
    const washes = live.length
      ? await queryRows<{ id: string; left: number }>(
          d1,
          `SELECT w.catalog_service_id AS id, SUM(w.washes_total - w.washes_used) AS left FROM shop_plan_order_washes w
           JOIN shop_plan_orders o ON o.shop_id = w.shop_id AND o.id = w.order_id
           WHERE w.shop_id = ? AND o.card_tier IS NOT NULL AND o.status = 'active' AND date(o.ends_on, '+7 days') >= ? GROUP BY w.catalog_service_id`,
          [shopId, today],
        )
      : [];
    const names = await catalogNames(d1, washes.map((w) => w.id));
    const soon = live.filter((o) => o.endsOn <= addDaysTo(today, 30)).slice(0, 30);
    const [cards, customers] = await Promise.all([
      db.memberCard.findMany({ where: { orderId: { in: soon.map((o) => o.id) }, status: 'active' }, select: { id: true, number: true, orderId: true } }),
      db.customer.findMany({ where: { id: { in: soon.map((o) => o.customerId) } }, select: { id: true, name: true, phone: true } }),
    ]);
    return {
      sold: CARD_TIERS.map((tier) => {
        const r = sold.find((x) => x.tier === tier);
        return { tier, name: CARD_TIER_INFO[tier].name, count: r?.n ?? 0, paid: r?.paid ?? 0, credit: r?.credit ?? 0 };
      }),
      /** Founder cards sold and renewed in the period, and how many of the 50 are left; null where there are none. */
      founder: founders
        ? (() => {
            const f = sold.find((x) => x.tier === 'founder');
            return { count: f?.n ?? 0, paid: f?.paid ?? 0, credit: f?.credit ?? 0, left: founders.left, total: founders.total };
          })()
        : null,
      fees: (['upgrade', 'replacement'] as const).map((kind) => {
        const r = fees.find((x) => x.kind === kind);
        return { kind, count: r?.n ?? 0, paid: r?.paid ?? 0 };
      }),
      /** Running cards, the washes customers have already paid for, and that money's share. */
      running: live.length,
      washesOwed: washes.map((w) => ({ name: names.get(w.id) ?? 'Wash', left: w.left })),
      moneyForWashesOwed: live.reduce((n, o) => n + Math.round(((o.price + o.creditUsed) * (o.washesTotal - o.washesUsed)) / o.washesTotal), 0),
      creditOwed: credits.filter((c) => creditUseBy(c.endsOn, parseCardTerms(c.terms).creditMonths) >= today).reduce((n, c) => n + c.left, 0),
      /** Finished founder cards first: each loses its offer after `renewBy`. */
      endingSoon: [...renewals, ...soon.flatMap((o) => {
        const card = cards.find((c) => c.orderId === o.id);
        const who = customers.find((c) => c.id === o.customerId);
        return card ? [{ cardId: card.id, label: cardLabel(card.number), name: who?.name ?? '', phone: who?.phone ?? null, washesLeft: o.washesTotal - o.washesUsed, endsOn: o.endsOn, renewBy: null as string | null }] : [];
      })],
      unsold: CARD_TIERS.map((tier) => ({ tier, count: stock.find((s) => s.tier === tier)?.n ?? 0 })),
    };
  },

  /**
   * What the card's QR page shows anyone holding the card: washes left, its last day and credit.
   * Never a name, a phone number or a car. Null when no card has this code.
   */
  async publicView(d1: D1Database, code: string, now: Date) {
    const pdb = createPlatformDb(d1);
    const card = await pdb.memberCard.findUnique({ where: { code } });
    if (!card) return null;
    const db = createShopDb(d1, card.shopId);
    const order = await loadOrder(db, card);
    const today = istDay(now);
    const state = cardState(parseCardStatus(card.status), order, today);
    const founder = await founderPlace(db, card, order, today);
    const base = {
      label: cardLabel(card.number),
      tier: tierOf(card, order),
      name: order && state !== 'blocked' ? order.title : cardName(card),
      state,
      /** `renewBy`: only once it's time to renew. */
      founder: founder ? { no: founder.no, keeps: founder.keeps, renewBy: state === 'finished' || state === 'ended' ? founder.renewBy : null } : null,
    };
    // A lost card says nothing about the plan that was on it.
    if (!order || state === 'new' || state === 'blocked') return { ...base, washes: [], washesLeft: 0, washesTotal: 0, endsOn: null, credit: 0, creditUseBy: null };
    const [pack, lots] = await Promise.all([shopPlanRepo.pack(d1, card.shopId, order), customerCredits(d1, card.shopId, order.customerId, today)]);
    const names = await catalogNames(d1, pack.map((w) => w.catalogServiceId));
    const over = state === 'ended';
    return {
      ...base,
      washes: pack.map((w) => ({ name: names.get(w.catalogServiceId) ?? 'Wash', left: over ? 0 : Math.max(0, w.washesTotal - w.washesUsed), total: w.washesTotal })),
      washesLeft: over ? 0 : Math.max(0, order.washesTotal - order.washesUsed),
      washesTotal: order.washesTotal,
      endsOn: order.endsOn,
      credit: lots.reduce((n, l) => n + l.left, 0),
      creditUseBy: lots.map((l) => l.useBy).sort()[0] ?? null,
    };
  },
};

/** A lost founder card printed again: the same number and code, its charge, and the card working. */
async function printAgain(
  d1: D1Database,
  shopId: string,
  input: Actor & { feeId: string | null; amount: number },
  card: Card,
  order: NonNullable<Awaited<ReturnType<typeof loadOrder>>>,
) {
  const db = createShopDb(d1, shopId);
  const result = { ok: true as const, value: { cardId: card.id, orderId: order.id, customerId: order.customerId, vehicleId: order.vehicleId, amount: input.amount, title: order.title } };
  // A retry after the answer got lost.
  if (input.feeId && (await db.cardFee.count({ where: { jobId: input.feeId } }))) return result;
  if (cardState('active', order, istDay(input.now)) !== 'running') return no('This card has no washes left. Renew it first.');
  try {
    await runStatements(d1, [
      { sql: `UPDATE member_cards SET status = 'active', blocked_at = NULL, blocked_reason = NULL, updated_at = ${SQL_NOW} WHERE shop_id = ? AND id = ?`, params: [shopId, card.id] },
      event(shopId, { cardId: card.id, orderId: order.id, kind: 'replaced', note: 'Same card printed again', userId: input.userId }),
      ...(input.feeId
        ? insertRows('card_fees', ['id', 'shop_id', 'order_id', 'job_id', 'kind', 'amount', 'created_by_user_id'], [[newId(), shopId, order.id, input.feeId, 'replacement', input.amount, input.userId]])
        : []),
    ]);
  } catch (e) {
    // The same charge from two taps at once: the first one stands.
    if (!isUniqueClash(e)) throw e;
  }
  return result;
}

/** Founder cards that finished and can still be renewed with the offer, the most urgent first. */
async function foundersToRenew(d1: D1Database, shopId: string, today: string) {
  const rows = await queryRows<{ cardId: string; number: number; name: string | null; phone: string | null; used: number; total: number; endsOn: string; lastWash: string | null }>(
    d1,
    `SELECT m.id AS cardId, m.number, c.name, c.phone, o.washes_used AS used, o.washes_total AS total, o.ends_on AS endsOn,
       (SELECT MAX(day) FROM shop_plan_uses u WHERE u.shop_id = o.shop_id AND u.order_id = o.id) AS lastWash
     FROM member_cards m JOIN shop_plan_orders o ON o.shop_id = m.shop_id AND o.id = m.order_id JOIN customers c ON c.shop_id = o.shop_id AND c.id = o.customer_id
     WHERE m.shop_id = ? AND m.founder_no IS NOT NULL AND m.status = 'active' AND o.founder = 1 AND o.status != 'void' AND (o.washes_used >= o.washes_total OR o.ends_on < ?)`,
    [shopId, today],
  );
  return rows
    .flatMap((r) => {
      const order = { washesUsed: r.used, washesTotal: r.total, endsOn: r.endsOn };
      const renewBy = founderRenewBy(order, r.lastWash);
      // In the quiet week after its last day it can still be used, and is listed with those ending soon.
      if (cardState('active', { ...order, status: 'active' }, today) === 'running' || today > renewBy) return [];
      return [{ cardId: r.cardId, label: cardLabel(r.number), name: r.name ?? '', phone: r.phone, washesLeft: 0, endsOn: renewBy, renewBy: renewBy as string | null }];
    })
    .sort((a, b) => a.endsOn.localeCompare(b.endsOn));
}

/** One more car on an order, only while it has room, isn't on it, and (an upgrade) is paid for. */
function addCarSql(shopId: string, i: { rowId: string; orderId: string; vehicleId: string; userId: string; maxCars: number; feeRow?: string }): SqlStatement {
  return {
    sql: `INSERT INTO card_vehicles (id, shop_id, order_id, vehicle_id, added_by_user_id)
          SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM card_vehicles WHERE shop_id = ? AND order_id = ? AND removed_at IS NULL) < ?
            AND NOT EXISTS (SELECT 1 FROM card_vehicles WHERE shop_id = ? AND order_id = ? AND vehicle_id = ? AND removed_at IS NULL)
            ${i.feeRow ? 'AND EXISTS (SELECT 1 FROM card_fees WHERE shop_id = ? AND id = ?)' : ''}`,
    params: [i.rowId, shopId, i.orderId, i.vehicleId, i.userId, shopId, i.orderId, i.maxCars, shopId, i.orderId, i.vehicleId, ...(i.feeRow ? [shopId, i.feeRow] : [])],
  };
}

