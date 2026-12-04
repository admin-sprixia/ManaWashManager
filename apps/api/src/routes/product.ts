import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { isUniqueClash, productRepo, stockRepo, type DbClient, type SaleLineInput } from '@mana/db';
import {
  MAX_PRODUCT_PRICE_PAISE,
  MAX_SALE_LINES,
  MAX_SALE_QUANTITY,
  MIN_REASON_LENGTH,
  PRODUCT_PAYMENT_METHODS,
  cannotSell,
  productSplit,
  saleMoney,
  type ProductPaymentMethod,
  type UserRole,
} from '@mana/domain';
import { requireAuth, requireRole } from '../middleware/auth';
import { occurredAt } from '../lib/clientTime';
import { reportQuerySchema, resolveReportWindow, windowMeta } from '../lib/reportWindow';
import type { Env } from '../types';

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, 'Invalid id');
const priceSchema = z.number().int().min(0).max(MAX_PRODUCT_PRICE_PAISE, 'That price looks too large');

const saleSchema = z.object({
  id: idSchema,
  lines: z
    .array(
      z.object({
        itemId: z.string().min(1).max(100),
        quantity: z.number().int().min(1, 'Pick at least one').max(MAX_SALE_QUANTITY, 'That many looks like a typo'),
        /** The price the phone showed for one piece; refused if the owner has changed it since. */
        unitPrice: priceSchema,
      }),
    )
    .min(1, 'Pick at least one product')
    .max(MAX_SALE_LINES),
  paymentMethod: z.enum(PRODUCT_PAYMENT_METHODS as [ProductPaymentMethod, ...ProductPaymentMethod[]]),
  /** Split sales only: the cash part, in paise. The rest is UPI. */
  cashAmount: z.number().int().min(0).max(MAX_PRODUCT_PRICE_PAISE * MAX_SALE_LINES).nullable().optional(),
  note: z.string().trim().max(120).optional(),
  occurredAt: z.string().datetime({ offset: true }).optional(),
});

const voidSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(MIN_REASON_LENGTH, `Reason must be at least ${MIN_REASON_LENGTH} characters`)
    .max(200),
});

const paramSchema = z.object({ id: z.string().min(1).max(100) });

type Sale = NonNullable<Awaited<ReturnType<typeof productRepo.findSale>>>;

/** One sale for the phone. What a piece cost, and the profit, are the owner's only. */
function saleView(s: Sale, role: UserRole) {
  const owner = role === 'owner';
  const money = saleMoney(s.lines);
  return {
    id: s.id,
    total: s.total,
    paymentMethod: s.paymentMethod as ProductPaymentMethod,
    cashAmount: s.cashAmount,
    upiAmount: s.upiAmount,
    note: s.note,
    soldBy: s.soldBy,
    at: s.createdAt.toISOString(),
    voided: s.voidedAt
      ? { at: s.voidedAt.toISOString(), by: s.voidedBy?.name ?? 'Someone removed', reason: s.voidReason }
      : null,
    lines: s.lines.map((l) => ({
      id: l.id,
      itemId: l.itemId,
      name: l.name,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      lineTotal: l.lineTotal,
      unitCost: owner ? l.unitCost : null,
    })),
    profit: owner ? money.profit : null,
    /** Part of the total from pieces with no cost set, so left out of the profit. */
    uncostedRevenue: owner ? money.uncostedRevenue : null,
  };
}

/** Finishes a sale a retry found already saved: missing lines, then the stock it should take. */
async function finishSale(db: DbClient, sale: Sale, lines: SaleLineInput[]) {
  if (sale.lines.length === 0) {
    await productRepo.completeLines(db, sale.id, lines);
    sale = (await productRepo.findSale(db, sale.id))!;
  }
  // A voided sale gives its stock back; never take it again.
  if (!sale.voidedAt) await productRepo.takeStock(db, sale);
  return sale;
}

