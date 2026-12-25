// Membership cards, end to end: finding one by QR or number, selling it for the biggest car,
// washes by several cars (one per car per day), credit for smaller cars and spending it on the next
// card, a bigger car (pay now, or each visit), the 4-car and 2-change limits, lost cards, giving a
// card away, more days, cancelling every kind of bill, the public page, and the owner's report.
// A stand-in Graph API on :8798 records the WhatsApp messages, so nothing is really sent.
// Run the API with:
//   npx wrangler dev --var DEV_MODE:true --var WHATSAPP_API_BASE:http://127.0.0.1:8798 \
//     --var WHATSAPP_API_TOKEN:standin --var WHATSAPP_PHONE_NUMBER_ID:standin-phone --var WHATSAPP_OTP_BYPASS:true
//   cd apps/api && npm run test:member-cards
import { createServer } from 'node:http';
import { API, apiFetch, d1Rows, d1Run, signIn as signInWith } from './lib/target.mjs';
import { cardsSql, plansSql } from './lib/member-cards.mjs';

const PIN = '258025';
let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `\n      ${detail}` : ''}`);
}
const show = (r) => `${r.status} ${JSON.stringify(r.body).slice(0, 600)}`;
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

// ─── Stand-in for WhatsApp ───────────────────────────────────────────────────
const sent = [];
/** Templates "Meta hasn't approved": refused. */
const unapproved = new Set();
const graph = createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (!/json/.test(req.headers['content-type'] ?? '')) return res.end(JSON.stringify({ id: `media_${sent.length}` }));
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (body.template) {
      if (unapproved.has(body.template.name)) {
        res.statusCode = 404;
        return res.end(JSON.stringify({ error: { message: 'Template name does not exist', code: 132001 } }));
      }
      sent.push({ to: body.to, name: body.template.name, params: body.template.components.find((c) => c.type === 'body')?.parameters.map((p) => p.text) ?? [] });
    }
    res.end(JSON.stringify({ messages: [{ id: `wamid.${sent.length}_${Math.random()}` }] }));
  });
}).listen(8798);

const run = Date.now().toString(36);
const rand = (n) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, '0');
const pid = (p) => `${p}_${run}_${rand(6)}`;
const BIZ = `biz_mc_${run}`;
const A = `shop_mca_${run}`;
const B = `shop_mcb_${run}`;
const people = { owner: `95${rand(8)}`, manager: `95${rand(8)}`, staff: `95${rand(8)}`, other: `95${rand(8)}` };
d1Run(
  `INSERT INTO businesses (id, name) VALUES ('${BIZ}', 'Card Co');` +
    `INSERT INTO shops (id, code, name, business_id, latitude, longitude) VALUES ('${A}', '${rand(6)}', 'Card Hub', '${BIZ}', 15.5, 80.05), ('${B}', '${rand(6)}', 'Card Town', '${BIZ}', 15.6, 80.05);` +
    `INSERT INTO users (id, shop_id, name, phone, role) VALUES ('u_mco_${run}', '${A}', 'Owner', '${people.owner}', 'owner'), ('u_mcm_${run}', '${A}', 'Manager', '${people.manager}', 'manager'),
       ('u_mcs_${run}', '${A}', 'Staff', '${people.staff}', 'staff'), ('u_mcb_${run}', '${B}', 'Other', '${people.other}', 'owner');` +
    `INSERT INTO business_admins (business_id, phone) VALUES ('${BIZ}', '${people.owner}');`,
);
const T = {};
for (const [k, phone] of Object.entries(people)) T[k] = (await signInWith(phone, PIN)).body?.token;
check('Owner, manager, staff and another branch sign in', Object.values(T).every(Boolean), JSON.stringify(Object.keys(T).filter((k) => !T[k])));
if (!Object.values(T).every(Boolean)) process.exit(1);

const cat = (await call(T.owner, 'GET', '/business/catalog')).body;
const car = cat.classes.find((c) => c.key === 'car');
const size = Object.fromEntries(car.sizes.map((z) => [z.key, z.id]));
const book = cat.priceBooks.find((b) => b.isDefault).id;
const svcId = {};
const COUNTER = { 'Express Wash': [299, 349, 419], 'Basic Wash': [499, 599, 799], 'Premium Wash': [899, 1099, 1399] };
for (const name of Object.keys(COUNTER)) {
  svcId[name] = (await call(T.owner, 'POST', '/business/services', { name, classIds: [car.id], places: { shop: true, community: false, doorstep: false } })).body?.id;
}
await call(T.owner, 'PUT', '/business/prices', {
  priceBookId: book,
  entries: Object.entries(COUNTER).flatMap(([name, p]) => ['S', 'M', 'L'].map((z, i) => ({ serviceId: svcId[name], sizeId: size[z], price: p[i] * 100 }))),
});
for (const shop of [A, B]) await call(T.owner, 'PUT', `/business/branches/${shop}/menu`, { serviceIds: Object.values(svcId) });
d1Run(plansSql({ business: BIZ, hideOthers: true }));

// Twelve of each colour, with codes only this run has.
const CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const code = () => Array.from({ length: 6 }, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join('');
const cards = ['blue', 'gold', 'black', 'platinum'].flatMap((tier, i) => Array.from({ length: 12 }, (_, n) => ({ tier, number: (i + 1) * 1000 + n + 1, code: code() })));
d1Run(cardsSql(A, cards));
d1Run(cardsSql(A, cards));
check('48 cards load, and loading them again adds none', d1Rows(`SELECT COUNT(*) AS n FROM member_cards WHERE shop_id = '${A}'`)[0].n === 48);
const codeOf = (number) => cards.find((c) => c.number === number).code;

d1Run(`INSERT INTO vehicle_types (id, shop_id, name, category, sort_order) VALUES ('vt_mcb_${run}', '${A}', 'Test bike', 'bike', 99);`);
const vt = Object.fromEntries((await call(T.owner, 'GET', '/services/vehicle-types')).body.map((v) => [v.name, v.id]));
const menu = Object.fromEntries((await call(T.owner, 'GET', '/services')).body.map((s) => [s.name, s.id]));
const HATCH = vt.Hatchback, SEDAN = vt.Sedan, SEVEN = vt['MUV / 7-seater'] ?? vt.SUV;
check('The shop has a hatchback, a sedan and a 7-seater', !!HATCH && !!SEDAN && !!SEVEN, JSON.stringify(Object.keys(vt)));

// ─── Finding and pricing ─────────────────────────────────────────────────────
let r = await call(T.staff, 'GET', '/member-cards/offers');
const prices = Object.fromEntries((r.body?.offers ?? []).map((o) => [o.tier, o.prices.map((p) => p.price / 100).join('/')]));
check('The four cards have the printed prices', prices.blue === '2099/2499/3199' && prices.gold === '4199/4999/6449' && prices.black === '4999/5999/7999' && prices.platinum === '8999/10999/13999', JSON.stringify(prices));
check('…and the printed washes', JSON.stringify((r.body?.offers ?? []).map((o) => o.washes.map((w) => `${w.count} ${w.name}`).join('+'))) === JSON.stringify(['3 Express Wash+3 Basic Wash', '6 Express Wash+6 Basic Wash', '11 Basic Wash+1 Express Wash', '12 Premium Wash']), show(r));
r = await call(T.staff, 'GET', `/shop-plans/for-sale?vehicleTypeId=${HATCH}`);
check('Card plans aren’t sold as ordinary plans, and the old ones are hidden', r.body?.plans?.length === 0, show(r));

const find = async (ref, token = T.staff) => call(token, 'GET', `/member-cards/find?ref=${encodeURIComponent(ref)}`);
const byQr = (await find(`https://manawashmanager.com/c/${codeOf(2001)}`)).body?.cardId;
check('A card is found by its QR and by its number', !!byQr && byQr === (await find('MW 2001')).body?.cardId && byQr === (await find('2001')).body?.cardId);
check('Another QR code, or a number we never printed, isn’t', (await find('https://example.com/c/ABC234')).status === 404 && (await find('MW 9999')).status === 404);
check('Another branch can’t find it', (await find('MW 2001', T.other)).status === 404);
const id = async (number) => (await find(String(number))).body?.cardId;
const page = async (number) => call(null, 'GET', `/c/${codeOf(number)}`);
r = await page(2001);
check('Its page says it isn’t in use yet', r.status === 200 && r.body?.state === 'new' && r.body?.label === 'MW 2001', show(r));

