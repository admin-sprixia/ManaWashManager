import { createShopDb, customerCredits, rewardRepo, shopPlanRepo } from '@mana/db';
import {
  CHAT_WASHES_MAX,
  istDay,
  isRewardEligiblePlate,
  CARD_PAGE_URL,
  type ChatAccount,
  type ChatAccountVehicle,
  type ChatAccountWash,
  type VehicleCategory,
} from '@mana/domain';
import type { Env } from '../types';
import { startOfIstDay } from './istDate';

type D1Database = Env['DB'];

/** The few D1 calls used here, typed (the bound D1 type is a loose one). */
interface Raw {
  prepare(query: string): { bind(...values: unknown[]): { all<T>(): Promise<{ results?: T[] }> } };
}
const raw = (d1: D1Database) => d1 as unknown as Raw;

/** Customer records (one per branch) and vehicles read for one number; more is never a real person. */
const CUSTOMERS_MAX = 5;
const VEHICLES_MAX = 10;

/**
 * What the WhatsApp assistant may tell the person writing from `phone` about themselves: their
 * vehicles' running plans (what's left, until when, the days used), stamp cards, welcome gifts
 * waiting and coupons, and their last paid washes with the bill lines. Only records under this
 * exact number, at this business's branches. Null when they aren't a customer, or if anything
 * fails (the assistant then answers like for anyone else).
 */
export async function chatAccount(d1: D1Database, phone: string, businessId: string | null, now = new Date()): Promise<ChatAccount | null> {
  if (!businessId) return null;
  try {
    const { results } = await raw(d1)
      .prepare(
        `SELECT c.id AS customerId, c.shop_id AS shopId FROM customers c JOIN shops s ON s.id = c.shop_id
         WHERE c.phone = ?1 AND s.business_id = ?2 ORDER BY c.created_at LIMIT ${CUSTOMERS_MAX}`,
      )
      .bind(phone, businessId)
      .all<{ customerId: string; shopId: string }>();
    if (!results?.length) return null;
    const parts = await Promise.all(results.map((r) => forBranch(d1, r.shopId, r.customerId, now)));
    const credits = parts.flatMap((p) => p.credits);
    return {
      phone,
      vehicles: parts.flatMap((p) => p.vehicles),
      washes: parts
        .flatMap((p) => p.washes)
        .sort((a, b) => b.paidAt.localeCompare(a.paidAt))
        .slice(0, CHAT_WASHES_MAX),
      canRefer: parts.some((p) => p.paid),
      credit: credits.length ? { amount: credits.reduce((n, c) => n + c.left, 0), useBy: credits.map((c) => c.useBy).sort()[0]! } : null,
    };
  } catch (e) {
    console.error('chat account failed', e);
    return null;
  }
}

