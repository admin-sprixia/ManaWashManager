import type { DbClient } from '../client';
import {
  addonStockTakes,
  formatStock,
  roundStock,
  STOCK_USED_KINDS,
  stockKey,
  type StockMoveKind,
  type StockUnit,
} from '@mana/domain';

const personSelect = { select: { id: true, name: true } } as const;

/** Balances are kept to 3 decimals; this absorbs float dust when comparing. */
const STOCK_EPSILON = 1e-6;

export const stockRepo = {
  async list(db: DbClient) {
    return db.stockItem.findMany({ where: { active: true }, orderBy: { name: 'asc' } });
  },

  async findById(db: DbClient, id: string) {
    return db.stockItem.findUnique({ where: { id } });
  },

  /** The live item with this name (case and spacing ignored), if any. */
  async findByName(db: DbClient, name: string) {
    return db.stockItem.findFirst({ where: { nameKey: stockKey(name), active: true } });
  },

  async create(
    db: DbClient,
    data: {
      id?: string;
      name: string;
      unit: StockUnit;
      lowAt: number | null;
      createdByUserId: string;
      forSale?: boolean;
      salePrice?: number | null;
      costPrice?: number | null;
    },
  ) {
    return db.stockItem.create({
      data: {
        id: data.id,
        name: data.name.trim().replace(/\s+/g, ' '),
        nameKey: stockKey(data.name),
        unit: data.unit,
        lowAt: data.lowAt,
        createdByUserId: data.createdByUserId,
        forSale: data.forSale ?? false,
        salePrice: data.salePrice ?? null,
        costPrice: data.costPrice ?? null,
      },
    });
  },

  async update(
    db: DbClient,
    id: string,
    data: {
      name?: string;
      lowAt?: number | null;
      forSale?: boolean;
      salePrice?: number | null;
      costPrice?: number | null;
    },
  ) {
    return db.stockItem.update({
      where: { id },
      data: {
        ...(data.name != null
          ? { name: data.name.trim().replace(/\s+/g, ' '), nameKey: stockKey(data.name) }
          : {}),
        ...(data.lowAt !== undefined ? { lowAt: data.lowAt } : {}),
        ...(data.forSale !== undefined ? { forSale: data.forSale } : {}),
        ...(data.salePrice !== undefined ? { salePrice: data.salePrice } : {}),
        ...(data.costPrice !== undefined ? { costPrice: data.costPrice } : {}),
        updatedAt: new Date(),
      },
    });
  },

  /** Off the list; its moves stay for history and the name is free for a new item. */
  async deactivate(db: DbClient, id: string) {
    return db.stockItem.update({ where: { id }, data: { active: false, updatedAt: new Date() } });
  },

  async findMove(db: DbClient, id: string) {
    return db.stockMove.findUnique({ where: { id } });
  },

  /**
   * Changes a balance by `delta` and records the move. D1 has no interactive transactions, so
   * the balance is bumped with an atomic increment first and undone if the move can't be saved.
   *
   * `ifBalance` makes the change conditional: it only applies while the balance is still what
   * the caller read (a shelf count's delta is worked out from it). `ifAtLeast` applies it only
   * while the balance is at least that much. Returns null when the condition didn't hold.
   */
  async applyMove(
    db: DbClient,
    data: {
      id?: string;
      itemId: string;
      kind: StockMoveKind;
      delta: number;
      note?: string | null;
      expenseId?: string | null;
      createdByUserId: string;
      ifBalance?: number;
      ifAtLeast?: number;
    },
  ) {
    const delta = roundStock(data.delta);
    const near = (value: number) => ({ gte: value - STOCK_EPSILON, lte: value + STOCK_EPSILON });
    const condition =
      data.ifBalance != null
        ? { balance: near(data.ifBalance) }
        : data.ifAtLeast != null
          ? { balance: { gte: data.ifAtLeast - STOCK_EPSILON } }
          : {};
    const bumped = await db.stockItem.updateMany({
      where: { id: data.itemId, ...condition },
      data: { balance: { increment: delta }, updatedAt: new Date() },
    });
    if (bumped.count !== 1) return null;
    const item = await db.stockItem.findUniqueOrThrow({ where: { id: data.itemId } });
    const balanceAfter = roundStock(item.balance) || 0;
    try {
      const move = await db.stockMove.create({
        data: {
          id: data.id,
          itemId: data.itemId,
          kind: data.kind,
          quantity: delta,
          balanceAfter,
          note: data.note ?? null,
          expenseId: data.expenseId ?? null,
          createdByUserId: data.createdByUserId,
        },
        include: { createdBy: personSelect },
      });
      // Keep the stored balance free of float dust (1 - 0.8). Only while nothing else has moved
      // it since; otherwise that later move cleans up instead.
      if (balanceAfter !== item.balance) {
        await db.stockItem.updateMany({
          where: { id: data.itemId, balance: near(item.balance) },
          data: { balance: balanceAfter },
        });
      }
      return { move, item: { ...item, balance: balanceAfter } };
    } catch (e) {
      await db.stockItem.update({
        where: { id: data.itemId },
        data: { balance: { increment: -delta } },
      });
      throw e;
    }
  },

  /**
   * Takes `quantity` off the shelf without ever going below zero. When the books hold less (use
   * logged on two phones offline, or a voided purchase that was already used), it takes what's
   * there and the note says how much was really meant — the item shows empty and gets recounted,
   * and the record of the use isn't lost. Null when the balance kept moving under it, or the
   * item is gone.
   */
  async takeOut(
    db: DbClient,
    data: {
      id: string;
      itemId: string;
      kind: 'use' | 'void' | 'sale' | 'addon';
      quantity: number;
      note: string | null;
      expenseId?: string | null;
      createdByUserId: string;
    },
  ) {
    const quantity = roundStock(data.quantity);
    for (let attempt = 0; attempt < 3; attempt++) {
      const item = await db.stockItem.findUnique({ where: { id: data.itemId } });
      if (!item) return null;
      const base = { id: data.id, itemId: data.itemId, kind: data.kind, expenseId: data.expenseId ?? null, createdByUserId: data.createdByUserId };
      if (item.balance >= quantity - STOCK_EPSILON) {
        const full = await this.applyMove(db, { ...base, delta: -quantity, note: data.note, ifAtLeast: quantity });
        if (full) return full;
        continue;
      }
      const have = Math.max(0, roundStock(item.balance));
      const short = `${formatStock(quantity, item.unit as StockUnit)} meant, only ${formatStock(have, item.unit as StockUnit)} on the books`;
      const partial = await this.applyMove(db, {
        ...base,
        delta: -have,
        note: data.note ? `${data.note} (${short})` : short,
        ifBalance: item.balance,
      });
      if (partial) return partial;
    }
    return null;
  },

  async moves(db: DbClient, itemId: string, limit = 50) {
    return db.stockMove.findMany({
      where: { itemId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        createdBy: personSelect,
        // The purchase a move came from, so the history can show what it cost and how it was paid.
        expense: { select: { id: true, amount: true, date: true, paymentMethod: true, voidedAt: true } },
      },
    });
  },

  async movesForExpense(db: DbClient, expenseId: string) {
    return db.stockMove.findMany({ where: { expenseId } });
  },

  /**
   * Total gone per item since `from` (positive numbers), for "used this week" and how long the
   * shelf lasts: used, sold and used by add-ons, less sales and add-on washes voided.
   */
  async usedSince(db: DbClient, from: Date): Promise<Map<string, number>> {
    const rows = await db.stockMove.groupBy({
      by: ['itemId'],
      where: { kind: { in: [...STOCK_USED_KINDS] }, createdAt: { gte: from } },
      _sum: { quantity: true },
    });
    return new Map(rows.map((r) => [r.itemId, roundStock(-(r._sum.quantity ?? 0))]));
  },

  /** The branch's live add-ons (an add-on only goes with a wash), for linking them to stock. */
  async addons(db: DbClient) {
    return db.service.findMany({
      where: { kind: 'addon', active: true, branchHidden: false },
      select: { id: true, name: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  },

  /** Every add-on → stock link at this branch (what one wash with the add-on uses). */
  async addonLinks(db: DbClient) {
    return db.serviceStock.findMany({ select: { serviceId: true, itemId: true, quantity: true } });
  },

  /** Links an add-on to an item (or changes how much one wash takes). */
  async setAddonLink(db: DbClient, data: { serviceId: string; itemId: string; quantity: number; userId: string }) {
    const shopId = db.$shopId();
    const quantity = roundStock(data.quantity);
    return db.serviceStock.upsert({
      where: { shopId_serviceId_itemId: { shopId, serviceId: data.serviceId, itemId: data.itemId } },
      create: { serviceId: data.serviceId, itemId: data.itemId, quantity, updatedByUserId: data.userId },
      update: { quantity, updatedByUserId: data.userId, updatedAt: new Date() },
    });
  },

  async removeAddonLink(db: DbClient, data: { serviceId: string; itemId: string }) {
    return db.serviceStock.deleteMany({ where: { serviceId: data.serviceId, itemId: data.itemId } });
  },

  /**
   * A paid wash's add-ons take their stock off the shelf: one 'addon' move per item, keyed by the
   * wash, so paying twice (a retried request) never takes it twice. Never below zero (see
   * takeOut). Returns how many items were touched.
   */
  async takeForPaidJob(db: DbClient, jobId: string, userId: string): Promise<number> {
    const [lines, links] = await Promise.all([
      db.jobService.findMany({
        where: { jobId },
        select: { serviceId: true, quantity: true, service: { select: { name: true } } },
      }),
      this.addonLinks(db),
    ]);
    const takes = addonStockTakes(lines, links);
    if (takes.size === 0) return 0;
    const job = await db.job.findUnique({ where: { id: jobId }, select: { vehicle: { select: { registrationNumber: true } } } });
    let touched = 0;
    for (const [itemId, quantity] of takes) {
      const id = addonMoveId(jobId, itemId);
      if (await this.findMove(db, id)) continue;
      const used = lines
        .filter((l) => links.some((k) => k.serviceId === l.serviceId && k.itemId === itemId))
        .map((l) => l.service.name);
      const note = [`Add-on: ${used.join(', ')}`, job?.vehicle.registrationNumber].filter(Boolean).join(' · ');
      try {
        const taken = await this.takeOut(db, { id, itemId, kind: 'addon', quantity, note, createdByUserId: userId });
        if (taken) touched++;
      } catch (e) {
        // Two payments racing: the other one already wrote this move.
        if (await this.findMove(db, id)) continue;
        throw e;
      }
    }
    return touched;
  },

  /**
   * The owner changed a paid wash's services: an add-on put on takes its stock now, one taken off
   * puts it back. Worked out from the lines before and after, so only the difference moves.
   */
  async changeForPaidJob(
    db: DbClient,
    data: {
      jobId: string;
      before: { serviceId: string; quantity: number }[];
      after: { serviceId: string; quantity: number }[];
      userId: string;
      registrationNumber?: string | null;
    },
  ): Promise<number> {
    const links = await this.addonLinks(db);
    const before = addonStockTakes(data.before, links);
    const after = addonStockTakes(data.after, links);
    const items = new Set([...before.keys(), ...after.keys()]);
    if (items.size === 0) return 0;
    // What this wash really took so far: never put back more than that (a wash paid before the
    // add-on was linked took nothing).
    const taken = await this.takenByJob(db, data.jobId);
    const stamp = Date.now().toString(36);
    let touched = 0;
    for (const itemId of items) {
      let delta = roundStock((after.get(itemId) ?? 0) - (before.get(itemId) ?? 0));
      if (delta < 0) delta = -Math.min(-delta, taken.get(itemId)?.taken ?? 0);
      if (delta === 0) continue;
      const id = `${addonMoveId(data.jobId, itemId)}:fix:${stamp}`;
      const note = ['Wash services changed', data.registrationNumber].filter(Boolean).join(' · ');
      const moved =
        delta > 0
          ? await this.takeOut(db, { id, itemId, kind: 'addon', quantity: delta, note, createdByUserId: data.userId })
          : await this.applyMove(db, { id, itemId, kind: 'addon_void', delta: -delta, note, createdByUserId: data.userId });
      if (moved) touched++;
    }
    return touched;
  },

  /** Per item, how much a wash's add-ons took off the shelf so far (net of anything put back). */
  async takenByJob(db: DbClient, jobId: string) {
    const moves = await db.stockMove.findMany({
      where: { id: { startsWith: `addon:${jobId}:` } },
      select: { itemId: true, quantity: true, note: true, kind: true },
      orderBy: { createdAt: 'asc' },
    });
    const net = new Map<string, { taken: number; note: string | null }>();
    for (const m of moves) {
      const row = net.get(m.itemId) ?? { taken: 0, note: null };
      row.taken = roundStock(row.taken - m.quantity);
      if (m.kind === 'addon' && !row.note) row.note = m.note;
      net.set(m.itemId, row);
    }
    return net;
  },

  /**
   * A paid wash was voided: everything its add-ons took (less anything already put back) goes
   * back on the shelf, once per item.
   */
  async returnForVoidedJob(db: DbClient, jobId: string, userId: string): Promise<number> {
    const net = await this.takenByJob(db, jobId);
    let touched = 0;
    for (const [itemId, { taken, note }] of net) {
      const id = addonBackMoveId(jobId, itemId);
      if (!(taken > 0) || (await this.findMove(db, id))) continue;
      try {
        const back = await this.applyMove(db, {
          id,
          itemId,
          kind: 'addon_void',
          delta: taken,
          note: note ? `Wash voided · ${note.replace(/^Add-on: /, '')}` : 'Wash voided',
          createdByUserId: userId,
        });
        if (back) touched++;
      } catch (e) {
        if (await this.findMove(db, id)) continue;
        throw e;
      }
    }
    return touched;
  },
};

/** The move a paid wash's add-on took from an item (one per wash and item). */
export const addonMoveId = (jobId: string, itemId: string) => `addon:${jobId}:${itemId}`;
/** The move that put it back when the wash was voided. */
export const addonBackMoveId = (jobId: string, itemId: string) => `addon-back:${jobId}:${itemId}`;
