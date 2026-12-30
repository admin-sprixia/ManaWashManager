// Founder cards, end to end: 50 numbered cards sold on a picked plan with 16 washes for the usual
// price, 16 again at each renewal within 30 days, the usual 12 after that, and the printed rules:
// registered cars only, never given away, the same card printed again when lost.
// A stand-in Graph API on :8798 records the WhatsApp messages, so nothing is really sent.
// Run the API as scripts/member-cards-check.mjs says, then: cd apps/api && npm run test:founder-cards
import { createServer } from 'node:http';
import { API, apiFetch, d1Rows, d1Run, signIn as signInWith } from './lib/target.mjs';
import { cardsSql, plansSql, readCardList } from './lib/member-cards.mjs';

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `\n      ${detail}` : ''}`);
}
const show = (r) => `${r.status} ${JSON.stringify(r.body).slice(0, 700)}`;
async function call(token, method, path, body) {
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await apiFetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  try {
    return { status: res.status, body: JSON.parse(text) };
  } catch {
    return { status: res.status, body: text };
  }
}

const sent = [];
const graph = createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (!/json/.test(req.headers['content-type'] ?? '')) return res.end(JSON.stringify({ id: `media_${sent.length}` }));
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (body.template) sent.push({ to: body.to, name: body.template.name, params: body.template.components.find((c) => c.type === 'body')?.parameters.map((p) => p.text) ?? [] });
    res.end(JSON.stringify({ messages: [{ id: `wamid.${sent.length}_${Math.random()}` }] }));
  });
}).listen(Number(process.env.GRAPH_PORT ?? 8798));

// ─── A branch with the usual cards and the 50 founder ones ───────────────────
const run = Date.now().toString(36);
const rand = (n) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, '0');
const pid = (p) => `${p}_${run}_${rand(6)}`;
const BIZ = `biz_fc_${run}`;
const A = `shop_fca_${run}`;
const people = { owner: `95${rand(8)}`, manager: `95${rand(8)}`, staff: `95${rand(8)}` };
d1Run(
  `INSERT INTO businesses (id, name) VALUES ('${BIZ}', 'Founder Co');` +
    `INSERT INTO shops (id, code, name, business_id, latitude, longitude) VALUES ('${A}', '${rand(6)}', 'Founder Hub', '${BIZ}', 15.5, 80.05);` +
    `INSERT INTO users (id, shop_id, name, phone, role) VALUES ('u_fco_${run}', '${A}', 'Owner', '${people.owner}', 'owner'), ('u_fcm_${run}', '${A}', 'Manager', '${people.manager}', 'manager'), ('u_fcs_${run}', '${A}', 'Staff', '${people.staff}', 'staff');` +
    `INSERT INTO business_admins (business_id, phone) VALUES ('${BIZ}', '${people.owner}');`,
);
const T = {};
for (const [k, phone] of Object.entries(people)) T[k] = (await signInWith(phone, '258025')).body?.token;
check('Owner, manager and staff sign in', Object.values(T).every(Boolean));
if (!Object.values(T).every(Boolean)) process.exit(1);
const cat = (await call(T.owner, 'GET', '/business/catalog')).body;
const car = cat.classes.find((c) => c.key === 'car');
const size = Object.fromEntries(car.sizes.map((z) => [z.key, z.id]));
const svcId = {};
const COUNTER = { 'Express Wash': [299, 349, 419], 'Basic Wash': [499, 599, 799], 'Premium Wash': [899, 1099, 1399] };
for (const name of Object.keys(COUNTER)) svcId[name] = (await call(T.owner, 'POST', '/business/services', { name, classIds: [car.id], places: { shop: true, community: false, doorstep: false } })).body?.id;
await call(T.owner, 'PUT', '/business/prices', {
  priceBookId: cat.priceBooks.find((b) => b.isDefault).id,
  entries: Object.entries(COUNTER).flatMap(([name, p]) => ['S', 'M', 'L'].map((z, i) => ({ serviceId: svcId[name], sizeId: size[z], price: p[i] * 100 }))),
});
await call(T.owner, 'PUT', `/business/branches/${A}/menu`, { serviceIds: Object.values(svcId) });
d1Run(plansSql({ business: BIZ, hideOthers: true }));

const CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const code = () => Array.from({ length: 6 }, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join('');
const offersNow = async () => (await call(T.staff, 'GET', '/member-cards/offers')).body;
d1Run(cardsSql(A, [2001, 2002].map((number) => ({ number, tier: 'gold', code: code() }))));
check('Without founder cards there is no founder offer', (await offersNow()).founder === null);

const csv = (rows) => ['number,colour,plan,code,qr', ...rows.map(([n, tier, c]) => `MW ${n},${tier},FOUNDER 16,${c},https://manawashmanager.com/c/${c}`)].join('\n');
const list = readCardList(csv(Array.from({ length: 50 }, (_, i) => [5001 + i, 'founder', code()])));
d1Run(cardsSql(A, list));
d1Run(cardsSql(A, list));
const stock = d1Rows(`SELECT COUNT(*) AS n, MIN(founder_no) AS a, MAX(founder_no) AS b FROM member_cards WHERE shop_id = '${A}' AND founder_no IS NOT NULL`)[0];
check('The print list loads 50 founder cards, 1 to 50, once', stock.n === 50 && stock.a === 1 && stock.b === 50, JSON.stringify(stock));
const throws = (rows) => {
  try {
    readCardList(csv(rows));
    return false;
  } catch {
    return true;
  }
};
check('A 51st founder card, or one outside MW 5001–5050, is refused', throws([[5051, 'founder', code()]]) && throws([[5000, 'founder', code()]]) && throws([[2001, 'founder', code()]]));
let extra = false;
try {
  d1Run(`INSERT INTO member_cards (id, shop_id, number, code, tier, founder_no) VALUES ('x_${run}', '${A}', 5051, '${code()}', 'gold', 51);`);
} catch {
  extra = true;
}
check('…by the database too', extra);
const codeOf = (n) => list.find((c) => c.number === n).code;
const page = async (n) => (await call(null, 'GET', `/c/${codeOf(n)}`)).body;
const id = async (n) => (await call(T.staff, 'GET', `/member-cards/find?ref=${n}`)).body?.cardId;
const cardOf = async (cardId) => (await call(T.staff, 'GET', `/member-cards/${cardId}`)).body?.card;