// ─── Selling ─────────────────────────────────────────────────────────────────
const ravi = { phone: `98${rand(8)}`, name: 'Ravi Kumar' };
const P = { seven: `AP39CA${rand(4)}`, hatch: `AP39CB${rand(4)}`, sedan: `AP39CC${rand(4)}` };
const c7 = { registrationNumber: P.seven, vehicleTypeId: SEVEN };
const cH = { registrationNumber: P.hatch, vehicleTypeId: HATCH };
const cS = { registrationNumber: P.sedan, vehicleTypeId: SEDAN };
const G1 = await id(2001);
r = await call(T.staff, 'POST', `/member-cards/${G1}/quote`, { phone: ravi.phone, cars: [cH, c7] });
check('The biggest car sets the price', r.body?.price === 644900 && r.body?.pay === 644900 && r.body?.size === 'L' && r.body?.credit === 0, show(r));
r = await call(T.staff, 'POST', `/member-cards/${G1}/quote`, { cars: [{ registrationNumber: 'AP39BK0001', vehicleTypeId: `vt_mcb_${run}` }] });
check('A bike can’t have a card', r.status === 409 && /cars only/.test(r.body?.message), show(r));
const sale1 = pid('sale');
const sell = (cardId, saleId, customer, list, expectPay, token = T.staff) =>
  call(token, 'POST', `/member-cards/${cardId}/sell`, { id: saleId, customer, cars: list, expectPay, paymentMethod: 'upi' });
r = await sell(G1, sale1, ravi, [cH, c7], 600000);
check('A price that isn’t today’s sells nothing', r.status === 409 && d1Rows(`SELECT status FROM member_cards WHERE id = '${G1}'`)[0].status === 'new', show(r));
r = await sell(G1, sale1, ravi, [cH, c7], 644900);
check('Any staff member sells the card: a paid bill, two cars on it', r.status === 201 && r.body?.job?.status === 'paid' && r.body?.job?.total === 644900 && r.body?.card?.plan?.cars?.length === 2 && r.body?.card?.state === 'running', show(r));
const O1 = r.body?.card?.plan?.orderId;
r = await sell(G1, sale1, ravi, [cH, c7], 644900);
check('…a retry sells it once', r.status === 201 && d1Rows(`SELECT COUNT(*) AS n FROM shop_plan_orders WHERE shop_id = '${A}'`)[0].n === 1 && d1Rows(`SELECT COUNT(*) AS n FROM jobs WHERE shop_id = '${A}'`)[0].n === 1, show(r));
r = await sell(G1, pid('sale'), ravi, [cH], 419900);
check('A card in use can’t be sold again', r.status === 409, show(r));
let msg = sent.find((m) => m.name === 'card_welcome');
check('WhatsApp: the card’s number, washes, cars and page, once', msg?.params[3] === 'MW 2001' && msg?.params[4] === '6 Express, 6 Basic' && msg?.params[7].endsWith(codeOf(2001)) && sent.filter((m) => m.name === 'card_welcome').length === 1, JSON.stringify(msg));
r = await call(T.owner, 'GET', '/jobs/stats?range=today');
check('Reports: money in, one plan sold, no car washed', r.body?.revenue === 644900 && r.body?.shopPlansSold === 1 && r.body?.carsWashed === 0, show(r));
const both = await Promise.all([1, 2].map(() => sell('' + G1, pid('sale'), ravi, [cH], 419900)));
check('Nothing changes when two phones try at once', both.every((x) => x.status === 409));
const G2 = await id(2002);
const race = await Promise.all([0, 1].map((i) => sell(G2, pid('sale'), { phone: `97${rand(8)}`, name: `Racer ${i}` }, [{ registrationNumber: `AP39RC${rand(4)}`, vehicleTypeId: HATCH }], 419900)));
check('One new card sold on two phones at once goes to one customer', race.filter((x) => x.status === 201).length === 1 && d1Rows(`SELECT COUNT(*) AS n FROM shop_plan_orders WHERE shop_id = '${A}' AND status = 'active'`)[0].n === 2, race.map(show).join('\n'));

