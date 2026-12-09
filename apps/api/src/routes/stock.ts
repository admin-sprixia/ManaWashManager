import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { isUniqueClash, rewardRepo, stockRepo } from '@mana/db';
import {
  EXPENSE_UNITS,
  MAX_ADDON_STOCK,
  MAX_PRODUCT_PRICE_PAISE,
  MAX_STOCK_QUANTITY,
  STOCK_NAME_MAX,
  STOCK_UNITS,
  roundStock,
  stockLevel,
  toStockQuantity,
  type ExpenseUnit,
  type StockUnit,
  type UserRole,
} from '@mana/domain';
import { requireAuth, requireRole } from '../middleware/auth';
import { startOfIstDaysAgo } from '../lib/istDate';
import type { Env } from '../types';

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, 'Invalid id');
const itemParamSchema = z.object({ id: z.string().min(1) });
const quantitySchema = z.number().min(0).max(MAX_STOCK_QUANTITY, 'That number looks too large');

const priceSchema = z.number().int().min(0).max(MAX_PRODUCT_PRICE_PAISE, 'That price looks too large');

/** Selling at the counter: a price for customers and what one piece cost (paise; null = not set). */
const saleFields = {
  forSale: z.boolean().optional(),
  salePrice: priceSchema.nullable().optional(),
  costPrice: priceSchema.nullable().optional(),
};

const createItemSchema = z.object({
  name: z.string().trim().min(2, 'Add a name').max(STOCK_NAME_MAX),
  unit: z.enum(STOCK_UNITS as [StockUnit, ...StockUnit[]]),
  lowAt: quantitySchema.nullable().optional(),
  /** What's on the shelf right now, in `unit`. */
  opening: quantitySchema.optional(),
  ...saleFields,
});

const updateItemSchema = z.object({
  name: z.string().trim().min(2, 'Add a name').max(STOCK_NAME_MAX).optional(),
  lowAt: quantitySchema.nullable().optional(),
  ...saleFields,
});

const piecesOnly = {
  error: 'pieces_only' as const,
  message: 'Only items counted in pieces can be sold.',
};

const moveSchema = z.object({
  id: idSchema,
  itemId: z.string().min(1),
  /** use: taken off the shelf. in: added without a bill (owner). count: what's actually there (owner). */
  kind: z.enum(['use', 'in', 'count']),
  quantity: quantitySchema,
  unit: z.enum(EXPENSE_UNITS as [ExpenseUnit, ...ExpenseUnit[]]),
  note: z.string().trim().max(120).optional(),
});

/** How much one wash with the add-on takes, in the item's unit (0.05 = 50 ml of an item kept in L). */
const addonLinkSchema = z.object({
  serviceId: z.string().min(1).max(64),
  quantity: z.number().gt(0, 'Enter how much one wash uses').max(MAX_ADDON_STOCK, 'That number looks too large'),
});
const addonLinkParamSchema = z.object({ id: z.string().min(1), serviceId: z.string().min(1).max(64) });

function withLevel<T extends { balance: number; lowAt: number | null }>(item: T) {
  return { ...item, level: stockLevel(item.balance, item.lowAt) };
}

/** What a piece cost is the owner's only; everyone else sees the selling price. */
function forRole<T extends { costPrice: number | null }>(item: T, role: UserRole): T {
  return role === 'owner' ? item : { ...item, costPrice: null };
}