const vt = Object.fromEntries((await call(T.owner, 'GET', '/services/vehicle-types')).body.map((v) => [v.name, v.id]));
const menu = Object.fromEntries((await call(T.owner, 'GET', '/services')).body.map((s) => [s.name, s.id]));
const HATCH = vt.Hatchback, SEDAN = vt.Sedan, SEVEN = vt['MUV / 7-seater'] ?? vt.SUV;

// ─── The offer ───────────────────────────────────────────────────────────────
let o = await offersNow();
const line = (x) => x.washes.map((w) => `${w.count} ${w.name.replace(' Wash', '')}`).join('+');
const money = (x, k) => x.prices.map((p) => p[k] / 100).join('/');
const F = Object.fromEntries(o.founder.offers.map((x) => [x.tier, x]));
check('Three founder packs of 16', line(F.gold) === '10 Express+6 Basic' && line(F.black) === '11 Basic+5 Express' && line(F.platinum) === '12 Premium+4 Basic' && o.founder.offers.every((x) => x.washesTotal === 16 && x.months === 12), JSON.stringify(o.founder));
check('…at the printed prices', money(F.gold, 'price') === '4199/4999/6449' && money(F.black, 'price') === '4999/5999/7999' && money(F.platinum, 'price') === '8999/10999/13999');
check('…worth what the banner says', money(F.gold, 'listTotal') === '5984/7084/8984' && money(F.black, 'listTotal') === '6984/8334/10884' && money(F.platinum, 'listTotal') === '12784/15584/19984', JSON.stringify([money(F.gold, 'listTotal'), money(F.black, 'listTotal'), money(F.platinum, 'listTotal')]));
check('…and the four usual cards stay as printed: 6 and 12', o.offers.map((x) => x.washesTotal).join() === '6,12,12,12' && o.founder.left === 50);