// ─── Washing ─────────────────────────────────────────────────────────────────
const plansOf = async (reg) => (await call(T.staff, 'GET', `/shop-plans/vehicle?registrationNumber=${reg}`)).body?.plans ?? [];
const wash = async (reg, typeId, service, extra = {}) => {
  const plan = (await plansOf(reg))[0];
  const option = plan?.options.find((o) => o.name === (extra.pays ?? service));
  return call(T.staff, 'POST', '/jobs/start', {
    id: pid('job'), customer: extra.customer ?? ravi, registrationNumber: reg, vehicleTypeId: typeId,
    services: [{ serviceId: menu[service], quantity: 1 }], shopPlanId: extra.orderId ?? plan?.orderId, shopPlanWash: option?.key,
  });
};
let plan = (await plansOf(P.hatch))[0];
check('New Wash shows the card on the hatchback, with the credit each wash saves', plan?.card?.label === 'MW 2001' && plan?.card?.holder?.name === 'Ravi Kumar' && plan.options.find((o) => o.name === 'Basic Wash')?.credit === 26000 && plan.options.find((o) => o.name === 'Express Wash')?.credit === 10000, JSON.stringify(plan));
r = await wash(P.hatch, HATCH, 'Basic Wash');
const hatchWash = r.body?.id;
check('A hatchback’s Basic on the 7-seater card: free, ₹260 credit', r.status === 201 && r.body?.total === 0 && /Card wash · MW 2001 · Basic Wash · 11 left · ₹260 credit saved/.test(r.body?.discountReason ?? ''), show(r));
msg = sent.find((m) => m.name === 'card_wash_credit');
check('…and WhatsApp tells the holder the credit', msg?.to === `91${ravi.phone}` && msg?.params[6] === '₹260' && msg?.params[7] === '₹260' && msg?.params[4] === '6 Express, 5 Basic', JSON.stringify(msg));
r = await wash(P.hatch, HATCH, 'Express Wash');
check('The same car again today is refused', r.status === 409 && /already had a wash on this card today/.test(r.body?.message ?? ''), show(r));
r = await wash(P.seven, SEVEN, 'Basic Wash');
check('Another family car the same day is fine, and the card’s own size saves no credit', r.status === 201 && r.body?.total === 0 && !/credit/.test(r.body?.discountReason), show(r));
r = await wash(P.sedan, SEDAN, 'Basic Wash', { orderId: O1 });
check('A car that isn’t on the card can’t use it', r.status === 409, show(r));
let view = (await call(T.staff, 'GET', `/member-cards/${G1}`)).body.card;
check('The card shows 10 of 12 left, ₹260 credit and both visits', view.plan.washesUsed === 2 && view.credit.total === 26000 && view.plan.uses.length === 2, JSON.stringify(view.plan));
r = await call(T.owner, 'POST', `/jobs/${hatchWash}/void`, { reason: 'Wrong car entered' });
view = (await call(T.staff, 'GET', `/member-cards/${G1}`)).body.card;
check('Cancelling a wash gives it back and takes the credit away', r.status === 200 && view.plan.washesUsed === 1 && view.credit.total === 0, JSON.stringify(view.credit));
const twice = await Promise.all([wash(P.hatch, HATCH, 'Basic Wash'), wash(P.hatch, HATCH, 'Basic Wash')]);
check('Two phones washing one car at once use one wash', twice.filter((x) => x.status === 201).length === 1 && d1Rows(`SELECT washes_used AS n FROM shop_plan_orders WHERE id = '${O1}'`)[0].n === 2, twice.map(show).join('\n'));

// ─── Changing cars ───────────────────────────────────────────────────────────
r = await call(T.staff, 'POST', `/member-cards/${G1}/cars`, { car: cS });
check('Staff can’t add a car', r.status === 403, show(r));
r = await call(T.manager, 'POST', `/member-cards/${G1}/cars/quote`, cS);
check('The manager sees a smaller car is free and what it saves', r.body?.bigger === false && r.body?.upgradePrice === 0 && r.body?.credits?.map((c) => c.amount).join() === '6000,17000', show(r));
r = await call(T.manager, 'POST', `/member-cards/${G1}/cars`, { car: cS });
check('…and adds it', r.status === 200 && r.body?.card?.plan?.cars?.length === 3, show(r));
const spare = (i) => ({ registrationNumber: `AP39SP${i}${rand(3)}`, vehicleTypeId: HATCH });
r = await call(T.manager, 'POST', `/member-cards/${G1}/cars`, { car: spare(1) });
const spareCar = r.body?.card?.plan?.cars?.at(-1);
r = await call(T.manager, 'POST', `/member-cards/${G1}/cars`, { car: spare(2) });
check('A fifth car is refused', r.status === 409 && /4 cars/.test(r.body?.message), show(r));
r = await call(T.manager, 'DELETE', `/member-cards/${G1}/cars/${spareCar?.vehicleId}`);
check('Taking off a car that never used the card isn’t a change', r.status === 200 && r.body?.card?.plan?.carChangesLeft === 2, show(r));
const V = Object.fromEntries((await call(T.staff, 'GET', `/member-cards/${G1}`)).body.card.plan.cars.map((c) => [c.registrationNumber, c.vehicleId]));
r = await call(T.manager, 'DELETE', `/member-cards/${G1}/cars/${V[P.hatch]}`);
check('Taking off one that did is', r.body?.card?.plan?.carChangesLeft === 1, show(r));
check('…and it can’t use the card any more', (await plansOf(P.hatch)).length === 0);
await call(T.manager, 'POST', `/member-cards/${G1}/cars`, { car: cH });
r = await call(T.manager, 'DELETE', `/member-cards/${G1}/cars/${V[P.seven]}`);
await call(T.manager, 'POST', `/member-cards/${G1}/cars`, { car: c7 });
r = await call(T.manager, 'DELETE', `/member-cards/${G1}/cars/${V[P.hatch]}`);
check('After two changes the manager must ask the owner', r.status === 409 && /owner/.test(r.body?.message), show(r));
r = await call(T.manager, 'POST', `/member-cards/${await id(1001)}/quote`, { phone: `96${rand(8)}`, cars: [c7] });
check('Someone else’s new card can’t take a car that’s on this one', !!r.body?.cars?.[0]?.problem, show(r));

