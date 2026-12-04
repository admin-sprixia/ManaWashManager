import { describe, expect, it } from 'vitest';
import { cannotSell, productSplit, saleMoney, unitMargin } from '../products';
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