// ─── Selling ─────────────────────────────────────────────────────────────────
const F1 = await id(5001);
let c = await cardOf(F1);
check('A new founder card says so', c.name === 'Founder' && c.founder?.no === 1 && c.founder.keeps && c.state === 'new', JSON.stringify(c));
let p = await page(5001);
check('…and so does its page', p.state === 'new' && p.name === 'Founder' && p.founder?.no === 1, JSON.stringify(p));
const ravi = { phone: `98${rand(8)}`, name: 'Ravi Kumar' };
const sedan = { registrationNumber: `AP39FA${rand(4)}`, vehicleTypeId: SEDAN };
const hatch = { registrationNumber: `AP39FB${rand(4)}`, vehicleTypeId: HATCH };
const seven = { registrationNumber: `AP39FC${rand(4)}`, vehicleTypeId: SEVEN };
const quote = (cardId, who, cars, plan) => call(T.staff, 'POST', `/member-cards/${cardId}/quote`, { ...(who ? { phone: who.phone } : {}), cars, ...(plan ? { plan } : {}) });
const sell = (cardId, saleId, customer, cars, plan, expectPay, more = {}) =>
  call(more.token ?? T.staff, 'POST', `/member-cards/${cardId}/sell`, { id: saleId, customer, cars, ...(plan ? { plan } : {}), expectPay, ...(more.washes ? { expectWashes: more.washes } : {}), paymentMethod: 'upi' });
let r = await quote(F1, ravi, [sedan]);
check('An older app, which can’t pick the plan, is told to update', r.status === 409 && /Update the app/.test(r.body?.message), show(r));
r = await sell(F1, pid('sale'), ravi, [sedan], null, 499900);
check('…and sells nothing', r.status === 409 && (await cardOf(F1)).state === 'new' && d1Rows(`SELECT COUNT(*) AS n FROM customers WHERE shop_id = '${A}'`)[0].n === 0, show(r));
r = await quote(F1, ravi, [sedan], 'blue');
check('There is no blue founder plan', r.status === 400, show(r));
r = await quote(F1, ravi, [sedan], 'gold');
check('The price of a Gold card, for 16 washes', r.body?.pay === 499900 && r.body?.washesTotal === 16 && r.body?.founder === true, show(r));
r = await sell(F1, pid('sale'), ravi, [sedan], 'gold', 499900, { washes: 12 });
check('Told 12 washes, sells nothing', r.status === 409 && /now gets 16 washes/.test(r.body?.message), show(r));
const sale1 = pid('sale');
r = await sell(F1, sale1, ravi, [sedan, hatch], 'gold', 499900, { washes: 16 });
c = r.body?.card;
check('Sold: 10 Express and 6 Basic for ₹4,999, one paid bill', r.status === 201 && r.body.job.total === 499900 && r.body.job.status === 'paid' && c.plan.washesTotal === 16 && c.plan.washes.map((w) => w.total).join() === '10,6' && c.name === 'Gold Founder' && c.tier === 'gold', show(r));
r = await sell(F1, sale1, ravi, [sedan, hatch], 'gold', 499900, { washes: 16 });
check('…a retry sells it once', r.status === 201 && d1Rows(`SELECT COUNT(*) AS n FROM shop_plan_orders WHERE shop_id = '${A}'`)[0].n === 1, show(r));
const welcome = sent.filter((m) => m.name === 'card_welcome');
check('WhatsApp: its number and 16 washes, once', welcome.length === 1 && welcome[0].params.includes('MW 5001') && welcome[0].params.includes('10 Express, 6 Basic'), JSON.stringify(welcome));
o = await offersNow();
check('49 left', o.founder.left === 49);
r = await call(T.staff, 'GET', '/member-cards/search?q=5001');
check('Search shows it as a founder card', r.body.cards[0]?.founderNo === 1 && r.body.cards[0]?.tier === 'gold', show(r));

const sellNew = async (n, plan, vehicle, pay) => {
  const who = { phone: `97${rand(8)}`, name: `Buyer ${n}` };
  const cardId = await id(n);
  return { who, cardId, r: await sell(cardId, pid('sale'), who, [vehicle], plan, pay, { washes: 16 }) };
};
const black = await sellNew(5002, 'black', { registrationNumber: `AP39FD${rand(4)}`, vehicleTypeId: HATCH }, 499900);
const plat = await sellNew(5003, 'platinum', seven, 1399900);
check('Black holds 11 Basic and 5 Express; Platinum 12 Premium and 4 Basic', black.r.body?.card?.plan?.washes?.map((w) => `${w.total} ${w.name}`).join() === '11 Basic Wash,5 Express Wash' && plat.r.body?.card?.plan?.washes?.map((w) => `${w.total} ${w.name}`).join() === '12 Premium Wash,4 Basic Wash', show(plat.r));
const F4 = await id(5004);
const race = await Promise.all([0, 1].map((i) => sell(F4, pid('sale'), { phone: `96${rand(8)}`, name: `Racer ${i}` }, [{ registrationNumber: `AP39FR${rand(4)}`, vehicleTypeId: HATCH }], 'gold', 419900, { washes: 16 })));
check('One founder card sold on two phones goes to one customer', race.filter((x) => x.status === 201).length === 1, race.map(show).join('\n'));