// ─── A bigger car on a smaller card ──────────────────────────────────────────
const sita = { phone: `98${rand(8)}`, name: 'Sita' };
const sedanCar = { registrationNumber: `AP39SD${rand(4)}`, vehicleTypeId: SEDAN };
const bigCar = { registrationNumber: `AP39BG${rand(4)}`, vehicleTypeId: SEVEN };
const G3 = await id(2003);
await sell(G3, pid('sale'), sita, [sedanCar], 499900);
const O3 = d1Rows(`SELECT order_id AS o FROM member_cards WHERE id = '${G3}'`)[0].o;
d1Run(`UPDATE shop_plan_order_washes SET washes_used = 2 WHERE order_id = '${O3}'; UPDATE shop_plan_orders SET washes_used = 4, upgrades_used = 2 WHERE id = '${O3}';`);
r = await call(T.manager, 'POST', `/member-cards/${G3}/cars/quote`, bigCar);
check('A 7-seater on a sedan card with 4 + 4 left: ₹920 now, or ₹70 / ₹200 a visit', r.body?.upgradePrice === 92000 && r.body?.eachVisit?.map((e) => e.extra).join() === '7000,20000', show(r));
await call(T.manager, 'POST', `/member-cards/${G3}/cars`, { car: bigCar });
r = await wash(bigCar.registrationNumber, SEVEN, 'Basic Wash', { customer: sita });
check('Paying each visit: the 7-seater’s Basic costs the ₹200 difference', r.status === 201 && r.body?.total === 20000 && /towards a bigger car/.test(r.body?.discountReason), show(r));
await call(T.owner, 'POST', `/jobs/${r.body?.id}/void`, { reason: 'Test of the difference' });
const fee = pid('fee');
const up = { car: bigCar, upgrade: { id: fee, expectPay: 92000, paymentMethod: 'cash' } };
r = await call(T.manager, 'POST', `/member-cards/${G3}/cars`, up);
check('Paying now moves the card up', r.status === 200 && r.body?.card?.plan?.size === 'L' && !r.body?.card?.plan?.cars.some((c) => c.bigger), show(r));
r = await call(T.manager, 'POST', `/member-cards/${G3}/cars`, up);
check('…once, on its own paid bill that isn’t a plan sold', r.status === 200 && d1Rows(`SELECT COUNT(*) AS n, SUM(total) AS t FROM jobs WHERE id = '${fee}' AND status = 'paid'`)[0].t === 92000 && (await call(T.owner, 'GET', '/jobs/stats?range=today')).body?.shopPlansSold === 3, show(r));
r = await call(T.owner, 'POST', `/jobs/${d1Rows(`SELECT sale_job_id AS j FROM shop_plan_orders WHERE id = '${O3}'`)[0].j}/void`, { reason: 'Trying to cancel' });
check('The sale can’t be cancelled while washes are used', r.status === 409, show(r));
r = await call(T.owner, 'POST', `/jobs/${fee}/void`, { reason: 'Customer changed mind' });
view = (await call(T.staff, 'GET', `/member-cards/${G3}`)).body.card;
check('Cancelling that bill puts the card back to a sedan card', r.status === 200 && view.plan.size === 'M' && view.plan.cars.find((c) => c.registrationNumber === bigCar.registrationNumber)?.bigger === true, show(r));

// ─── Credit on the next card ─────────────────────────────────────────────────
view = (await call(T.staff, 'GET', `/member-cards/${G1}`)).body.card;
check('Ravi has ₹260 credit from the hatchback', view.credit.total === 26000, JSON.stringify(view.credit));
const B1 = await id(1001);
r = await call(T.staff, 'POST', `/member-cards/${B1}/quote`, { phone: ravi.phone, cars: [cH] });
check('It comes off the next card by itself: ₹2,099 − ₹260', r.body?.pay === 183900 && r.body?.credit === 26000 && !r.body?.cars?.[0]?.problem, show(r));
const saleB = pid('sale');
r = await sell(B1, saleB, ravi, [cH], 183900);
check('…on the bill as a discount', r.status === 201 && r.body?.job?.subtotal === 209900 && r.body?.job?.discount === 26000 && r.body?.job?.total === 183900 && r.body?.card?.credit?.total === 0, show(r));
r = await call(T.owner, 'POST', `/jobs/${saleB}/void`, { reason: 'Sold by mistake' });
view = (await call(T.staff, 'GET', `/member-cards/${B1}`)).body.card;
const back = (await call(T.staff, 'GET', `/member-cards/${G1}`)).body.card;
check('Cancelling an unused card gives the credit back and frees the card', r.status === 200 && view.state === 'new' && back.credit.total === 26000, JSON.stringify([view.state, back.credit]));
const saleB2 = pid('sale');
r = await sell(B1, saleB2, ravi, [cH], 183900);
check('…so it can be sold again', r.status === 201, show(r));
d1Run(`UPDATE shop_plan_orders SET ends_on = '2026-01-10' WHERE id = '${O1}'; UPDATE card_credits SET spent = 0 WHERE order_id = '${O1}'; DELETE FROM card_credit_spends WHERE shop_id = '${A}';`);
r = await call(T.staff, 'POST', `/member-cards/${await id(1002)}/quote`, { phone: ravi.phone, cars: [cH] });
check('Credit more than 3 months past its card is gone', r.body?.credit === 0, show(r));
r = await call(T.staff, 'GET', `/member-cards/${G1}`);
check('A card past its last week says ended', r.body?.card?.state === 'ended', show(r));
r = await wash(P.seven, SEVEN, 'Express Wash', { orderId: O1 });
check('…and pays for nothing', r.status === 409, show(r));
r = await call(T.owner, 'POST', `/member-cards/${G1}/extend`, { days: 30, reason: 'Was out of town' });
check('The owner can give an ended card more days', r.status === 200 && r.body?.card?.state === 'running', show(r));
check('…the manager can’t', (await call(T.manager, 'POST', `/member-cards/${G1}/extend`, { days: 30, reason: 'Was out of town' })).status === 403);

// ─── Other washes ────────────────────────────────────────────────────────────
const raju = { phone: `98${rand(8)}`, name: 'Raju' };
const own = { registrationNumber: `AP39RJ${rand(4)}`, vehicleTypeId: HATCH };
const K1 = await id(3001);
r = await sell(K1, pid('sale'), raju, [own], 499900);
check('Basic 12 holds 11 Basic and 1 Express', r.body?.card?.plan?.washes?.map((w) => w.left).join() === '11,1', show(r));
r = await wash(own.registrationNumber, HATCH, 'Premium Wash', { customer: raju, pays: 'Basic Wash' });
check('A better wash: the card pays its Basic, the customer the rest', r.status === 201 && r.body?.total === 40000, show(r));
const lata = { phone: `98${rand(8)}`, name: 'Lata' };
r = await sell(await id(4001), pid('sale'), lata, [{ registrationNumber: `AP39LT${rand(4)}`, vehicleTypeId: SEDAN }], 1099900);
check('Premium 12 holds 12 Premium', r.status === 201 && r.body?.card?.plan?.washes?.length === 1 && r.body?.card?.plan?.washesTotal === 12, show(r));

