import { describe, expect, it } from 'vitest';
import { cannotSell, productSplit, saleMoney, splitCombinedPayment, unitMargin } from '../products';
import { expectedCash } from '../cash';

describe('products for sale', () => {
  it('sells only priced pieces that are marked for sale', () => {
    expect(cannotSell({ forSale: true, salePrice: 35000, unit: 'pcs' })).toBeNull();
    expect(cannotSell({ forSale: true, salePrice: 0, unit: 'pcs' })).toBeNull();
    expect(cannotSell({ forSale: true, salePrice: null, unit: 'pcs' })).toMatch(/price/);
    expect(cannotSell({ forSale: false, salePrice: 35000, unit: 'pcs' })).toMatch(/isn’t for sale/);
    expect(cannotSell({ forSale: true, salePrice: 35000, unit: 'l' })).toMatch(/pieces/);
    expect(cannotSell({ forSale: true, salePrice: 35000, unit: 'pcs', active: false })).toMatch(/removed/);
  });

  it('splits the money by how it was paid', () => {
    expect(productSplit(50000, 'cash')).toEqual({ cash: 50000, upi: 0 });
    expect(productSplit(50000, 'upi')).toEqual({ cash: 0, upi: 50000 });
    expect(productSplit(50000, 'split', 20000)).toEqual({ cash: 20000, upi: 30000 });
  });

  it('refuses a split whose cash part is none or all of it', () => {
    expect(productSplit(50000, 'split', 0)).toBeNull();
    expect(productSplit(50000, 'split', 50000)).toBeNull();
    expect(productSplit(50000, 'split', 60000)).toBeNull();
    expect(productSplit(50000, 'split', null)).toBeNull();
    expect(productSplit(50000, 'split', 100.5)).toBeNull();
    expect(productSplit(-1, 'cash')).toBeNull();
  });

  it('works out profit from the lines whose cost is known', () => {
    const m = saleMoney([
      { quantity: 2, unitPrice: 35000, unitCost: 25000 },
      { quantity: 1, unitPrice: 15000, unitCost: null },
    ]);
    expect(m).toEqual({ revenue: 85000, cost: 50000, profit: 20000, uncostedRevenue: 15000 });
    expect(saleMoney([])).toEqual({ revenue: 0, cost: 0, profit: 0, uncostedRevenue: 0 });
  });

  it('shows the margin on one piece only when both prices are set', () => {
    expect(unitMargin(35000, 25000)).toBe(10000);
    expect(unitMargin(35000, null)).toBeNull();
    expect(unitMargin(null, 25000)).toBeNull();
  });

  it('counts product cash in the drawer', () => {
    expect(expectedCash({ openingFloat: 1000, cashIn: 5000, handedIn: 0, cashExpenses: 500, productCash: 35000 })).toBe(40500);
    expect(expectedCash({ openingFloat: 1000, cashIn: 5000, handedIn: 0, cashExpenses: 500 })).toBe(5500);
  });
});

describe('a wash and products paid together', () => {
  it('pays both the same way for all cash or all UPI', () => {
    expect(splitCombinedPayment(30000, 35000, 'cash')).toEqual({
      wash: { method: 'cash', cashAmount: null },
      products: { method: 'cash', cashAmount: null },
    });
    expect(splitCombinedPayment(30000, 35000, 'upi')).toEqual({
      wash: { method: 'upi', cashAmount: null },
      products: { method: 'upi', cashAmount: null },
    });
  });

  it('puts the cash towards the wash first, the rest towards the products', () => {
    // ₹200 cash of ₹650: the wash is ₹200 cash + ₹100 UPI, products all UPI.
    expect(splitCombinedPayment(30000, 35000, 'split', 20000)).toEqual({
      wash: { method: 'upi', cashAmount: 20000 },
      products: { method: 'upi', cashAmount: null },
    });
    // ₹300 cash: exactly the wash; products all UPI.
    expect(splitCombinedPayment(30000, 35000, 'split', 30000)).toEqual({
      wash: { method: 'cash', cashAmount: null },
      products: { method: 'upi', cashAmount: null },
    });
    // ₹500 cash: wash all cash, products ₹200 cash + ₹150 UPI.
    expect(splitCombinedPayment(30000, 35000, 'split', 50000)).toEqual({
      wash: { method: 'cash', cashAmount: null },
      products: { method: 'split', cashAmount: 20000 },
    });
  });

  it('keeps every rupee: the two parts add up to what was paid', () => {
    for (const cash of [100, 29900, 30000, 30100, 64900]) {
      const r = splitCombinedPayment(30000, 35000, 'split', cash)!;
      const washCash = r.wash.method === 'cash' ? 30000 : (r.wash.cashAmount ?? 0);
      const productCash = r.products.method === 'cash' ? 35000 : r.products.method === 'split' ? r.products.cashAmount! : 0;
      expect(washCash + productCash).toBe(cash);
    }
  });

  it('handles a free wash with products', () => {
    expect(splitCombinedPayment(0, 15000, 'split', 5000)).toEqual({
      wash: { method: 'upi', cashAmount: null },
      products: { method: 'split', cashAmount: 5000 },
    });
  });

  it('refuses a split that is none or all cash, or no products', () => {
    expect(splitCombinedPayment(30000, 35000, 'split', 0)).toBeNull();
    expect(splitCombinedPayment(30000, 35000, 'split', 65000)).toBeNull();
    expect(splitCombinedPayment(30000, 35000, 'split', null)).toBeNull();
    expect(splitCombinedPayment(30000, 0, 'cash')).toBeNull();
  });
});