// ─── Washing ─────────────────────────────────────────────────────────────────
const vehicle = async (reg) => (await call(T.staff, 'GET', `/shop-plans/vehicle?registrationNumber=${reg}`)).body;
const wash = async (v, name, who) => {
  const plan = (await vehicle(v.registrationNumber)).plans[0];
  return call(T.staff, 'POST', '/jobs/start', {
    id: pid('job'), customer: who, registrationNumber: v.registrationNumber, vehicleTypeId: v.vehicleTypeId, services: [{ serviceId: menu[name], quantity: 1 }], shopPlanId: plan?.orderId, shopPlanWash: plan?.options.find((x) => x.name === name)?.key,
  });
};
let vp = await vehicle(sedan.registrationNumber);
check('New Wash shows the founder card on its car', vp.plans[0]?.card?.founderNo === 1 && vp.plans[0].options.map((x) => x.left).join() === '10,6', JSON.stringify(vp));
r = await wash(hatch, 'Basic Wash', ravi);
check('A hatchback on a sedan’s founder card: free, ₹80 credit, 15 left', r.status === 201 && r.body.total === 0 && /15 left · ₹80 credit/.test(r.body.discountReason), show(r));
const hatch3 = { registrationNumber: `AP39FE${rand(4)}`, vehicleTypeId: HATCH };
await call(T.manager, 'POST', `/member-cards/${plat.cardId}/cars`, { car: hatch3 });
vp = await vehicle(hatch3.registrationNumber);
check('On a Platinum founder card each wash saves its own credit', vp.plans[0]?.options.map((x) => x.credit / 100).join() === '410,260', JSON.stringify(vp.plans[0]?.options));
const seven2 = { registrationNumber: `AP39FG${rand(4)}`, vehicleTypeId: SEVEN };
r = await call(T.manager, 'POST', `/member-cards/${black.cardId}/cars/quote`, seven2);
check('A bigger car pays the difference for all 16 washes', r.body?.upgradePrice === (11 * 260 + 5 * 100) * 100, show(r));
p = await page(5001);
check('Its page: 15 of 16 left, no name or car', p.washesLeft === 15 && p.washesTotal === 16 && p.founder.renewBy === null && !JSON.stringify(p).includes('Ravi') && !JSON.stringify(p).includes(sedan.registrationNumber), JSON.stringify(p));

// ─── The printed rules ───────────────────────────────────────────────────────
r = await call(T.owner, 'POST', `/member-cards/${F1}/transfer`, { phone: `94${rand(8)}`, name: 'Someone else' });
check('It can’t be given to anyone else, even by the owner', r.status === 409 && /can’t be given/.test(r.body?.message), show(r));
r = await call(T.manager, 'POST', `/member-cards/${F1}/replace`, { newCard: 'MW 5005' });
check('A lost one can’t take another founder place', r.status === 409 && /same Founder card/.test(r.body?.message) && (await cardOf(await id(5005))).state === 'new', show(r));
r = await call(T.manager, 'POST', `/member-cards/${F1}/replace`, { newCard: 'MW 2001' });
check('…nor become a usual card', r.status === 409, show(r));
await call(T.manager, 'POST', `/member-cards/${F1}/block`, { reason: 'Customer lost it' });
p = await page(5001);
check('Blocked while lost: its page says nothing of the plan', p.state === 'blocked' && p.name === 'Founder' && p.washesTotal === 0 && p.founder.renewBy === null, JSON.stringify(p));
const fee = pid('fee');
const again = () => call(T.manager, 'POST', `/member-cards/${F1}/replace`, { newCard: 'MW 5001', charge: { id: fee, paymentMethod: 'cash' } });
r = await again();
check('Printed again for ₹100: same number, works, washes as they were', r.status === 200 && r.body.card.label === 'MW 5001' && r.body.card.state === 'running' && r.body.card.plan.washesUsed === 1 && d1Rows(`SELECT total FROM jobs WHERE id = '${fee}'`)[0]?.total === 10000, show(r));
r = await again();
check('…charged once on a retry', r.status === 200 && d1Rows(`SELECT COUNT(*) AS n FROM card_fees WHERE shop_id = '${A}'`)[0].n === 1 && r.body.card.events.filter((e) => e.kind === 'replaced').length === 1, show(r));
const G1 = await id(2001);
await sell(G1, pid('sale'), { phone: `93${rand(8)}`, name: 'Gold Buyer' }, [{ registrationNumber: `AP39FH${rand(4)}`, vehicleTypeId: HATCH }], null, 419900);
r = await cardOf(G1);
check('A usual Gold card still sells with 12', r?.plan?.washesTotal === 12 && r.founder === null && r.name === 'Smart 12', JSON.stringify(r?.plan));
r = await call(T.manager, 'POST', `/member-cards/${G1}/replace`, { newCard: 'MW 5006' });
check('…and a founder card can’t stand in for it', r.status === 409, show(r));