// ─── Lost cards, family, public page ─────────────────────────────────────────
r = await call(T.manager, 'POST', `/member-cards/${K1}/block`, { reason: 'Customer lost it' });
check('A lost card is blocked', r.body?.card?.state === 'blocked', show(r));
r = await page(3001);
check('…and its page says nothing about the washes', r.body?.state === 'blocked' && r.body?.washes?.length === 0 && r.body?.endsOn === null, show(r));
r = await call(T.manager, 'POST', `/member-cards/${K1}/replace`, { newCard: 'MW 2005', charge: { id: pid('fee'), paymentMethod: 'cash' } });
check('A different colour can’t replace it', r.status === 409 && /Black/.test(r.body?.message), show(r));
const rep = pid('fee');
r = await call(T.manager, 'POST', `/member-cards/${K1}/replace`, { newCard: 'MW 3002', charge: { id: rep, paymentMethod: 'cash' } });
check('A new black card takes over its washes, for ₹100', r.status === 200 && r.body?.card?.label === 'MW 3002' && r.body?.card?.plan?.washesUsed === 1 && d1Rows(`SELECT total FROM jobs WHERE id = '${rep}'`)[0]?.total === 10000, show(r));
r = await call(T.manager, 'POST', `/member-cards/${K1}/unblock`);
check('The old one can’t come back', r.status === 409, show(r));
const K2 = await id(3002);
r = await call(T.owner, 'POST', `/member-cards/${K2}/transfer`, { phone: `98${rand(8)}`, name: 'Raju’s brother' });
check('The owner gives it to a family member', r.body?.card?.plan?.customer?.name === 'Raju’s brother' && r.body?.card?.plan?.transferred === true, show(r));
const givenPlan = r.body?.card?.plan;
const oldCars = givenPlan?.cars ?? [];
check('…with its washes, and the old cars marked as someone else’s', givenPlan?.washesUsed === 1 && oldCars.length > 0 && oldCars.every((c) => c.ownerName), show(r));
for (const c of oldCars) r = await call(T.owner, 'DELETE', `/member-cards/${K2}/cars/${c.vehicleId}`);
check('The old cars come off, even past the 2 changes for the owner', r.status === 200 && r.body?.card?.plan?.cars.length === 0 && r.body?.card?.plan?.washesUsed === 1, show(r));
r = await call(T.manager, 'POST', `/member-cards/${K2}/transfer`, { phone: `98${rand(8)}`, name: 'A friend' });
check('A manager can’t give a card away', r.status === 403, show(r));
r = await call(T.owner, 'POST', `/member-cards/${K2}/transfer`, { phone: `98${rand(8)}`, name: 'A friend' });
check('…only once', r.status === 409, show(r));
r = await page(3002);
check('The public page: washes left and last day, never a name, number or car', r.body?.washesLeft === 11 && !!r.body?.endsOn && !JSON.stringify(r.body).includes('Raju') && !JSON.stringify(r.body).includes(own.registrationNumber), show(r));
check('A made-up code finds nothing', (await call(null, 'GET', '/c/ZZZZZZ')).status === 404 && (await call(null, 'GET', '/c/nope')).status === 404);
check('Everything else needs a sign-in', (await call(null, 'GET', `/member-cards/${K2}`)).status === 401 && (await call(T.other, 'GET', `/member-cards/${K2}`)).status === 404);

// ─── Until Meta approves the new words ───────────────────────────────────────
unapproved.add('card_wash_credit');
sent.length = 0;
d1Run(`UPDATE shop_plan_uses SET day = '2026-01-01' WHERE order_id = '${O1}'`);
await wash(P.sedan, SEDAN, 'Express Wash', { orderId: O1 });
check('An unapproved credit message falls back to the usual one', sent.some((m) => m.name === 'plan_wash') && !sent.some((m) => m.name === 'card_wash_credit'), JSON.stringify(sent));

// ─── Searching and the report ────────────────────────────────────────────────
const search = async (q) => ((await call(T.staff, 'GET', `/member-cards/search?q=${encodeURIComponent(q)}`)).body?.cards ?? []).map((c) => c.label);
check('Search finds a card by number, phone, name and car', [ravi.phone, 'ravi', P.sedan.slice(-4), 'MW 2001'].every(Boolean) && (await search(ravi.phone)).includes('MW 2001') && (await search('ravi')).includes('MW 2001') && (await search(P.sedan)).includes('MW 2001') && (await search('2001')).join() === 'MW 2001', JSON.stringify([await search(ravi.phone), await search(P.sedan), await search('2001')]));
r = await call(T.owner, 'GET', '/member-cards/report?range=today');
const soldTotal = r.body?.sold?.reduce((n, s) => n + s.count, 0);
check('The owner’s report: cards sold, fees, washes and credit owed, cards left', r.status === 200 && soldTotal === 6 && r.body?.fees?.find((f) => f.kind === 'replacement')?.paid === 10000 && r.body?.fees?.find((f) => f.kind === 'upgrade')?.count === 0 && r.body?.washesOwed?.length === 3 && r.body?.moneyForWashesOwed > 0 && r.body?.unsold?.find((u) => u.tier === 'platinum')?.count === 11, show(r));
check('…is for the owner only', (await call(T.manager, 'GET', '/member-cards/report?range=today')).status === 403);
r = await call(T.owner, 'POST', '/member-cards/extend-all', { days: 5, reason: 'Shop was shut for the flood' });
check('A shut shop: every running card gets the days', r.status === 200 && r.body?.cards === 6, show(r));

// ─── A finished card filled again ────────────────────────────────────────────
const O4 = d1Rows(`SELECT order_id AS o FROM member_cards WHERE shop_id = '${A}' AND number = 4001`)[0].o;
d1Run(`UPDATE shop_plan_order_washes SET washes_used = washes_total WHERE order_id = '${O4}'; UPDATE shop_plan_orders SET washes_used = washes_total, status = 'ended' WHERE id = '${O4}';`);
const P1 = await id(4001);
r = await call(T.staff, 'POST', `/member-cards/${P1}/quote`, { phone: `98${rand(8)}`, cars: [{ registrationNumber: `AP39ST${rand(4)}`, vehicleTypeId: HATCH }] });
check('A finished card for someone else is stopped at the price, not at payment', r.status === 409 && /belongs to another customer/.test(r.body?.message), show(r));
const again = d1Rows(`SELECT v.registration_number AS reg FROM card_vehicles c JOIN vehicles v ON v.id = c.vehicle_id WHERE c.order_id = '${O4}'`)[0].reg;
r = await sell(P1, pid('sale'), { phone: `98${rand(8)}`, name: 'Stranger' }, [{ registrationNumber: `AP39ST${rand(4)}`, vehicleTypeId: HATCH }], 899900);
check('A finished card can’t be filled for someone else', r.status === 409, show(r));
r = await sell(P1, pid('sale'), lata, [{ registrationNumber: again, vehicleTypeId: SEDAN }], 1099900);
check('…but its own customer renews on it', r.status === 201 && r.body?.card?.plan?.washesUsed === 0 && r.body?.card?.state === 'running', show(r));

// ─── Every way a card is sold ────────────────────────────────────────────────
const count = (table, where) => d1Rows(`SELECT COUNT(*) AS n FROM ${table} WHERE shop_id = '${A}' AND ${where}`)[0].n;
const custOf = (phone) => d1Rows(`SELECT id, name, phone FROM customers WHERE shop_id = '${A}' AND phone = '${phone}'`)[0];
const carOf = (reg) => d1Rows(`SELECT customer_id AS customer, vehicle_type_id AS type FROM vehicles WHERE shop_id = '${A}' AND registration_number = '${reg}'`)[0];
const quoteFor = (cardId, body, token = T.staff) => call(token, 'POST', `/member-cards/${cardId}/quote`, body);
const sellAs = (cardId, body, token = T.staff) => call(token, 'POST', `/member-cards/${cardId}/sell`, { id: pid('sale'), paymentMethod: 'cash', ...body });
const plate = (p) => `AP39${p}${rand(4)}`;
const start = (customer, registrationNumber, vehicleTypeId, service, extra = {}) =>
  call(T.staff, 'POST', '/jobs/start', { id: pid('job'), customer, registrationNumber, vehicleTypeId, services: [{ serviceId: menu[service], quantity: 1 }], ...extra });

