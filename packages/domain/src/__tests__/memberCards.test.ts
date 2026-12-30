import { describe, expect, it } from 'vitest';
import {
  addCarProblem,
  biggestSize,
  cardLabel,
  cardPayment,
  cardSizeOf,
  cardState,
  cardUpgradePrice,
  creditUseBy,
  FOUNDER_PACK,
  FOUNDER_TIERS,
  founderLabel,
  founderRenewBy,
  newCardTerms,
  parseCardRef,
  parseCardTerms,
  removeCarProblem,
  spendCredits,
  upgradeWashes,
  washCredit,
} from '../index';

const smart = newCardTerms('gold', ['exp', 'bas']);
const premium = newCardTerms('platinum', ['pre']);

describe('finding a card', () => {
  it('reads the QR address, the code and the printed number', () => {
    expect(parseCardRef('https://manawashmanager.com/c/ABC234')).toEqual({ code: 'ABC234' });
    expect(parseCardRef('manawashmanager.com/c/abc234/')).toEqual({ code: 'ABC234' });
    expect(parseCardRef(' abc 234 ')).toEqual({ code: 'ABC234' });
    expect(parseCardRef('MW 2001')).toEqual({ number: 2001 });
    expect(parseCardRef('mw-2001')).toEqual({ number: 2001 });
    expect(parseCardRef('2001')).toEqual({ number: 2001 });
    expect(parseCardRef('https://manawashmanager.com/c/234LZ9')).toEqual({ code: '234LZ9' });
    // A code that happens to be all digits is still a code when it comes from the QR.
    expect(parseCardRef('https://manawashmanager.com/c/234567')).toEqual({ code: '234567' });
  });
  it('refuses other QR codes and look-alikes', () => {
    for (const bad of ['', 'https://example.com/c/ABC234', 'https://evil.com/manawashmanager.com/c/ABC234', 'upi://pay?pa=x', 'ABC10O', 'MW', 'MW 0', 'AP39AB1234']) {
      expect(parseCardRef(bad)).toBeNull();
    }
  });
  it('prints the number as on the card', () => expect(cardLabel(2001)).toBe('MW 2001'));
});

describe('packs', () => {
  it('fit "one better wash in every N"', () => {
    expect(upgradeWashes(6, { every: 2 })).toBe(3);
    expect(upgradeWashes(12, { every: 2 })).toBe(6);
    expect(upgradeWashes(12, { every: 12 })).toBe(1);
  });
});

describe('founder cards', () => {
  it('hold 16 washes on every plan, more than the usual 12', () => {
    for (const tier of FOUNDER_TIERS) expect(FOUNDER_PACK[tier].washes.reduce((n, w) => n + w.count, 0)).toBe(16);
  });
  it('can be renewed for 30 days from the last wash, or from the last day', () => {
    const used = { washesUsed: 16, washesTotal: 16, endsOn: '2027-12-31' };
    expect(founderRenewBy(used, '2027-03-02')).toBe('2027-04-01');
    // The last wash in the quiet week after its last day counts from that wash.
    expect(founderRenewBy(used, '2028-01-05')).toBe('2028-02-04');
    // Its year ended with washes left: the last wash doesn't matter.
    expect(founderRenewBy({ ...used, washesUsed: 9 }, '2027-03-02')).toBe('2028-01-30');
  });
  it('save credit by what each wash is, not by its place in the pack', () => {
    const terms = newCardTerms('platinum', ['pre', 'bas'], ['premium', 'basic']);
    expect(washCredit(terms, 'L', 'S', 'pre')).toBe(410_00);
    expect(washCredit(terms, 'L', 'S', 'bas')).toBe(260_00);
  });
  it('are called by their printed number', () => expect(founderLabel(7)).toBe('Founder 07'));
});