// ─── Renewing ────────────────────────────────────────────────────────────────
const day = (n) => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
const orderOf = (cardId) => d1Rows(`SELECT order_id AS o FROM member_cards WHERE id = '${cardId}'`)[0].o;
/** Every wash used, the last one `ago` days back. */
const finish = (cardId, ago) => {
  const order = orderOf(cardId);
  d1Run(
    `UPDATE shop_plan_order_washes SET washes_used = washes_total WHERE order_id = '${order}'; UPDATE shop_plan_orders SET washes_used = washes_total WHERE id = '${order}'; DELETE FROM shop_plan_uses WHERE order_id = '${order}';
     INSERT INTO shop_plan_uses (id, shop_id, order_id, job_id, vehicle_id, day) SELECT 'use_${cardId}_${ago}_' || lower(hex(randomblob(4))), shop_id, id, 'job_${run}_${rand(8)}', vehicle_id, '${day(-ago)}' FROM shop_plan_orders WHERE id = '${order}';`,
  );
};
r = await quote(F1, ravi, [sedan], 'gold');
check('With washes left it isn’t renewed yet', r.status === 409 && /still has 15 washes/.test(r.body?.message), show(r));
finish(F1, 30);
c = await cardOf(F1);
check('30 days after the last wash: still a founder, today is the last day', c.canRenew && c.founder.keeps && c.founder.renewBy === day(0), JSON.stringify(c.founder));
p = await page(5001);
check('…its page says renew by when', p.state === 'finished' && p.founder.keeps && p.founder.renewBy === day(0), JSON.stringify(p));
r = await call(T.owner, 'GET', '/member-cards/report?range=today');
check('…and the owner sees who to call, first', r.body?.endingSoon?.[0]?.label === 'MW 5001' && r.body.endingSoon[0].renewBy === day(0) && r.body.endingSoon[0].phone === ravi.phone, show(r));
r = await quote(F1, { phone: `92${rand(8)}` }, [sedan], 'gold');
check('Nobody else can renew it', r.status === 409 && /belongs to another customer/.test(r.body?.message), show(r));
// A price changed since: the renewal is at that day's price, for the same 16.
const goldPlan = `card-gold-${BIZ}`;
d1Run(`UPDATE wash_plan_prices SET price = 529900 WHERE plan_id = '${goldPlan}' AND size_id = '${size.M}';`);
r = await quote(F1, ravi, [sedan], 'gold');
const credit = r.body?.credit ?? 0;
check('Renewed at that day’s price, 16 washes again', r.body?.price === 529900 && r.body.washesTotal === 16 && r.body.founder, show(r));
const renewal = pid('sale');
r = await sell(F1, renewal, ravi, [sedan], 'gold', 529900 - credit, { washes: 16 });
check('…the same card, running', r.status === 201 && r.body.card.label === 'MW 5001' && r.body.card.plan.washesTotal === 16 && r.body.card.plan.washesUsed === 0 && r.body.card.events.some((e) => e.sale?.renewal), show(r));
d1Run(`UPDATE wash_plan_prices SET price = 499900 WHERE plan_id = '${goldPlan}' AND size_id = '${size.M}';`);
r = await call(T.owner, 'POST', `/jobs/${renewal}/void`, { reason: 'Renewed by mistake' });
c = await cardOf(F1);
check('A cancelled renewal gives the founder place back too', r.status === 200 && c.state === 'finished' && c.founder.keeps && c.founder.renewBy === day(0), JSON.stringify([r.status, c.state, c.founder]));
r = await quote(F1, ravi, [sedan], 'black');
r = await sell(F1, pid('sale'), ravi, [sedan], 'black', r.body?.pay, { washes: 16 });
check('Another plan can be picked at a renewal', r.status === 201 && r.body.card.name === 'Black Founder' && r.body.card.tier === 'black', show(r));