const uma = { phone: `96${rand(8)}`, name: 'Uma Devi' };
const U = { hatch: plate('UH'), sedan: plate('US'), seven: plate('UL') };
await start(uma, U.hatch, HATCH, 'Basic Wash', { discount: 1000, discountReason: 'Old customer' });
const umaSedanJob = (await start(uma, U.sedan, SEDAN, 'Premium Wash')).body;
r = await call(T.staff, 'GET', `/member-cards/buyer?phone=${uma.phone}`);
const umaId = r.body?.buyer?.customer?.id;
check('A regular’s number brings their name and cars, nothing running', r.status === 200 && r.body.buyer.customer.name === 'Uma Devi' && r.body.buyer.cars.length === 2 && r.body.buyer.running.length === 0, show(r));
check('…picked by their id works the same', (await call(T.staff, 'GET', `/member-cards/buyer?customerId=${umaId}`)).body?.buyer?.cars?.length === 2);
check('…and an unknown number is a new customer', (await call(T.staff, 'GET', '/member-cards/buyer?phone=9000000001')).body?.buyer === null);
check('Another branch sees nobody', (await call(T.other, 'GET', `/member-cards/buyer?phone=${uma.phone}`)).body?.buyer === null);

// Nothing is saved unless the card is really sold.
const S1 = await id(1003);
const ghost = { phone: `96${rand(8)}`, name: 'Ghost' };
const ghostCar = plate('GH');
r = await sellAs(S1, { customer: ghost, cars: [{ registrationNumber: ghostCar, vehicleTypeId: HATCH }], expectPay: 100 });
check('A sale that fails leaves no customer and no car behind', r.status === 409 && !custOf(ghost.phone) && !carOf(ghostCar), show(r));
r = await sellAs(S1, { customer: { ...uma, name: 'Other Name' }, cars: [{ registrationNumber: P.sedan, vehicleTypeId: SEDAN }], expectPay: 249900 });
check('…and a car on someone’s card stops it before the name changes', r.status === 409 && /already on card/.test(r.body?.message) && custOf(uma.phone).name === 'Uma Devi', show(r));
r = await quoteFor(S1, { customerId: umaId, cars: [{ registrationNumber: P.sedan, vehicleTypeId: SEDAN }] });
check('…the price says which card, so it can be opened', !!r.body?.cars?.[0]?.onCard?.cardId && /^MW /.test(r.body.cars[0].onCard.label), show(r));

// A saved car's size.
r = await quoteFor(S1, { customerId: umaId, cars: [{ registrationNumber: U.sedan, vehicleTypeId: HATCH }] });
check('A saved car keeps its size, whatever is sent', r.body?.size === 'M' && r.body?.price === 249900, show(r));
r = await quoteFor(S1, { customerId: umaId, cars: [{ registrationNumber: U.sedan, vehicleTypeId: HATCH, fixSize: true }] });
check('Staff can’t make a saved car smaller', /Only the owner or manager/.test(r.body?.cars?.[0]?.problem ?? ''), show(r));
r = await sellAs(S1, { customer: uma, cars: [{ registrationNumber: U.sedan, vehicleTypeId: HATCH, fixSize: true }], expectPay: 209900 });
check('…not by selling either', r.status === 409 && carOf(U.sedan).type === SEDAN, show(r));
r = await quoteFor(S1, { customerId: umaId, cars: [{ registrationNumber: U.sedan, vehicleTypeId: HATCH, fixSize: true }] }, T.manager);
check('…a manager can', r.body?.price === 209900 && !r.body.cars[0].problem, show(r));
r = await quoteFor(S1, { customerId: umaId, cars: [{ registrationNumber: U.sedan, vehicleTypeId: SEVEN, fixSize: true }] });
check('…and any staff can make it bigger', r.body?.price === 319900 && !r.body.cars[0].problem, show(r));

// Today's wash, part cash.
r = await quoteFor(S1, { customerId: umaId, cars: [{ registrationNumber: U.hatch, vehicleTypeId: HATCH }, { registrationNumber: U.sedan, vehicleTypeId: SEDAN }] });
check('A Smart card can’t offer for a Premium on the board, nor a discounted wash', r.body?.todayWashes?.length === 0, show(r));
r = await sellAs(S1, { customer: uma, cars: [{ registrationNumber: U.hatch, vehicleTypeId: HATCH }], expectPay: 209900, paymentMethod: 'upi', cashAmount: 209900 });
check('The cash part can’t be the whole bill', r.status === 409 && count('shop_plan_orders', `customer_id = '${umaId}'`) === 0, show(r));
const veda = { phone: `96${rand(8)}`, name: 'Veda' };
const V1 = plate('VA'), V2 = plate('VB');
const vJob = (await start(veda, V1, SEDAN, 'Basic Wash')).body;
const S2 = await id(2005);
r = await quoteFor(S2, { phone: veda.phone, cars: [{ registrationNumber: V1, vehicleTypeId: SEDAN }] });
check('A Basic on the board: the card can pay for it', r.body?.todayWashes?.length === 1 && r.body.todayWashes[0].jobId === vJob.id && r.body.todayWashes[0].total === 59900 && r.body.todayWashes[0].after === 0, show(r));
sent.length = 0;
const vSale = { id: pid('sale'), customer: veda, cars: [{ registrationNumber: V1, vehicleTypeId: SEDAN }, { registrationNumber: V2, vehicleTypeId: HATCH }], expectPay: 499900, paymentMethod: 'upi', cashAmount: 200000, coverJobIds: [vJob.id] };
r = await sellAs(S2, vSale);
const vRow = d1Rows(`SELECT total, discount, status, plan_service_id AS plan FROM jobs WHERE id = '${vJob.id}'`)[0];
check('Sold part cash, part UPI, and the card paid for today’s wash', r.status === 201 && r.body.covered?.[0]?.ok === true && vRow.total === 0 && vRow.discount === 59900 && vRow.status !== 'paid' && !!vRow.plan && r.body.card.plan.washesUsed === 1 && d1Rows(`SELECT cash_amount AS c FROM jobs WHERE id = '${vSale.id}'`)[0].c === 200000, show(r));
check('…WhatsApp says what’s left, once', sent.filter((m) => m.name === 'plan_wash').length === 1, JSON.stringify(sent.map((m) => m.name)));
r = await sellAs(S2, vSale);
check('…a retry charges and uses nothing more', r.status === 201 && r.body.card.plan.washesUsed === 1 && count('shop_plan_orders', `customer_id = '${custOf(veda.phone).id}'`) === 1, show(r));
r = await call(T.owner, 'POST', `/jobs/${vJob.id}/void`, { reason: 'Customer left' });
check('…cancelling that wash gives it back to the card', r.status === 200 && (await call(T.staff, 'GET', `/member-cards/${S2}`)).body.card.plan.washesUsed === 0, show(r));
r = await quoteFor(await id(2006), { phone: veda.phone, cars: [{ registrationNumber: V2, vehicleTypeId: HATCH }] });
check('A second card is allowed, with what’s still on the first', r.status === 200 && r.body.running?.[0]?.label === 'MW 2005' && r.body.running[0].left === 12, show(r));