describe('sizes and credit', () => {
  it('prices extra large as large and knows the biggest car', () => {
    expect(cardSizeOf('XL')).toBe('L');
    expect(cardSizeOf(null)).toBeNull();
    expect(biggestSize(['S', 'L', 'M'])).toBe('L');
    expect(biggestSize([])).toBeNull();
  });
  it('saves credit for a smaller car, by wash', () => {
    expect(washCredit(smart, 'L', 'S', 'bas')).toBe(260_00);
    expect(washCredit(smart, 'L', 'S', 'exp')).toBe(100_00);
    expect(washCredit(smart, 'L', 'M', 'bas')).toBe(170_00);
    expect(washCredit(smart, 'M', 'S', 'exp')).toBe(40_00);
    expect(washCredit(premium, 'L', 'S', 'pre')).toBe(410_00);
  });
  it('saves nothing for the same size, a bigger car or an unknown wash', () => {
    expect(washCredit(smart, 'M', 'M', 'bas')).toBe(0);
    expect(washCredit(smart, 'S', 'L', 'bas')).toBe(0);
    expect(washCredit(smart, 'L', 'S', 'other')).toBe(0);
  });
  it('charges a bigger car the difference for every wash left', () => {
    const left = [{ catalogServiceId: 'exp', left: 4 }, { catalogServiceId: 'bas', left: 4 }];
    expect(cardUpgradePrice(smart, 'M', 'L', left)).toBe(920_00);
    expect(cardUpgradePrice(smart, 'L', 'M', left)).toBe(0);
  });
  it('never costs less than the credit it could give back', () => {
    // Moving up and then washing only the small car must not earn more than was paid.
    const left = [{ catalogServiceId: 'exp', left: 6 }, { catalogServiceId: 'bas', left: 6 }];
    for (const [card, car] of [['S', 'M'], ['S', 'L'], ['M', 'L']] as const) {
      const earned = left.reduce((n, w) => n + w.left * washCredit(smart, car, card, w.catalogServiceId), 0);
      expect(cardUpgradePrice(smart, card, car, left)).toBeGreaterThanOrEqual(earned);
    }
  });
  it('takes credit off the price, never below zero', () => {
    expect(cardPayment(2099_00, 500_00)).toEqual({ credit: 500_00, pay: 1599_00 });
    expect(cardPayment(2099_00, 3000_00)).toEqual({ credit: 2099_00, pay: 0 });
  });
  it('spends the credit that ends first', () => {
    const credits = [
      { id: 'b', left: 100, useBy: '2027-09-01' },
      { id: 'a', left: 60, useBy: '2027-06-01' },
    ];
    expect(spendCredits(credits, 100)).toEqual([{ id: 'a', amount: 60 }, { id: 'b', amount: 40 }]);
    expect(spendCredits(credits, 0)).toEqual([]);
  });
  it('lets credit run three months past the card, kept inside short months', () => {
    expect(creditUseBy('2027-06-22')).toBe('2027-09-22');
    expect(creditUseBy('2027-11-30')).toBe('2028-02-29');
  });
});

describe('terms and states', () => {
  it('come back from storage as they were sold', () => {
    expect(parseCardTerms(JSON.stringify(smart))).toEqual(smart);
    expect(parseCardTerms('nonsense').washes).toEqual([]);
  });
  it('say where a card stands', () => {
    const order = { washesUsed: 2, washesTotal: 12, endsOn: '2027-06-22', status: 'active' };
    expect(cardState('new', null, '2027-01-01')).toBe('new');
    expect(cardState('active', order, '2027-06-29')).toBe('running');
    expect(cardState('active', order, '2027-06-30')).toBe('ended');
    expect(cardState('active', { ...order, washesUsed: 12, status: 'ended' }, '2027-01-01')).toBe('finished');
    expect(cardState('blocked', order, '2027-01-01')).toBe('blocked');
  });
  it('hold four cars and two changes', () => {
    expect(addCarProblem(smart, 3)).toBeNull();
    expect(addCarProblem(smart, 4)).toContain('4 cars');
    expect(removeCarProblem(smart, { changesUsed: 2, carUsedCard: true, isOwner: false })).toContain('owner');
    expect(removeCarProblem(smart, { changesUsed: 2, carUsedCard: true, isOwner: true })).toBeNull();
    expect(removeCarProblem(smart, { changesUsed: 2, carUsedCard: false, isOwner: false })).toBeNull();
  });
});
