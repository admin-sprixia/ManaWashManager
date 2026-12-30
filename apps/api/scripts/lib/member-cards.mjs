// The SQL that sets up membership cards: the four plans they sell, and the plastic cards
// themselves. Used by scripts/member-cards.mjs (any database) and by the checks.
const q = (v) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`);

/** Founder cards are MW 5001 to 5050: founder no. 1 to 50. */
const FOUNDER_FROM = 5000;
const FOUNDERS = 50;

const TIERS = [
  { tier: 'blue', name: 'Smart 6', washes: 6, months: 6, main: 'Express Wash', other: 'Basic Wash', every: 2, prices: { S: 2099, M: 2499, L: 3199 } },
  { tier: 'gold', name: 'Smart 12', washes: 12, months: 12, main: 'Express Wash', other: 'Basic Wash', every: 2, prices: { S: 4199, M: 4999, L: 6449 }, popular: true },
  { tier: 'black', name: 'Basic 12', washes: 12, months: 12, main: 'Basic Wash', other: 'Express Wash', every: 12, prices: { S: 4999, M: 5999, L: 7999 } },
  { tier: 'platinum', name: 'Premium 12', washes: 12, months: 12, main: 'Premium Wash', other: null, every: null, prices: { S: 8999, M: 10999, L: 13999 } },
];

/**
 * The four card plans for a business, priced by car size. Safe to run again: it puts the washes
 * and prices back to these. `hideOthers` stops selling every other shop plan (plans already sold
 * carry on).
 */
export function plansSql({ business, hideOthers = false }) {
  const service = (name) => (name ? `(SELECT id FROM catalog_services WHERE business_id = ${q(business)} AND name = ${q(name)} AND active = 1)` : 'NULL');
  const out = [];
  if (hideOthers) out.push(`UPDATE wash_plans SET active = 0, popular = 0 WHERE business_id = ${q(business)} AND card_tier IS NULL AND sold_at = 'shop';`);
  TIERS.forEach((t, i) => {
    const id = `card-${t.tier}-${business}`;
    out.push(
      `INSERT INTO wash_plans (id, business_id, name, washes, months, catalog_service_id, upgrade_service_id, upgrade_every, sold_at, shop_use, popular, active, sort_order, card_tier)
       VALUES (${q(id)}, ${q(business)}, ${q(t.name)}, ${t.washes}, ${t.months}, ${service(t.main)}, ${service(t.other)}, ${q(t.every)}, 'shop', 0, 0, 1, ${-10 + i}, ${q(t.tier)})
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, washes = excluded.washes, months = excluded.months, catalog_service_id = excluded.catalog_service_id,
         upgrade_service_id = excluded.upgrade_service_id, upgrade_every = excluded.upgrade_every, active = 1, card_tier = excluded.card_tier;`,
      // Extra large cars are priced as large.
      ...Object.entries({ ...t.prices, XL: t.prices.L }).map(
        ([size, rupees]) =>
          `INSERT INTO wash_plan_prices (business_id, plan_id, size_id, mode, price)
           SELECT ${q(business)}, ${q(id)}, s.id, 'hub', ${rupees * 100} FROM vehicle_sizes s JOIN vehicle_classes c ON c.id = s.class_id
           WHERE s.business_id = ${q(business)} AND c.key = 'car' AND s.key = ${q(size)}
           ON CONFLICT (plan_id, size_id, mode) DO UPDATE SET price = excluded.price;`,
      ),
    );
  });
  return out.join('\n');
}

/** The printed cards, from the card list: number, colour and code. Cards already there are left alone. */
export function cardsSql(shopId, cards) {
  // A founder card's plan is picked when it's sold, so its colour here only fills the column.
  const rows = cards.map((c) => {
    const founder = c.tier === 'founder';
    return `(${q(`card-${shopId}-${c.number}`)}, ${q(shopId)}, ${c.number}, ${q(c.code)}, ${q(founder ? 'gold' : c.tier)}, ${q(founder ? c.number - FOUNDER_FROM : null)})`;
  });
  const out = [];
  for (let i = 0; i < rows.length; i += 50) {
    out.push(`INSERT INTO member_cards (id, shop_id, number, code, tier, founder_no) VALUES\n${rows.slice(i, i + 50).join(',\n')}\nON CONFLICT (id) DO NOTHING;`);
  }
  return out.join('\n');
}

/** The card list the print script wrote: number,colour,plan,code,qr. Throws on anything odd. */
export function readCardList(csv) {
  const [head, ...lines] = csv.trim().split(/\r?\n/);
  if (head !== 'number,colour,plan,code,qr') throw new Error('This isn’t the card list the print script writes.');
  const seen = new Set();
  return lines.map((line, i) => {
    const [label, tier, , code, qr] = line.split(',');
    const number = Number(/^(?:MW )?(\d+)$/.exec(label)?.[1]);
    const ok = number > 0 && (tier === 'founder' ? number > FOUNDER_FROM && number <= FOUNDER_FROM + FOUNDERS : TIERS.some((t) => t.tier === tier)) && /^[2-9A-HJ-NP-Z]{6}$/.test(code) && qr === `https://manawashmanager.com/c/${code}`;
    if (!ok) throw new Error(`Line ${i + 2} of the card list is wrong.`);
    if (seen.has(code) || seen.has(number)) throw new Error(`Line ${i + 2} repeats a card.`);
    seen.add(code).add(number);
    return { number, tier, code };
  });
}
