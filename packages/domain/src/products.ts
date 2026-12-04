/**
 * Products sold at the counter: stock items the owner marks "for sale" (fuel additives, chain
 * lube, fresheners, microfibre cloths), sold under their own brand names. A sale is its own
 * record, never a wash bill, so product money is reported apart from washes. Its cash still goes
 * in the drawer. Anyone can sell; only the owner sees what a piece cost and the profit.
 * Amounts are in paise; products are counted in pieces.
 */

export type ProductPaymentMethod = 'cash' | 'upi' | 'split';

export const PRODUCT_PAYMENT_METHODS: readonly ProductPaymentMethod[] = ['cash', 'upi', 'split'];

export const PRODUCT_PAYMENT_LABEL: Record<ProductPaymentMethod, string> = {
  cash: 'Cash',
  upi: 'UPI',
  split: 'UPI + Cash',
};

/** ₹1,00,000 for one piece — anything above is a typo (extra zeros). Matches the database. */
export const MAX_PRODUCT_PRICE_PAISE = 1_00_000 * 100;

/** Most pieces of one product in one sale, and most different products in one sale. */
export const MAX_SALE_QUANTITY = 1000;
export const MAX_SALE_LINES = 30;

export interface SaleItemLike {
  forSale: boolean;
  salePrice: number | null;
  unit: string;
  active?: boolean;
}

/** Why an item can't be sold right now, or null when it can. */
export function cannotSell(item: SaleItemLike): string | null {
  if (item.active === false) return 'This product was removed.';
  if (!item.forSale) return 'This item isn’t for sale.';
  if (item.unit !== 'pcs') return 'Only items counted in pieces can be sold.';
  if (item.salePrice == null) return 'No price set yet. Ask the owner to set one.';
  return null;
}

/**
 * How a sale's money is split. Cash and UPI take the whole total; a split sale says how much
 * came in cash and the rest is UPI. Null when the cash part doesn't fit (none, or all of it —
 * that's just a cash sale).
 */
export function productSplit(
  total: number,
  method: ProductPaymentMethod,
  cashAmount?: number | null,
): { cash: number; upi: number } | null {
  if (!Number.isInteger(total) || total < 0) return null;
  if (method === 'cash') return { cash: total, upi: 0 };
  if (method === 'upi') return { cash: 0, upi: total };
  if (cashAmount == null || !Number.isInteger(cashAmount) || cashAmount <= 0 || cashAmount >= total) return null;
  return { cash: cashAmount, upi: total - cashAmount };
}

export interface SaleLineLike {
  quantity: number;
  unitPrice: number;
  unitCost: number | null;
}

export interface SaleMoney {
  /** What customers paid. */
  revenue: number;
  /** Cost of the pieces whose cost is known. */
  cost: number;
  /** revenue − cost, over the lines whose cost is known only. */
  profit: number;
  /** Revenue from pieces with no cost set — left out of the profit, not counted as free. */
  uncostedRevenue: number;
}

/** Revenue, cost and profit of sale lines. Lines with no cost set don't count towards profit. */
export function saleMoney(lines: readonly SaleLineLike[]): SaleMoney {
  let revenue = 0;
  let cost = 0;
  let costedRevenue = 0;
  for (const l of lines) {
    const lineRevenue = l.quantity * l.unitPrice;
    revenue += lineRevenue;
    if (l.unitCost != null) {
      cost += l.quantity * l.unitCost;
      costedRevenue += lineRevenue;
    }
  }
  return { revenue, cost, profit: costedRevenue - cost, uncostedRevenue: revenue - costedRevenue };
}

/** Profit on one piece, or null when either price is missing. */
export function unitMargin(salePrice: number | null, costPrice: number | null): number | null {
  return salePrice == null || costPrice == null ? null : salePrice - costPrice;
}

/** How the wash part of a combined bill is paid, in the shape the wash's pay call takes. */
export interface WashPart {
  method: 'cash' | 'upi';
  /** Split: the wash's cash part (the rest by UPI). */
  cashAmount: number | null;
}

/** How the products part of a combined bill is paid. */
export interface ProductPart {
  method: ProductPaymentMethod;
  cashAmount: number | null;
}

/**
 * A wash and products paid together in one payment: one cash total and one UPI total, worked
 * back into the wash's payment and the product sale's, so each is recorded on its own (product
 * money stays out of wash figures) and the drawer still expects exactly the cash taken.
 *
 * `cashDue` is the cash part of the whole bill (split only). Cash is put towards the wash first,
 * the rest towards the products. Null when the split doesn't fit (no cash, or all of it).
 */
export function splitCombinedPayment(
  washTotal: number,
  productTotal: number,
  how: 'cash' | 'upi' | 'split',
  cashDue?: number | null,
): { wash: WashPart; products: ProductPart } | null {
  const total = washTotal + productTotal;
  if (!Number.isInteger(washTotal) || !Number.isInteger(productTotal) || washTotal < 0 || productTotal <= 0) return null;
  if (how === 'cash') return { wash: { method: 'cash', cashAmount: null }, products: { method: 'cash', cashAmount: null } };
  if (how === 'upi') return { wash: { method: 'upi', cashAmount: null }, products: { method: 'upi', cashAmount: null } };
  if (cashDue == null || !Number.isInteger(cashDue) || cashDue <= 0 || cashDue >= total) return null;
  const washCash = Math.min(cashDue, washTotal);
  const productCash = cashDue - washCash;
  const wash: WashPart =
    washTotal > 0 && washCash === washTotal
      ? { method: 'cash', cashAmount: null }
      : washCash === 0
        ? { method: 'upi', cashAmount: null }
        : { method: 'upi', cashAmount: washCash };
  const products: ProductPart =
    productCash === productTotal
      ? { method: 'cash', cashAmount: null }
      : productCash === 0
        ? { method: 'upi', cashAmount: null }
        : { method: 'split', cashAmount: productCash };
  return { wash, products };
}