// A wash started without the card, paid by it later.
const late = (await start(veda, V2, HATCH, 'Express Wash')).body;
r = await call(T.staff, 'GET', `/member-cards/${S2}`);
check('The card shows the unpaid wash it could pay for', r.body.card.plan.cars.find((x) => x.registrationNumber === V2)?.openWash?.jobId === late.id, show(r));
const covers = await Promise.all([1, 2].map(() => call(T.staff, 'POST', `/member-cards/${S2}/cover`, { jobId: late.id })));
check('Used on it from two phones at once: one wash, bill ₹0', covers.some((x) => x.status === 200) && d1Rows(`SELECT total FROM jobs WHERE id = '${late.id}'`)[0].total === 0 && (await call(T.staff, 'GET', `/member-cards/${S2}`)).body.card.plan.washesUsed === 1, covers.map(show).join('\n'));
r = await call(T.staff, 'POST', `/member-cards/${S2}/cover`, { jobId: umaSedanJob.id });
check('…never on a car that isn’t on it', r.status === 409 && /isn’t on this card/.test(r.body?.message), show(r));
const V3 = plate('VC');
await call(T.manager, 'POST', `/member-cards/${S2}/cars`, { car: { registrationNumber: V3, vehicleTypeId: SEDAN } });
const premium = (await start(veda, V3, SEDAN, 'Premium Wash')).body;
r = await call(T.staff, 'POST', `/member-cards/${S2}/cover`, { jobId: premium.id });
check('A better wash: the card pays its dearer wash, the customer the rest', r.status === 200 && r.body.total === 109900 - 59900, show(r));
const V4 = plate('VD');
await call(T.manager, 'POST', `/member-cards/${S2}/cars`, { car: { registrationNumber: V4, vehicleTypeId: SEDAN } });
const paidJob = (await start(veda, V4, SEDAN, 'Basic Wash')).body;
for (const status of ['washing', 'ready']) await call(T.staff, 'PATCH', `/jobs/${paidJob.id}/status`, { status });
d1Run(`UPDATE jobs SET status = 'paid', payment_method = 'cash' WHERE id = '${paidJob.id}'`);
r = await call(T.staff, 'POST', `/member-cards/${S2}/cover`, { jobId: paidJob.id });
check('…and not on a wash already paid', r.status === 409 && /already paid/.test(r.body?.message), show(r));

// Names, numbers and whose car it is.
const S3 = await id(1005);
r = await sellAs(S3, { customer: { id: umaId, phone: uma.phone, name: 'Uma D' }, cars: [{ registrationNumber: U.hatch, vehicleTypeId: HATCH }], expectPay: 209900 });
check('A different name typed doesn’t rename them by itself', r.status === 201 && custOf(uma.phone).name === 'Uma Devi', show(r));
r = await sellAs(await id(1006), { customer: { id: umaId, phone: uma.phone, name: 'Uma Rani', rename: true }, cars: [{ registrationNumber: U.hatch, vehicleTypeId: HATCH }], expectPay: 209900 });
check('…only when asked', r.status === 201 && custOf(uma.phone).name === 'Uma Rani', show(r));
const noPhone = (await call(T.staff, 'POST', '/jobs/start', { id: pid('job'), customer: { name: 'No Number' }, registrationNumber: plate('NN'), vehicleTypeId: HATCH, services: [{ serviceId: menu['Premium Wash'], quantity: 1 }] })).body;
const nnReg = noPhone.vehicle.registrationNumber;
const nnId = carOf(nnReg).customer;
const nnPhone = `96${rand(8)}`;
r = await sellAs(await id(1007), { customer: { id: nnId, phone: uma.phone, name: 'No Number' }, cars: [{ registrationNumber: nnReg, vehicleTypeId: HATCH }], expectPay: 209900 });
check('A number that is someone else’s isn’t put on them', r.status === 409 && /already saved for Uma/.test(r.body?.message), show(r));
r = await sellAs(await id(1007), { customer: { id: nnId, phone: nnPhone, name: 'No Number' }, cars: [{ registrationNumber: nnReg, vehicleTypeId: HATCH }], expectPay: 209900 });
check('A customer saved without a number gets it, and stays one customer', r.status === 201 && custOf(nnPhone)?.id === nnId, show(r));
const omar = { phone: `96${rand(8)}`, name: 'Omar' };
r = await sellAs(await id(1008), { customer: omar, cars: [{ registrationNumber: U.sedan, vehicleTypeId: SEDAN }], expectPay: 249900 });
check('A family member’s car stays theirs', r.status === 201 && carOf(U.sedan).customer === umaId && r.body.card.plan.cars[0].ownerName === 'Uma Rani', show(r));
const pavan = { phone: `96${rand(8)}`, name: 'Pavan' };
r = await call(T.staff, 'POST', `/member-cards/${await id(1009)}/quote`, { phone: pavan.phone, cars: [{ registrationNumber: U.hatch, vehicleTypeId: HATCH, bought: true }] });
check('…and the counter is told which card a bought car comes off', r.status === 200 && /^MW \d+$/.test(r.body?.cars?.[0]?.leaves ?? '') && !r.body.cars[0].problem, show(r));
r = await sellAs(await id(1009), { customer: pavan, cars: [{ registrationNumber: U.hatch, vehicleTypeId: HATCH, bought: true }], expectPay: 209900 });
check('A car he bought becomes his, and comes off the last owner’s cards', r.status === 201 && carOf(U.hatch).customer === custOf(pavan.phone).id && (await call(T.staff, 'GET', `/member-cards/${S3}`)).body.card.plan.cars.length === 0, show(r));
r = await call(T.staff, 'GET', `/member-cards/${S3}`);
check('…and the last owner’s card says so in its history', r.body?.card?.events?.some((e) => e.kind === 'car_removed' && e.note === `${U.hatch} · New owner`), show(r));
r = await call(T.owner, 'GET', `/customers/${custOf(pavan.phone).id}`);
check('Buying a card is money spent, not a wash or a visit', r.status === 200 && r.body.visitCount === 0 && r.body.paidCount === 0 && r.body.lifetimeSpend === 209900, show(r));

