import { cardLabel, cardSizeOf, creditUseBy, parseCardTerms, planUseBy, type CardSize } from '@mana/domain';
import { createPlatformDb, createShopDb, type D1Database } from '../client';
import { queryRows } from '../sql';

/** What both shop plans and membership cards need to know about a card's cars and credit. */

/** Each vehicle type's card size here; null for anything a card isn't sold for (bikes, lorries). */
export async function cardSizesOfTypes(d1: D1Database, shopId: string, typeIds: readonly string[]): Promise<Map<string, CardSize | null>> {
  const ids = [...new Set(typeIds)];
  if (!ids.length) return new Map();
  const rows = await queryRows<{ id: string; size: string | null }>(
    d1,
    `SELECT t.id, CASE WHEN c.key = 'car' THEN s.key END AS size
     FROM vehicle_types t LEFT JOIN body_types b ON b.id = t.body_type_id
       LEFT JOIN vehicle_sizes s ON s.id = b.size_id LEFT JOIN vehicle_classes c ON c.id = s.class_id
     WHERE t.shop_id = ? AND t.id IN (${ids.map(() => '?').join(', ')})`,
    [shopId, ...ids],
  );
  return new Map(rows.map((r) => [r.id, cardSizeOf(r.size)]));
}

/** Credit a customer still has, from every card they hold: each with the last day it can be used. */
export async function customerCredits(d1: D1Database, shopId: string, customerId: string, today: string) {
  const rows = await queryRows<{ id: string; left: number; endsOn: string; terms: string | null }>(
    d1,
    `SELECT c.id, c.amount - c.spent AS left, o.ends_on AS endsOn, o.card_terms AS terms
     FROM card_credits c JOIN shop_plan_orders o ON o.shop_id = c.shop_id AND o.id = c.order_id
     WHERE c.shop_id = ? AND o.customer_id = ? AND c.amount > c.spent AND o.status != 'void'`,
    [shopId, customerId],
  );
  return rows
    .map((r) => ({ id: r.id, left: r.left, useBy: creditUseBy(r.endsOn, parseCardTerms(r.terms).creditMonths) }))
    .filter((r) => r.useBy >= today);
}

/** The running orders a vehicle is registered on through a card, oldest first. */
export async function cardOrderIdsOfVehicle(d1: D1Database, shopId: string, vehicleId: string): Promise<string[]> {
  const rows = await queryRows<{ id: string }>(
    d1,
    `SELECT o.id FROM card_vehicles v JOIN shop_plan_orders o ON o.shop_id = v.shop_id AND o.id = v.order_id
     WHERE v.shop_id = ? AND v.vehicle_id = ? AND v.removed_at IS NULL AND o.status = 'active' ORDER BY o.created_at`,
    [shopId, vehicleId],
  );
  return rows.map((r) => r.id);
}

/** The plastic card each order is on now ("MW 2001"), with its holder. */
export async function cardsOfOrders(d1: D1Database, shopId: string, orderIds: readonly string[]) {
  if (!orderIds.length) return new Map<string, { id: string; label: string; founderNo: number | null; holder: { name: string; phone: string | null } }>();
  const db = createShopDb(d1, shopId);
  const [cards, orders] = await Promise.all([
    // A blocked card still names its plan until a replacement takes over.
    db.memberCard.findMany({ where: { orderId: { in: [...orderIds] } }, orderBy: { status: 'desc' } }),
    db.shopPlanOrder.findMany({ where: { id: { in: [...orderIds] } }, select: { id: true, customerId: true } }),
  ]);
  const customers = await db.customer.findMany({ where: { id: { in: orders.map((o) => o.customerId) } }, select: { id: true, name: true, phone: true } });
  return new Map(
    orders.flatMap((o) => {
      const mine = cards.filter((c) => c.orderId === o.id);
      const card = mine.find((c) => c.status === 'active') ?? mine[0];
      const holder = customers.find((c) => c.id === o.customerId);
      return card ? [[o.id, { id: card.id, label: cardLabel(card.number), founderNo: card.founderNo, holder: { name: holder?.name ?? '', phone: holder?.phone ?? null } }] as const] : [];
    }),
  );
}

/** The hub price of a branch's services for one vehicle type. */
export async function hubPrices(d1: D1Database, shopId: string, vehicleTypeId: string): Promise<Map<string, number>> {
  const rows = await createShopDb(d1, shopId).servicePrice.findMany({ where: { vehicleTypeId, mode: 'hub' }, select: { serviceId: true, price: true } });
  return new Map(rows.map((r) => [r.serviceId, r.price]));
}

/**
 * Another customer's running card these vehicles are on, by vehicle id: a car can be on only one
 * family's card at a time (the same customer renewing early may have it on both).
 */
export async function onOthersCard(d1: D1Database, shopId: string, vehicleIds: readonly string[], customerId: string | null, today: string) {
  if (!vehicleIds.length) return new Map<string, { cardId: string | null; label: string }>();
  const rows = await queryRows<{ vehicleId: string; endsOn: string; number: number | null; cardId: string | null }>(
    d1,
    `SELECT v.vehicle_id AS vehicleId, o.ends_on AS endsOn, (SELECT number FROM member_cards m WHERE m.shop_id = o.shop_id AND m.order_id = o.id ORDER BY m.status LIMIT 1) AS number,
       (SELECT id FROM member_cards m WHERE m.shop_id = o.shop_id AND m.order_id = o.id ORDER BY m.status LIMIT 1) AS cardId
     FROM card_vehicles v JOIN shop_plan_orders o ON o.shop_id = v.shop_id AND o.id = v.order_id
     WHERE v.shop_id = ? AND v.removed_at IS NULL AND o.status = 'active' AND o.washes_used < o.washes_total AND o.customer_id != ?
       AND v.vehicle_id IN (${vehicleIds.map(() => '?').join(', ')})`,
    [shopId, customerId ?? '', ...vehicleIds],
  );
  return new Map(rows.filter((r) => today <= planUseBy(r.endsOn)).map((r) => [r.vehicleId, { cardId: r.cardId, label: r.number ? cardLabel(r.number) : 'another card' }]));
}

/** What a customer still has running: cards and older plans with washes left, oldest first. */
export async function customerRunning(d1: D1Database, shopId: string, customerId: string, today: string) {
  const orders = (
    await createShopDb(d1, shopId).shopPlanOrder.findMany({ where: { customerId, status: 'active' }, orderBy: { createdAt: 'asc' } })
  ).filter((o) => o.washesUsed < o.washesTotal && today <= planUseBy(o.endsOn));
  const cards = await cardsOfOrders(d1, shopId, orders.filter((o) => o.cardTier).map((o) => o.id));
  return orders.map((o) => ({
    orderId: o.id,
    title: o.title,
    cardId: cards.get(o.id)?.id ?? null,
    label: cards.get(o.id)?.label ?? null,
    left: o.washesTotal - o.washesUsed,
    endsOn: o.endsOn,
  }));
}

export const catalogNames = async (d1: D1Database, ids: readonly string[]) =>
  new Map((await createPlatformDb(d1).catalogService.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