async function forBranch(d1: D1Database, shopId: string, customerId: string, now: Date) {
  const db = createShopDb(d1, shopId);
  const [vehicles, washes] = await Promise.all([
    db.vehicle.findMany({
      where: { customerId, removedAt: null },
      select: { id: true, registrationNumber: true, vehicleType: { select: { category: true } } },
      take: VEHICLES_MAX,
    }),
    db.job.findMany({
      where: { customerId, status: 'paid', deliveryMode: 'hub' },
      orderBy: { completedAt: 'desc' },
      take: CHAT_WASHES_MAX,
      select: {
        id: true,
        completedAt: true,
        createdAt: true,
        subtotal: true,
        discount: true,
        discountReason: true,
        total: true,
        paymentMethod: true,
        cashAmount: true,
        planServiceId: true,
        vehicle: { select: { registrationNumber: true } },
        jobServices: { select: { quantity: true, priceAtTime: true, service: { select: { name: true, sortOrder: true } } } },
      },
    }),
  ]);
  // Walk-in plates aren't a real vehicle to report on.
  const real = vehicles.filter((v) => isRewardEligiblePlate(v.registrationNumber));
  const ids = real.map((v) => v.id);
  const [lastPaid, cards, gifts, coupons, plans] = await Promise.all([
    ids.length
      ? db.job.groupBy({ by: ['vehicleId'], where: { vehicleId: { in: ids }, status: 'paid' }, _max: { completedAt: true } })
      : [],
    rewardRepo.cardsForVehicles(db, ids, now),
    ids.length ? rewardRepo.owedGifts(db, { vehicleIds: ids }) : [],
    ids.length
      ? db.coupon.findMany({
          where: { vehicleId: { in: ids }, customerId, status: 'active', expiresAt: { gte: startOfIstDay(now) } },
          select: { vehicleId: true, percent: true, expiresAt: true },
          orderBy: { expiresAt: 'asc' },
        })
      : [],
    Promise.all(real.map((v) => shopPlanRepo.forVehicle(d1, shopId, v.registrationNumber, now).catch(() => []))),
  ]);
  // Their membership cards whose cars are all under family members' names: read through one of those cars.
  const shown = new Set(plans.flat().map((p) => p.orderId));
  const [credits, held] = await Promise.all([
    customerCredits(d1, shopId, customerId, istDay(now)),
    db.shopPlanOrder.findMany({ where: { customerId, status: 'active', cardTier: { not: null } }, select: { id: true }, take: CUSTOMERS_MAX }),
  ]);
  const family = (
    await Promise.all(
      held
        .filter((o) => !shown.has(o.id))
        .map(async (o) => {
          const on = await db.cardVehicle.findFirst({ where: { orderId: o.id, removedAt: null }, select: { vehicleId: true } });
          const v = on && (await db.vehicle.findUnique({ where: { id: on.vehicleId }, select: { registrationNumber: true } }));
          const plan = v && (await shopPlanRepo.forVehicle(d1, shopId, v.registrationNumber, now).catch(() => [])).find((p) => p.orderId === o.id);
          return v && plan ? [{ registrationNumber: v.registrationNumber, plan }] : [];
        }),
    )
  ).flat();
  const orderIds = [...plans.flat(), ...family.map((f) => f.plan)].map((p) => p.orderId);
  const plastic = orderIds.length
    ? new Map((await db.memberCard.findMany({ where: { orderId: { in: orderIds }, status: 'active' }, select: { orderId: true, code: true } })).map((c) => [c.orderId, c.code]))
    : new Map<string | null, string>();
  const uses = orderIds.length
    ? await db.shopPlanUse.findMany({ where: { orderId: { in: orderIds } }, select: { orderId: true, day: true }, orderBy: { day: 'desc' } })
    : [];

  type RunningPlan = (typeof plans)[number][number];
  const planOf = (p: RunningPlan): ChatAccountVehicle['plans'][number] => {
    const code = plastic.get(p.orderId);
    return {
      title: p.title,
      card: p.card && code ? { label: p.card.label, link: `${CARD_PAGE_URL}${code}` } : null,
      // A card's last day is the one on its page; its quiet extra week isn't told.
      useBy: p.card ? p.endsOn : p.useBy,
      washesLeft: Math.max(0, p.washesTotal - p.washesUsed),
      washesTotal: p.washesTotal,
      items: p.options.map((o) => ({ name: o.name, left: o.left })),
      usedOn: uses.filter((u) => u.orderId === p.orderId).map((u) => u.day),
    };
  };
  // A family card is on several cars: told once, under the first.
  const firstFor = (p: RunningPlan, i: number) => !p.card || plans.findIndex((list) => list.some((x) => x.orderId === p.orderId)) === i;

  const out: ChatAccountVehicle[] = real.map((v, i) => {
    const last = lastPaid.find((l) => l.vehicleId === v.id)?._max.completedAt ?? null;
    return {
      branchId: shopId,
      registrationNumber: v.registrationNumber,
      category: (v.vehicleType.category === 'bike' ? 'bike' : 'car') as VehicleCategory,
      lastWashOn: last ? istDay(last) : null,
      plans: (plans[i] ?? []).filter((p) => firstFor(p, i)).map(planOf),
      cards: (cards.get(v.id) ?? [])
        .filter((c) => c.stamps > 0 || c.free > 0)
        .map((c) => ({ name: c.serviceName, stamps: c.stamps, every: c.every, free: c.free })),
      gifts: gifts.filter((g) => g.vehicleId === v.id).map((g) => g.itemName),
      coupons: coupons.filter((c) => c.vehicleId === v.id).map((c) => ({ percent: c.percent, useBy: istDay(c.expiresAt) })),
    };
  });

  out.push(
    ...family.map((f) => ({ branchId: shopId, registrationNumber: f.registrationNumber, category: 'car' as const, lastWashOn: null, plans: [planOf(f.plan)], cards: [], gifts: [], coupons: [] })),
  );

  const bills: ChatAccountWash[] = washes.map((w) => ({
    id: w.id,
    branchId: shopId,
    paidAt: (w.completedAt ?? w.createdAt).toISOString(),
    registrationNumber: w.vehicle.registrationNumber,
    lines: [...w.jobServices]
      .sort((a, b) => a.service.sortOrder - b.service.sortOrder)
      .map((l) => ({ name: l.service.name, quantity: l.quantity, amount: l.priceAtTime * l.quantity })),
    subtotal: w.subtotal,
    discount: w.discount,
    discountReason: w.discountReason,
    total: w.total,
    method: w.paymentMethod === 'cash' || w.paymentMethod === 'upi' || w.paymentMethod === 'other' ? w.paymentMethod : null,
    cashAmount: w.cashAmount,
    planWash: w.planServiceId != null,
  }));

  return { vehicles: out, washes: bills, paid: washes.length > 0, credits };
}

/** Cars in the shop right now: being washed, and waiting (entered today, at the hub). */
export async function shopQueue(d1: D1Database, shopId: string, now = new Date()): Promise<{ washing: number; waiting: number } | null> {
  try {
    const { results } = await raw(d1)
      .prepare(
        `SELECT status, COUNT(*) AS n FROM jobs
         WHERE shop_id = ?1 AND delivery_mode = 'hub' AND status IN ('waiting', 'washing') AND created_at >= ?2
         GROUP BY status`,
      )
      .bind(shopId, startOfIstDay(now).toISOString())
      .all<{ status: string; n: number }>();
    const count = (s: string) => Number(results?.find((r) => r.status === s)?.n ?? 0);
    return { washing: count('washing'), waiting: count('waiting') };
  } catch (e) {
    console.error('shop queue failed', e);
    return null;
  }
}