// Credit that covers it all.
const wOrder = d1Rows(`SELECT id FROM shop_plan_orders WHERE customer_id = '${custOf(veda.phone).id}'`)[0].id;
d1Run(`INSERT INTO card_credits (id, shop_id, order_id, job_id, amount) VALUES ('${pid('cr')}', '${A}', '${wOrder}', '${late.id}_x', 300000);`);
r = await quoteFor(await id(1010), { phone: veda.phone, cars: [{ registrationNumber: V2, vehicleTypeId: HATCH }] });
check('Credit covers the whole card: nothing to pay', r.body?.pay === 0 && r.body?.credit === 209900, show(r));
r = await sellAs(await id(1010), { customer: veda, cars: [{ registrationNumber: V2, vehicleTypeId: HATCH }], expectPay: 0 });
check('…and it’s given, its bill ₹0', r.status === 201 && r.body.job.total === 0 && r.body.job.status === 'paid', show(r));

r = await quoteFor(P1, { phone: `98${rand(8)}`, cars: [{ registrationNumber: plate('ZZ'), vehicleTypeId: HATCH }] });
check('A running card is refused with the price, not at payment', r.status === 409, show(r));

// ─── The same card renewed ───────────────────────────────────────────────────
const R1 = await id(1011);
const rena = { phone: `96${rand(8)}`, name: 'Rena' };
const RC = { registrationNumber: plate('RN'), vehicleTypeId: HATCH };
const cardOf = async (cid) => (await call(T.owner, 'GET', `/member-cards/${cid}`)).body.card;
const vehiclePlans = async (reg) => (await call(T.staff, 'GET', `/shop-plans/vehicle?registrationNumber=${reg}`)).body;
await sell(R1, pid('sale'), rena, [RC], 209900);
r = await wash(RC.registrationNumber, HATCH, 'Basic Wash', { customer: rena });
let rv = await cardOf(R1);
const rOrder = rv.plan.orderId;
check('A card with washes left isn’t up for renewal yet', r.status === 201 && rv.canRenew === false && (await vehiclePlans(RC.registrationNumber)).renew.length === 0, show(r));
r = await quoteFor(R1, { phone: rena.phone, cars: [RC] });
check('…and says to use them first', r.status === 409 && /still has 5 washes\. Renew it when they are finished/.test(r.body?.message), show(r));

// The quiet week after its last day.
d1Run(`UPDATE shop_plan_orders SET ends_on = date('now', '+330 minutes', '-2 days') WHERE id = '${rOrder}';`);
rv = await cardOf(R1);
check('Once its last day has passed it can be renewed, washes left or not', rv.canRenew === true, JSON.stringify(rv.state));
d1Run(`UPDATE shop_plan_orders SET ends_on = date('now', '+330 minutes', '-20 days') WHERE id = '${rOrder}';`);
let vp = await vehiclePlans(RC.registrationNumber);
check('An ended card shows in New Wash once: to renew, not to use', vp.plans.length === 0 && vp.renew.length === 1 && vp.renew[0].id === R1 && vp.renew[0].state === 'ended', JSON.stringify(vp));
r = await call(T.staff, 'GET', `/member-cards/buyer?phone=${rena.phone}`);
check('Selling them another card points to the one they have', r.body?.buyer?.renew?.[0]?.id === R1, show(r));
r = await sell(R1, pid('sale'), { phone: `96${rand(8)}`, name: 'Stranger' }, [{ registrationNumber: plate('SX'), vehicleTypeId: HATCH }], 209900);
check('Nobody else can renew it', r.status === 409 && /belongs to another customer/.test(r.body?.message), show(r));

const renewSale = pid('sale');
r = await sell(R1, renewSale, rena, [RC], 209900);
rv = r.body?.card;
check('Renewed: same card, all 6 washes, paid like a sale', r.status === 201 && r.body.job.total === 209900 && rv.label === 'MW 1011' && rv.plan.washesUsed === 0 && rv.plan.washesTotal === 6 && rv.canRenew === false, show(r));
check('Its history keeps the old wash and both payments', rv.plan.uses.length === 1 && rv.events.filter((e) => e.sale).length === 2 && rv.events.filter((e) => e.sale?.renewal).length === 1 && rv.plan.cars[0].uses === 0, JSON.stringify([rv.plan.uses, rv.events]));
vp = await vehiclePlans(RC.registrationNumber);
check('Only the new washes are on the car: the old ones ended', vp.plans.length === 1 && vp.plans[0].washesUsed === 0 && vp.renew.length === 0, JSON.stringify(vp));
r = await sell(R1, renewSale, rena, [RC], 209900);
check('A retry renews it once', (r.status === 201 || r.status === 200) && count('shop_plan_orders', `sale_job_id = '${renewSale}'`) === 1, show(r));
r = await call(T.owner, 'POST', `/jobs/${renewSale}/void`, { reason: 'Renewed by mistake' });
rv = await cardOf(R1);
check('A cancelled renewal gives the holder their old card back, not a new one', r.status === 200 && rv.state === 'ended' && rv.canRenew && rv.plan?.orderId === rOrder && rv.plan.customer.name === 'Rena' && rv.plan.cars.length === 1, JSON.stringify([r.status, rv.state, rv.plan]));
r = await sell(R1, pid('sale'), rena, [RC], 209900);
check('…which can be renewed again', r.status === 201 && r.body.card.state === 'running', show(r));
// The last wash, then straight on to a renewal and a wash the same day.
const r2 = r.body.card.plan.orderId;
d1Run(`UPDATE shop_plan_order_washes SET washes_used = washes_total - CASE WHEN sort_order = 0 THEN 1 ELSE 0 END WHERE order_id = '${r2}'; UPDATE shop_plan_orders SET washes_used = 5 WHERE id = '${r2}';`);
const lastKind = (await vehiclePlans(RC.registrationNumber)).plans[0].options.find((o) => o.left > 0).name;
r = await wash(RC.registrationNumber, HATCH, lastKind, { customer: rena });
check('The last wash says so on its bill', r.status === 201 && /^Card wash · MW 1011 ·.*· 0 left/.test(r.body?.discountReason ?? ''), show(r));
vp = await vehiclePlans(RC.registrationNumber);
check('…and the card is up for renewal at once', vp.plans.length === 0 && vp.renew[0]?.state === 'finished', JSON.stringify(vp));
r = await sell(R1, pid('sale'), rena, [RC], 209900);
check('Renewed while the customer waits', r.status === 201 && r.body.card.plan.washesTotal === 6, show(r));

graph.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
