// Products for sale end to end: the owner marks stock items for sale with a price and a cost
// (pieces only), anyone sells them for cash, UPI or both, the pieces come off the shelf, a sale
// sent twice is one sale, a price the owner changed meanwhile is refused, staff never see what a
// piece cost or the profit, product cash counts in the drawer but not as wash money, the owner
// voids a sale and the pieces go back, and another branch sees none of it. Run against the local
// API:
//   cd apps/api && npm run db:reset:local && npm run dev      (in one terminal)
//   cd apps/api && npm run test:products                      (in another)
import { API, apiFetch, d1Run, signIn as signInWith } from './lib/target.mjs';

const PIN = '258025';

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `\n      ${detail}` : ''}`);
}
const show = (r) => `${r.status} ${JSON.stringify(r.body).slice(0, 400)}`;

async function call(token, method, path, body) {
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  let payload;
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await apiFetch(API + path, { method, headers, body: payload });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

const run = Date.now().toString(36);
const rand = (n) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, '0');
const saleId = () => `sale_${run}_${rand(8)}`;

const SHOP = `shop_prd_${run}`;
const OTHER = `shop_prd2_${run}`;
const phone = { owner: `94${rand(8)}`, staff: `94${rand(8)}`, other: `94${rand(8)}` };
d1Run(
  `INSERT INTO shops (id, code, name, menu_version) VALUES ('${SHOP}', '${rand(6)}', 'Products Check Wash', 1), ('${OTHER}', '${rand(6)}', 'Products Other', 1);` +
    `INSERT INTO users (id, shop_id, name, phone, role) VALUES ('user_prd_o_${run}', '${SHOP}', 'Products Owner', '${phone.owner}', 'owner'), ('user_prd_s_${run}', '${SHOP}', 'Products Staff', '${phone.staff}', 'staff'), ('user_prd_x_${run}', '${OTHER}', 'Other Owner', '${phone.other}', 'owner');`,
);

const T = {};
for (const [who, p] of Object.entries(phone)) T[who] = (await signInWith(p, PIN)).body?.token;
check('Owner, staff and another branch’s owner sign in', Object.values(T).every(Boolean));
if (!Object.values(T).every(Boolean)) process.exit(1);

const list = async (token = T.owner) => (await call(token, 'GET', '/stock')).body;
const itemOf = async (id, token = T.owner) => (await list(token))?.items?.find((i) => i.id === id);
const sell = (token, body) => call(token, 'POST', '/products/sales', { id: saleId(), paymentMethod: 'cash', ...body });
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const drawer = async (token = T.owner) => (await call(token, 'GET', `/cash/day?date=${today}`)).body;

// ─── Setting up ──────────────────────────────────────────────────────────────

let r = await call(T.owner, 'POST', '/stock', {
  name: 'Cloth 800 GSM',
  unit: 'pcs',
  opening: 30,
  lowAt: 5,
  forSale: true,
  salePrice: 35000,
  costPrice: 22000,
});
check('Owner adds an item for sale with a price and a cost', r.status === 201 && r.body?.forSale === true && r.body?.salePrice === 35000, show(r));
const CLOTH = r.body?.id;

r = await call(T.owner, 'POST', '/stock', { name: 'Glass Cleaner', unit: 'pcs', opening: 4, forSale: true });
check('…or for sale with no price yet', r.status === 201 && r.body?.salePrice === null, show(r));
const GLASS = r.body?.id;

r = await call(T.owner, 'POST', '/stock', { name: 'Shampoo', unit: 'l', opening: 5, forSale: true, salePrice: 1000 });
check('Only items counted in pieces can be for sale', r.status === 400 && r.body?.error === 'pieces_only', show(r));

r = await call(T.staff, 'PATCH', `/stock/${GLASS}`, { salePrice: 20000 });
check('Staff can’t set a price', r.status === 403, show(r));

let item = await itemOf(CLOTH, T.staff);
check('Staff see the selling price but not what a piece cost', item?.salePrice === 35000 && item?.costPrice === null, JSON.stringify(item));
item = await itemOf(CLOTH);
check('The owner sees the cost', item?.costPrice === 22000, JSON.stringify(item));

// ─── Selling ─────────────────────────────────────────────────────────────────

r = await sell(T.staff, { lines: [{ itemId: GLASS, quantity: 1, unitPrice: 0 }] });
check('A product with no price can’t be sold', r.status === 409 && r.body?.error === 'not_for_sale', show(r));

r = await sell(T.staff, { lines: [{ itemId: CLOTH, quantity: 2, unitPrice: 30000 }] });
check('A price that changed since the phone read it is refused', r.status === 409 && r.body?.error === 'price_changed', show(r));

r = await sell(T.staff, { lines: [{ itemId: CLOTH, quantity: 1, unitPrice: 35000 }, { itemId: CLOTH, quantity: 1, unitPrice: 35000 }] });
check('A product twice on one bill is refused', r.status === 400, show(r));

r = await sell(T.staff, { paymentMethod: 'split', cashAmount: 70000, lines: [{ itemId: CLOTH, quantity: 2, unitPrice: 35000 }] });
check('A split with all of it in cash is refused', r.status === 400 && r.body?.error === 'invalid_split', show(r));

const cashSale = saleId();
const cashBody = { id: cashSale, paymentMethod: 'cash', lines: [{ itemId: CLOTH, quantity: 2, unitPrice: 35000 }] };
r = await call(T.staff, 'POST', '/products/sales', cashBody);
check('Staff sell 2 cloths for cash', r.status === 201 && r.body?.total === 70000 && r.body?.cashAmount === 70000, show(r));
check('…and the sale shows them no cost or profit', r.body?.profit === null && r.body?.lines?.[0]?.unitCost === null, show(r));
item = await itemOf(CLOTH);
check('…and 2 come off the shelf', item?.balance === 28, JSON.stringify(item));

r = await call(T.staff, 'POST', '/products/sales', cashBody);
check('The same sale sent again is one sale', r.status === 200 && r.body?.id === cashSale, show(r));
item = await itemOf(CLOTH);
check('…and takes nothing more', item?.balance === 28, JSON.stringify(item));

const twice = saleId();
const both = await Promise.all([1, 2].map(() => call(T.staff, 'POST', '/products/sales', { id: twice, paymentMethod: 'upi', lines: [{ itemId: CLOTH, quantity: 1, unitPrice: 35000 }] })));
check('A sale sent twice at once lands once', both.every((x) => x.status === 200 || x.status === 201), both.map(show).join(' | '));
item = await itemOf(CLOTH);
check('…and takes one piece', item?.balance === 27, JSON.stringify(item));

r = await call(T.owner, 'PATCH', `/stock/${GLASS}`, { salePrice: 20000 });
check('Owner sets the missing price', r.status === 200 && r.body?.salePrice === 20000, show(r));

const splitSale = saleId();
r = await call(T.owner, 'POST', '/products/sales', {
  id: splitSale,
  paymentMethod: 'split',
  cashAmount: 15000,
  lines: [
    { itemId: CLOTH, quantity: 1, unitPrice: 35000 },
    { itemId: GLASS, quantity: 1, unitPrice: 20000 },
  ],
});
check(
  'Owner sells a cloth and a glass cleaner, part UPI part cash',
  r.status === 201 && r.body?.total === 55000 && r.body?.cashAmount === 15000 && r.body?.upiAmount === 40000,
  show(r),
);
check('…and sees the profit of the pieces whose cost is set', r.body?.profit === 13000 && r.body?.uncostedRevenue === 20000, show(r));

r = await sell(T.staff, { lines: [{ itemId: GLASS, quantity: 5, unitPrice: 20000 }] });
check('Selling more than the books hold still saves', r.status === 201, show(r));
item = await itemOf(GLASS);
check('…and the shelf stops at zero, not below', item?.balance === 0 && item?.level === 'out', JSON.stringify(item));
const short = r.body?.id;

// ─── Reports and the drawer ──────────────────────────────────────────────────

r = await call(T.owner, 'GET', '/products/sales?range=today');
check(
  'Owner sees today’s product sales apart, with the profit',
  r.status === 200 && r.body?.summary?.count === 4 && r.body?.summary?.total === 70000 + 35000 + 55000 + 100000 && r.body?.summary?.profit != null,
  show(r),
);
check('…cash and UPI each add up', r.body?.summary?.cash === 70000 + 15000 + 100000 && r.body?.summary?.upi === 35000 + 40000, show(r));
check('…and by product', r.body?.byItem?.find((b) => b.itemId === CLOTH)?.quantity === 4, JSON.stringify(r.body?.byItem));

r = await call(T.staff, 'GET', '/products/sales?range=month');
check('Staff see only today and no profit', r.status === 200 && r.body?.window?.range === 'today' && r.body?.summary?.profit === null && r.body?.byItem?.every((b) => b.profit === null), show(r));

r = await call(T.owner, 'PUT', '/cash/day/float', { date: today, amount: 100000 });
let d = await drawer();
check(
  'Product cash counts in what the drawer should hold, apart from wash cash',
  d?.cashIn === 0 && d?.products?.cash === 185000 && d?.expected === 100000 + 185000,
  JSON.stringify({ cashIn: d?.cashIn, products: d?.products, expected: d?.expected }),
);
d = await drawer(T.staff);
check('Staff count blind: no product money shown', d?.products === null && d?.expected === null, JSON.stringify(d?.products));

// ─── Voiding ─────────────────────────────────────────────────────────────────

r = await call(T.staff, 'POST', `/products/sales/${short}/void`, { reason: 'Typed 5 not 1' });
check('Staff can’t void a sale', r.status === 403, show(r));

r = await call(T.owner, 'POST', `/products/sales/${cashSale}/void`, { reason: 'Customer returned them' });
check('Owner voids a sale with a reason', r.status === 200 && r.body?.voided?.reason === 'Customer returned them', show(r));
item = await itemOf(CLOTH);
check('…and its 2 pieces go back on the shelf', item?.balance === 28, JSON.stringify(item));
r = await call(T.owner, 'POST', `/products/sales/${cashSale}/void`, { reason: 'Customer returned them' });
item = await itemOf(CLOTH);
check('Voiding again puts nothing more back', r.status === 200 && item?.balance === 28, JSON.stringify(item));

r = await call(T.owner, 'POST', `/products/sales/${short}/void`, { reason: 'Typed 5 not 1' });
item = await itemOf(GLASS);
check('A sale that took fewer than it meant puts back only what it took', r.status === 200 && item?.balance === 3, JSON.stringify(item));

r = await call(T.staff, 'POST', '/products/sales', cashBody);
item = await itemOf(CLOTH);
check('A voided sale sent again doesn’t take stock again', r.status === 200 && r.body?.voided && item?.balance === 28, show(r));

d = await drawer();
check('A voided sale’s cash leaves the drawer total', d?.products?.cash === 15000 && d?.products?.count === 2, JSON.stringify(d?.products));

r = await call(T.owner, 'GET', `/stock/${CLOTH}/moves`);
const kinds = (r.body?.moves ?? []).map((m) => m.kind);
check('The item’s history shows the sales and the void', kinds.includes('sale') && kinds.includes('sale_void'), JSON.stringify(kinds));

// ─── Another branch ──────────────────────────────────────────────────────────

r = await call(T.other, 'GET', '/products/sales?range=today');
check('Another branch sees none of these sales', r.status === 200 && r.body?.sales?.length === 0, show(r));
r = await call(T.other, 'POST', '/products/sales', { id: saleId(), paymentMethod: 'cash', lines: [{ itemId: CLOTH, quantity: 1, unitPrice: 35000 }] });
check('…and can’t sell their products', r.status === 404, show(r));
r = await call(T.other, 'POST', `/products/sales/${splitSale}/void`, { reason: 'Not ours' });
check('…or void their sales', r.status === 404, show(r));

// Sales, their lines and stock moves are append-only, so this run's rows stay until the next
// db:reset:local (each run uses its own branches, so they never get in the way).

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