// Anyone on the team sells; voiding a sale and looking back further than today are the owner's.
export const productRoutes = new Hono<{ Bindings: Env }>()
  .use('*', requireAuth)
  .get('/sales', zValidator('query', reportQuerySchema), async (c) => {
    const db = c.get('db');
    const role = c.get('session').role;
    // Staff see today's sales (what they rang up), never other days' takings.
    const query = role === 'owner' ? c.req.valid('query') : { range: 'today' as const };
    const window = resolveReportWindow(query);
    if ('error' in window) return c.json({ error: window.error }, 400);
    const sales = await productRepo.listSales(db, window.from, window.to);
    const live = sales.filter((s) => !s.voidedAt);
    const money = saleMoney(live.flatMap((s) => s.lines));
    const owner = role === 'owner';

    const byItem = new Map<string, { itemId: string; name: string; quantity: number; revenue: number; cost: number; profit: number; uncostedRevenue: number }>();
    for (const s of live) {
      for (const l of s.lines) {
        const row = byItem.get(l.itemId) ?? { itemId: l.itemId, name: l.name, quantity: 0, revenue: 0, cost: 0, profit: 0, uncostedRevenue: 0 };
        const m = saleMoney([l]);
        row.quantity += l.quantity;
        row.revenue += m.revenue;
        row.cost += m.cost;
        row.profit += m.profit;
        row.uncostedRevenue += m.uncostedRevenue;
        byItem.set(l.itemId, row);
      }
    }

    return c.json({
      window: windowMeta(query, window),
      summary: {
        count: live.length,
        pieces: live.reduce((n, s) => n + s.lines.reduce((m, l) => m + l.quantity, 0), 0),
        total: money.revenue,
        cash: live.reduce((n, s) => n + s.cashAmount, 0),
        upi: live.reduce((n, s) => n + s.upiAmount, 0),
        voided: sales.length - live.length,
        cost: owner ? money.cost : null,
        profit: owner ? money.profit : null,
        uncostedRevenue: owner ? money.uncostedRevenue : null,
      },
      byItem: [...byItem.values()]
        .sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name))
        .map((r) => ({
          itemId: r.itemId,
          name: r.name,
          quantity: r.quantity,
          revenue: r.revenue,
          cost: owner ? r.cost : null,
          profit: owner ? r.profit : null,
          uncostedRevenue: owner ? r.uncostedRevenue : null,
        })),
      sales: sales.map((s) => saleView(s, role)),
    });
  })
  .post('/sales', zValidator('json', saleSchema), async (c) => {
    const body = c.req.valid('json');
    const db = c.get('db');
    const session = c.get('session');

    const ids = body.lines.map((l) => l.itemId);
    if (new Set(ids).size !== ids.length) {
      return c.json({ error: 'invalid_body' as const, message: 'A product is on the bill twice.' }, 400);
    }

    const existing = await productRepo.findSale(db, body.id);

    // What each line sells, at the current price: a price the phone showed that the owner has
    // since changed is refused rather than charged differently from what the customer was told.
    const lines: SaleLineInput[] = [];
    for (const [i, l] of body.lines.entries()) {
      const item = await stockRepo.findById(db, l.itemId);
      if (existing) {
        // Replayed after it saved: the sale stands as recorded.
        lines.push({ id: `${body.id}-${i}`, itemId: l.itemId, name: item?.name ?? 'Product', quantity: l.quantity, unitPrice: l.unitPrice, unitCost: item?.costPrice ?? null });
        continue;
      }
      if (!item) {
        return c.json({ error: 'not_found' as const, message: 'A product on this bill was removed.' }, 404);
      }
      const why = cannotSell(item);
      if (why) return c.json({ error: 'not_for_sale' as const, message: `${item.name}: ${why}` }, 409);
      if (item.salePrice !== l.unitPrice) {
        return c.json(
          {
            error: 'price_changed' as const,
            message: `The price of ${item.name} is now ₹${((item.salePrice ?? 0) / 100).toLocaleString('en-IN')}. Check the bill and sell again.`,
          },
          409,
        );
      }
      lines.push({ id: `${body.id}-${i}`, itemId: item.id, name: item.name, quantity: l.quantity, unitPrice: item.salePrice, unitCost: item.costPrice });
    }

    if (existing) {
      const sale = await finishSale(db, existing, lines);
      return c.json(saleView(sale, session.role), 200);
    }

    const total = lines.reduce((n, l) => n + l.quantity * l.unitPrice, 0);
    const split = productSplit(total, body.paymentMethod, body.cashAmount);
    if (!split) {
      return c.json(
        {
          error: 'invalid_split' as const,
          message: 'For UPI + Cash, enter the cash part: more than ₹0 and less than the total.',
        },
        400,
      );
    }

    let sale: Sale;
    try {
      sale = await productRepo.createSale(db, {
        id: body.id,
        total,
        paymentMethod: body.paymentMethod,
        cashAmount: split.cash,
        upiAmount: split.upi,
        note: body.note || null,
        soldByUserId: session.sub,
        createdAt: occurredAt(c, body.occurredAt),
        lines,
      });
    } catch (e) {
      // The same sale sent twice at once: the other request saved it.
      if (!isUniqueClash(e)) throw e;
      const winner = await productRepo.findSale(db, body.id);
      if (!winner) throw e;
      return c.json(saleView(await finishSale(db, winner, lines), session.role), 200);
    }
    const missing = await productRepo.takeStock(db, sale);
    if (missing > 0) {
      // Saved; the stock couldn't be taken because the items kept changing. The phone sends it
      // again, which finishes the stock moves without selling twice.
      return c.json(
        { error: 'busy' as const, message: 'The shelf is being updated by someone else. Saving again.' },
        409,
      );
    }
    return c.json(saleView(sale, session.role), 201);
  })
  .post(
    '/sales/:id/void',
    requireRole('owner'),
    zValidator('param', paramSchema),
    zValidator('json', voidSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      const { reason } = c.req.valid('json');
      const db = c.get('db');
      const session = c.get('session');
      const sale = await productRepo.findSale(db, id);
      if (!sale) return c.json({ error: 'not_found' as const, message: 'That sale wasn’t found.' }, 404);
      if (!sale.voidedAt) await productRepo.markVoided(db, id, { userId: session.sub, reason });
      // Also finishes a void that stopped part-way.
      await productRepo.returnStock(db, sale, session.sub);
      return c.json(saleView((await productRepo.findSale(db, id))!, session.role));
    },
  );
