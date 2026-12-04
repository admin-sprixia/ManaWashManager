import type { DbClient } from '../client';
import type { ProductPaymentMethod } from '@mana/domain';
import { stockRepo } from './stockRepo';

const personSelect = { select: { id: true, name: true } } as const;

const saleInclude = {
  lines: { orderBy: { id: 'asc' as const } },
  soldBy: personSelect,
  voidedBy: personSelect,
} as const;

export interface SaleLineInput {
  id: string;
  itemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  unitCost: number | null;
}

export interface CreateSaleInput {
  id: string;
  total: number;
  paymentMethod: ProductPaymentMethod;
  cashAmount: number;
  upiAmount: number;
  note: string | null;
  soldByUserId: string;
  createdAt: Date;
  lines: SaleLineInput[];
}

/** Stock move ids for a sale line: taken off the shelf, and put back when the sale is voided. */
export const saleMoveId = (lineId: string) => `sale:${lineId}`;
export const saleBackMoveId = (lineId: string) => `sale-back:${lineId}`;

/**
 * Counter sales of products. D1 has no interactive transactions, so a sale is written in steps
 * that a retry of the same request can finish: the sale with its lines, then one stock move per
 * line (its id comes from the line, so it can't be taken twice).
 */
export const productRepo = {
  async findSale(db: DbClient, id: string) {
    return db.productSale.findUnique({ where: { id }, include: saleInclude });
  },

  async createSale(db: DbClient, data: CreateSaleInput) {
    return db.productSale.create({
      data: {
        id: data.id,
        total: data.total,
        paymentMethod: data.paymentMethod,
        cashAmount: data.cashAmount,
        upiAmount: data.upiAmount,
        note: data.note,
        soldByUserId: data.soldByUserId,
        createdAt: data.createdAt,
        lines: {
          create: data.lines.map((l) => ({
            id: l.id,
            itemId: l.itemId,
            name: l.name,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            unitCost: l.unitCost,
            lineTotal: l.quantity * l.unitPrice,
          })),
        },
      },
      include: saleInclude,
    });
  },

  /** A sale saved without its lines (the write stopped part-way): adds them. */
  async completeLines(db: DbClient, saleId: string, lines: SaleLineInput[]) {
    const have = await db.productSaleLine.count({ where: { saleId } });
    if (have > 0 || !lines.length) return;
    await db.productSaleLine
      .createMany({
        data: lines.map((l) => ({
          id: l.id,
          saleId,
          itemId: l.itemId,
          name: l.name,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          unitCost: l.unitCost,
          lineTotal: l.quantity * l.unitPrice,
        })),
      })
      .catch(() => undefined);
  },

  /**
   * Takes each line's pieces off the shelf, once. Never below zero: if the books hold fewer, it
   * takes what's there and the move's note says so (the shelf gets recounted). Returns how many
   * lines still couldn't be taken (the item kept changing under it) — a retry finishes them.
   */
  async takeStock(db: DbClient, sale: { id: string; soldByUserId: string; lines: { id: string; itemId: string; quantity: number }[] }) {
    let missing = 0;
    for (const line of sale.lines) {
      const id = saleMoveId(line.id);
      if (await stockRepo.findMove(db, id)) continue;
      try {
        const taken = await stockRepo.takeOut(db, {
          id,
          itemId: line.itemId,
          kind: 'sale',
          quantity: line.quantity,
          note: 'Sold',
          createdByUserId: sale.soldByUserId,
        });
        if (!taken) missing++;
      } catch (e) {
        // Taken by a parallel retry of the same sale.
        if (!(await stockRepo.findMove(db, id))) throw e;
      }
    }
    return missing;
  },

  /** Marks the sale void, only if it isn't already. False when someone else voided it first. */
  async markVoided(db: DbClient, id: string, data: { userId: string; reason: string }) {
    const res = await db.productSale.updateMany({
      where: { id, voidedAt: null },
      data: { voidedAt: new Date(), voidedByUserId: data.userId, voidReason: data.reason },
    });
    return res.count === 1;
  },

  /** Puts back on the shelf what each line of a voided sale actually took, once. */
  async returnStock(db: DbClient, sale: { lines: { id: string; itemId: string }[] }, userId: string) {
    for (const line of sale.lines) {
      const back = saleBackMoveId(line.id);
      if (await stockRepo.findMove(db, back)) continue;
      const taken = await stockRepo.findMove(db, saleMoveId(line.id));
      const quantity = taken ? -taken.quantity : 0;
      if (!(quantity > 0)) continue;
      try {
        await stockRepo.applyMove(db, {
          id: back,
          itemId: line.itemId,
          kind: 'sale_void',
          delta: quantity,
          note: 'Sale voided',
          createdByUserId: userId,
        });
      } catch (e) {
        if (!(await stockRepo.findMove(db, back))) throw e;
      }
    }
  },

  /** Sales made in `[from, to)`, newest first, voided ones included. */
  async listSales(db: DbClient, from: Date, to: Date) {
    return db.productSale.findMany({
      where: { createdAt: { gte: from, lt: to } },
      orderBy: { createdAt: 'desc' },
      include: saleInclude,
    });
  },

  /** Cash and UPI from sales in `[from, to)` that weren't voided, for the cash drawer. */
  async moneyTaken(db: DbClient, from: Date, to: Date) {
    const rows = await db.productSale.aggregate({
      where: { createdAt: { gte: from, lt: to }, voidedAt: null },
      _sum: { cashAmount: true, upiAmount: true, total: true },
      _count: { _all: true },
    });
    return {
      count: rows._count._all,
      total: rows._sum.total ?? 0,
      cash: rows._sum.cashAmount ?? 0,
      upi: rows._sum.upiAmount ?? 0,
    };
  },
};