// Everyone sees stock and logs what they use; setting items up, adding without a bill and
// correcting a count are the owner's.
export const stockRoutes = new Hono<{ Bindings: Env }>()
  .use('*', requireAuth)
  .get('/', async (c) => {
    const db = c.get('db');
    const [items, used, owed, links, addons] = await Promise.all([
      stockRepo.list(db),
      stockRepo.usedSince(db, startOfIstDaysAgo(6)),
      rewardRepo.owedByItem(db),
      stockRepo.addonLinks(db),
      stockRepo.addons(db),
    ]);
    const role = c.get('session').role;
    const addonName = new Map(addons.map((a) => [a.id, a.name]));
    const rows = items.map((i) => ({
      ...withLevel(forRole(i, role)),
      usedWeek: used.get(i.id) ?? 0,
      // Welcome gifts waiting for this item: customers, and how much they need in all.
      giftsOwed: owed.get(i.id)?.count ?? 0,
      giftsOwedQuantity: owed.get(i.id)?.quantity ?? 0,
      // Add-ons that take this item when their wash is paid, and how much each wash takes.
      addonUses: links
        .filter((l) => l.itemId === i.id && addonName.has(l.serviceId))
        .map((l) => ({ serviceId: l.serviceId, name: addonName.get(l.serviceId)!, quantity: l.quantity })),
    }));
    return c.json({
      items: rows,
      low: rows.filter((r) => r.level !== 'ok').length,
      // The branch's add-ons, for linking them to stock.
      addons,
    });
  })
  .post('/', requireRole('owner'), zValidator('json', createItemSchema), async (c) => {
    const body = c.req.valid('json');
    const db = c.get('db');
    const session = c.get('session');
    const duplicate = { error: 'duplicate' as const, message: `“${body.name}” is already in stock.` };
    if (body.forSale && body.unit !== 'pcs') return c.json(piecesOnly, 400);
    if (await stockRepo.findByName(db, body.name)) return c.json(duplicate, 409);
    let item;
    try {
      item = await stockRepo.create(db, {
        name: body.name,
        unit: body.unit,
        lowAt: body.lowAt ?? null,
        createdByUserId: session.sub,
        forSale: body.forSale ?? false,
        salePrice: body.salePrice ?? null,
        costPrice: body.costPrice ?? null,
      });
    } catch (e) {
      // Added from another phone at the same moment.
      if (isUniqueClash(e)) return c.json(duplicate, 409);
      throw e;
    }
    if (body.opening && body.opening > 0) {
      const opened = await stockRepo.applyMove(db, {
        itemId: item.id,
        kind: 'count',
        delta: body.opening,
        note: 'Opening stock',
        createdByUserId: session.sub,
      });
      if (opened) item = opened.item;
    }
    return c.json(withLevel(item), 201);
  })
  .patch(
    '/:id',
    requireRole('owner'),
    zValidator('param', itemParamSchema),
    zValidator('json', updateItemSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      const body = c.req.valid('json');
      const db = c.get('db');
      const item = await stockRepo.findById(db, id);
      if (!item || !item.active) return c.json({ error: 'not_found' as const }, 404);
      if (body.forSale && item.unit !== 'pcs') return c.json(piecesOnly, 400);
      if (body.name) {
        const clash = await stockRepo.findByName(db, body.name);
        if (clash && clash.id !== id) {
          return c.json(
            { error: 'duplicate' as const, message: `“${body.name}” is already in stock.` },
            409,
          );
        }
      }
      try {
        return c.json(withLevel(await stockRepo.update(db, id, body)));
      } catch (e) {
        if (!isUniqueClash(e)) throw e;
        return c.json(
          { error: 'duplicate' as const, message: `“${body.name}” is already in stock.` },
          409,
        );
      }
    },
  )
  .delete('/:id', requireRole('owner'), zValidator('param', itemParamSchema), async (c) => {
    const { id } = c.req.valid('param');
    const db = c.get('db');
    const item = await stockRepo.findById(db, id);
    if (!item) return c.json({ error: 'not_found' as const }, 404);
    if (item.active) await stockRepo.deactivate(db, id);
    // A removed item can't be handed out to new cars; gifts already owed stay owed.
    await rewardRepo.removeGiftItem(db, id);
    return c.json({ ok: true as const });
  })
  // An add-on takes this item when its wash is paid (or changes how much one wash takes).
  .put(
    '/:id/addons',
    requireRole('owner'),
    zValidator('param', itemParamSchema),
    zValidator('json', addonLinkSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      const body = c.req.valid('json');
      const db = c.get('db');
      const [item, addons] = await Promise.all([stockRepo.findById(db, id), stockRepo.addons(db)]);
      if (!item || !item.active) return c.json({ error: 'not_found' as const, message: 'This item is no longer in stock.' }, 404);
      if (!addons.some((a) => a.id === body.serviceId)) {
        return c.json({ error: 'not_addon' as const, message: 'That add-on is no longer on this branch’s menu.' }, 400);
      }
      const quantity = roundStock(body.quantity);
      if (!(quantity > 0)) return c.json({ error: 'too_small' as const, message: 'Enter at least 1 ml, 1 g or 1 piece.' }, 400);
      if (item.unit === 'pcs' && !Number.isInteger(quantity)) {
        return c.json({ error: 'whole_pieces' as const, message: 'Pieces are counted whole: enter 1, 2, 3…' }, 400);
      }
      await stockRepo.setAddonLink(db, { serviceId: body.serviceId, itemId: id, quantity, userId: c.get('session').sub });
      return c.json({ ok: true as const });
    },
  )
  .delete('/:id/addons/:serviceId', requireRole('owner'), zValidator('param', addonLinkParamSchema), async (c) => {
    const { id, serviceId } = c.req.valid('param');
    await stockRepo.removeAddonLink(c.get('db'), { serviceId, itemId: id });
    return c.json({ ok: true as const });
  })
  .get('/:id/moves', zValidator('param', itemParamSchema), async (c) => {
    const { id } = c.req.valid('param');
    const db = c.get('db');
    const item = await stockRepo.findById(db, id);
    if (!item) return c.json({ error: 'not_found' as const }, 404);
    const moves = await stockRepo.moves(db, id);
    return c.json({ item: withLevel(forRole(item, c.get('session').role)), moves });
  })
  .post('/moves', zValidator('json', moveSchema), async (c) => {
    const body = c.req.valid('json');
    const db = c.get('db');
    const session = c.get('session');

    const existing = await stockRepo.findMove(db, body.id);
    if (existing) return c.json({ id: existing.id }, 200);

    if (body.kind !== 'use' && session.role !== 'owner') {
      return c.json(
        { error: 'owner_only' as const, message: 'Only the owner can add or correct stock.' },
        403,
      );
    }
    // A count says what's really on the shelf, so the move is the difference from the books —
    // applied only if the books haven't moved since they were read (else read again).
    for (let attempt = 0; attempt < 3; attempt++) {
      const item = await stockRepo.findById(db, body.itemId);
      if (!item || !item.active) {
        return c.json(
          { error: 'not_found' as const, message: 'This item was removed from stock.' },
          404,
        );
      }
      const quantity = toStockQuantity(body.quantity, body.unit, item.unit as StockUnit);
      if (quantity == null) {
        return c.json(
          { error: 'wrong_unit' as const, message: 'That unit doesn’t fit this item.' },
          400,
        );
      }
      if (body.kind !== 'count' && !(quantity > 0)) {
        return c.json({ error: 'invalid_body' as const, message: 'Enter more than zero.' }, 400);
      }

      if (body.kind === 'use') {
        // Never below zero: more than the books hold empties the item and notes the shortfall.
        let taken: Awaited<ReturnType<typeof stockRepo.takeOut>>;
        try {
          taken = await stockRepo.takeOut(db, {
            id: body.id,
            itemId: item.id,
            kind: 'use',
            quantity,
            note: body.note || null,
            createdByUserId: session.sub,
          });
        } catch (e) {
          const winner = await stockRepo.findMove(db, body.id);
          if (winner) return c.json({ id: winner.id }, 200);
          throw e;
        }
        if (taken) return c.json({ id: taken.move.id, item: withLevel(taken.item) }, 201);
        break;
      }

      const delta = body.kind === 'in' ? quantity : roundStock(quantity - item.balance);
      let applied: Awaited<ReturnType<typeof stockRepo.applyMove>>;
      try {
        applied = await stockRepo.applyMove(db, {
          id: body.id,
          itemId: item.id,
          kind: body.kind,
          delta,
          note: body.note || null,
          createdByUserId: session.sub,
          ifBalance: body.kind === 'count' ? item.balance : undefined,
        });
      } catch (e) {
        // A replay of this same move saved first (its balance change was undone above).
        const winner = await stockRepo.findMove(db, body.id);
        if (winner) return c.json({ id: winner.id }, 200);
        throw e;
      }
      if (applied) return c.json({ id: applied.move.id, item: withLevel(applied.item) }, 201);
    }
    return c.json(
      { error: 'busy' as const, message: 'This item is being updated by someone else. Try again.' },
      409,
    );
  });