// Its year over with washes left.
d1Run(`UPDATE shop_plan_orders SET ends_on = '${day(-20)}' WHERE id = '${orderOf(F1)}';`);
c = await cardOf(F1);
check('A year ended 20 days ago: 10 days left to renew', c.state === 'ended' && c.founder.keeps && c.founder.renewBy === day(10), JSON.stringify([c.state, c.founder]));
d1Run(`UPDATE shop_plan_orders SET ends_on = '${day(-31)}' WHERE id = '${orderOf(F1)}';`);
c = await cardOf(F1);
p = await page(5001);
check('31 days: the founder place is lost, and says so', !c.founder.keeps && c.canRenew && !p.founder.keeps, JSON.stringify([c.founder, p.founder]));
r = await quote(F1, ravi, [sedan], 'gold');
check('…a renewal is the usual 12 washes', r.body?.washesTotal === 12 && r.body?.founder === false, show(r));
const pay = r.body?.pay;
r = await sell(F1, pid('sale'), ravi, [sedan], 'gold', pay, { washes: 16 });
check('…never sold as 16 by a phone that didn’t know', r.status === 409 && /now gets 12 washes/.test(r.body?.message), show(r));
r = await sell(F1, pid('sale'), ravi, [sedan], 'gold', pay, { washes: 12 });
check('…sold as Smart 12 on the same card', r.status === 201 && r.body.card.name === 'Smart 12' && r.body.card.plan.washesTotal === 12 && !r.body.card.founder.keeps, show(r));
finish(F1, 1);
r = await quote(F1, ravi, [sedan], 'gold');
check('…and the place never comes back', r.body?.washesTotal === 12 && (await cardOf(F1)).founder.keeps === false, show(r));
finish(plat.cardId, 40);
r = await call(T.owner, 'POST', `/member-cards/${black.cardId}/extend`, { days: 10, reason: 'Shop was closed' });
check('The owner can still give days', r.status === 200, show(r));

// ─── Cancelling, reports, the last card ──────────────────────────────────────
const undo = await sellNew(5007, 'gold', { registrationNumber: `AP39FJ${rand(4)}`, vehicleTypeId: HATCH }, 419900);
const before = (await offersNow()).founder.left;
r = await call(T.owner, 'POST', `/jobs/${undo.r.body?.job?.id}/void`, { reason: 'Sold by mistake' });
c = await cardOf(undo.cardId);
check('A cancelled first sale frees the place', r.status === 200 && c.state === 'new' && c.name === 'Founder' && c.founder.keeps && (await offersNow()).founder.left === before + 1, JSON.stringify(c));
r = await call(T.owner, 'GET', '/member-cards/report?range=today');
const standing = d1Rows(`SELECT SUM(founder) AS f, SUM(1 - founder) AS u, SUM(CASE WHEN founder = 1 THEN price END) AS paid FROM shop_plan_orders WHERE shop_id = '${A}' AND status != 'void'`)[0];
check('The report counts founder cards apart from the usual ones', r.body?.founder?.count === standing.f && r.body.founder.paid === standing.paid && r.body.founder.total === 50 && r.body.sold.reduce((n, s) => n + s.count, 0) === standing.u && r.body.unsold.find((u) => u.tier === 'gold').count === 1, show(r));
check('…and lists nobody whose place is lost', !r.body.endingSoon.some((e) => e.label === 'MW 5003'), JSON.stringify(r.body?.endingSoon));
d1Run(`UPDATE member_cards SET status = 'blocked' WHERE shop_id = '${A}' AND founder_no IS NOT NULL AND status = 'new';`);
check('When none is left the offer says so', (await offersNow()).founder.left === 0);

graph.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
