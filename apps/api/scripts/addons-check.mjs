// Add-ons that use stock, end to end: the owner links an add-on to a stock item with how much one
// wash takes (staff can't), the add-on's stock comes off the shelf only when its wash is paid and
// only once (a retried payment takes nothing more), washes without it take nothing, the owner
// adding or dropping the add-on on a paid wash moves only the difference, voiding a paid wash puts
// it all back once, a shelf that runs short never goes below zero, a removed link stops taking,
// and another branch can't link or see any of it. Run against the local API:
//   cd apps/api && npm run db:reset:local && npm run dev      (in one terminal)
//   cd apps/api && npm run test:addons                        (in another)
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

const SHOP = `shop_ad_${run}`;
const OTHER = `shop_ad2_${run}`;
const phone = { owner: `94${rand(8)}`, staff: `94${rand(8)}`, other: `94${rand(8)}` };
const VT = `vt_ad_${run}`;
const BASIC = `svc_ad_basic_${run}`;
const WASHER = `svc_ad_washer_${run}`;
const SHINE = `svc_ad_shine_${run}`;
d1Run(
  `INSERT INTO shops (id, code, name, menu_version) VALUES ('${SHOP}', '${rand(6)}', 'Add-ons Check Wash', 1), ('${OTHER}', '${rand(6)}', 'Add-ons Other', 1);` +
    `INSERT INTO users (id, shop_id, name, phone, role) VALUES ('user_ad_o_${run}', '${SHOP}', 'Add-ons Owner', '${phone.owner}', 'owner'), ('user_ad_s_${run}', '${SHOP}', 'Add-ons Staff', '${phone.staff}', 'staff'), ('user_ad_x_${run}', '${OTHER}', 'Other Owner', '${phone.other}', 'owner');` +
    `INSERT INTO vehicle_types (id, shop_id, name, category, sort_order) VALUES ('${VT}', '${SHOP}', 'Hatchback', 'car', 0);` +
    `INSERT INTO services (id, shop_id, name, applies_to, sort_order, kind) VALUES ('${BASIC}', '${SHOP}', 'Basic Wash', 'car', 0, 'wash'), ('${WASHER}', '${SHOP}', 'Windshield Washer Liquid', 'car', 1, 'addon'), ('${SHINE}', '${SHOP}', 'Tyre Shine', 'car', 2, 'addon');` +
    `INSERT INTO service_prices (id, shop_id, service_id, vehicle_type_id, price) VALUES ('sp_ad_b_${run}', '${SHOP}', '${BASIC}', '${VT}', 49900), ('sp_ad_w_${run}', '${SHOP}', '${WASHER}', '${VT}', 4900), ('sp_ad_t_${run}', '${SHOP}', '${SHINE}', '${VT}', 4900);`,
);

const T = {};
for (const [who, p] of Object.entries(phone)) T[who] = (await signInWith(p, PIN)).body?.token;
check('Owner, staff and another branch’s owner sign in', Object.values(T).every(Boolean));
if (!Object.values(T).every(Boolean)) process.exit(1);

const list = async (token = T.owner) => (await call(token, 'GET', '/stock')).body;
const itemOf = async (id, token = T.owner) => (await list(token))?.items?.find((i) => i.id === id);
const balance = async (id) => (await itemOf(id))?.balance;
const near = (a, b) => typeof a === 'number' && Math.abs(a - b) < 1e-6;

async function wash(services) {
  const id = `job_ad_${run}_${rand(8)}`;
  const r = await call(T.staff, 'POST', '/jobs/start', {
    id,
    customer: { phone: null, name: 'Walk Customer' },
    registrationNumber: `AP39AD${rand(4)}`,
    vehicleTypeId: VT,
    services: services.map((serviceId) => ({ serviceId, quantity: 1 })),
    discount: 0,
  });
  return { id, r };
}
async function pay(id, paymentMethod = 'cash') {
  const job = (await call(T.staff, 'GET', `/jobs/${id}`)).body;
  if (job?.status === 'waiting') await call(T.staff, 'PATCH', `/jobs/${id}/status`, { status: 'washing' });
  if (job?.status === 'waiting' || job?.status === 'washing') await call(T.staff, 'PATCH', `/jobs/${id}/status`, { status: 'ready' });
  return call(T.staff, 'POST', `/jobs/${id}/pay`, { paymentMethod });
}

// ─── Linking ────────────────────────────────────────────────────────────────

let r = await call(T.owner, 'POST', '/stock', { name: 'Windshield washer liquid', unit: 'l', opening: 1 });
check('Owner adds windshield washer liquid: 1 L on the shelf', r.status === 201, show(r));
const FLUID = r.body?.id;
r = await call(T.owner, 'POST', '/stock', { name: 'Tyre shine gel', unit: 'kg', opening: 0.1 });
const GEL = r.body?.id;

let l = await list();
check('The stock list offers this branch’s add-ons (not its washes)', l?.addons?.length === 2 && l.addons.every((a) => a.id === WASHER || a.id === SHINE), JSON.stringify(l?.addons));

r = await call(T.staff, 'PUT', `/stock/${FLUID}/addons`, { serviceId: WASHER, quantity: 0.05 });
check('Staff can’t link an add-on to stock', r.status === 403, show(r));
r = await call(T.owner, 'PUT', `/stock/${FLUID}/addons`, { serviceId: BASIC, quantity: 0.05 });
check('A wash (not an add-on) can’t be linked', r.status === 400 && r.body?.error === 'not_addon', show(r));
r = await call(T.owner, 'PUT', `/stock/${FLUID}/addons`, { serviceId: WASHER, quantity: 0 });
check('How much one wash takes must be more than nothing', r.status === 400, show(r));
r = await call(T.other, 'PUT', `/stock/${FLUID}/addons`, { serviceId: WASHER, quantity: 0.05 });
check('Another branch can’t link this branch’s stock', r.status === 404, show(r));

r = await call(T.owner, 'PUT', `/stock/${FLUID}/addons`, { serviceId: WASHER, quantity: 0.05 });
check('Owner links it: 50 ml a wash', r.status === 200, show(r));
r = await call(T.owner, 'PUT', `/stock/${GEL}/addons`, { serviceId: SHINE, quantity: 0.03 });
check('…and tyre shine to its gel: 30 g a wash', r.status === 200, show(r));
const fluidRow = await itemOf(FLUID, T.staff);
check('Everyone sees which add-on uses an item and how much', fluidRow?.addonUses?.length === 1 && fluidRow.addonUses[0].serviceId === WASHER && near(fluidRow.addonUses[0].quantity, 0.05) && fluidRow.addonUses[0].name === 'Windshield Washer Liquid', JSON.stringify(fluidRow?.addonUses));
check('Another branch sees none of it', !(await list(T.other))?.items?.some((i) => i.id === FLUID));

// ─── Taking it off at payment ─────────────────────────────────────────────────

let a = await wash([BASIC, WASHER]);
check('A Basic wash with windshield washer liquid starts', a.r.status === 201 && a.r.body?.total === 54800, show(a.r));
check('…and nothing comes off the shelf before it’s paid', near(await balance(FLUID), 1));

r = await pay(a.id);
check('It’s paid', r.status === 200 && r.body?.status === 'paid', show(r));
check('…and 50 ml comes off the shelf: 950 ml left', near(await balance(FLUID), 0.95), String(await balance(FLUID)));
const moves = (await call(T.owner, 'GET', `/stock/${FLUID}/moves`)).body;
const take = (moves?.moves ?? moves)?.find?.((m) => m.kind === 'addon');
check('…recorded as an add-on move naming the add-on', take && near(take.quantity, -0.05) && /Windshield Washer Liquid/.test(take.note ?? ''), JSON.stringify(moves).slice(0, 400));
check('…and it counts as used this week', near((await itemOf(FLUID))?.usedWeek, 0.05), JSON.stringify(await itemOf(FLUID)));

r = await pay(a.id);
check('The same payment sent again takes nothing more', r.status === 200 && near(await balance(FLUID), 0.95), `${show(r)} ${await balance(FLUID)}`);

const plain = await wash([BASIC]);
await pay(plain.id);
check('A wash without the add-on takes nothing', near(await balance(FLUID), 0.95) && near(await balance(GEL), 0.1));

// ─── Changing a paid wash ─────────────────────────────────────────────────────

r = await call(T.owner, 'PUT', `/jobs/${a.id}/services`, {
  services: [{ serviceId: BASIC, quantity: 1 }, { serviceId: WASHER, quantity: 1 }, { serviceId: SHINE, quantity: 1 }],
  reason: 'Tyre shine added after',
});
check('Owner adds tyre shine to the paid wash', r.status === 200, show(r));
check('…its 30 g come off the gel, the liquid is untouched', near(await balance(GEL), 0.07) && near(await balance(FLUID), 0.95), `${await balance(GEL)} ${await balance(FLUID)}`);

r = await call(T.owner, 'PUT', `/jobs/${a.id}/services`, {
  services: [{ serviceId: BASIC, quantity: 1 }, { serviceId: SHINE, quantity: 1 }],
  reason: 'No washer liquid after all',
});
check('Owner drops the washer liquid from the paid wash', r.status === 200, show(r));
check('…and its 50 ml go back: 1 L again', near(await balance(FLUID), 1), String(await balance(FLUID)));

// ─── Voiding ─────────────────────────────────────────────────────────────────

r = await call(T.owner, 'POST', `/jobs/${a.id}/void`, { reason: 'Entered on the wrong car' });
check('Owner voids the paid wash', r.status === 200 && r.body?.status === 'void', show(r));
check('…and the tyre shine gel goes back: 100 g', near(await balance(GEL), 0.1), String(await balance(GEL)));
check('…the liquid already back stays at 1 L', near(await balance(FLUID), 1), String(await balance(FLUID)));
r = await call(T.owner, 'POST', `/jobs/${a.id}/void`, { reason: 'Entered on the wrong car' });
check('Voiding again puts nothing more back', r.status === 200 && near(await balance(GEL), 0.1) && near(await balance(FLUID), 1));

const unpaid = await wash([BASIC, WASHER]);
r = await call(T.staff, 'POST', `/jobs/${unpaid.id}/void`, { reason: 'Customer left before the wash' });
check('Voiding an unpaid wash with the add-on touches no stock', r.status === 200 && near(await balance(FLUID), 1), show(r));

// ─── Running short ───────────────────────────────────────────────────────────

const shines = [];
for (let i = 0; i < 4; i++) {
  const w = await wash([BASIC, SHINE]);
  await pay(w.id, 'upi');
  shines.push(w.id);
}
check('Four tyre shines with only 100 g: the shelf stops at zero, never below', near(await balance(GEL), 0), String(await balance(GEL)));
const gelMoves = (await call(T.owner, 'GET', `/stock/${GEL}/moves`)).body;
const short = (gelMoves?.moves ?? gelMoves)?.find?.((m) => m.kind === 'addon' && /meant/.test(m.note ?? ''));
check('…and the short one notes how much was meant', Boolean(short), JSON.stringify(gelMoves).slice(0, 400));
r = await call(T.owner, 'POST', `/jobs/${shines[3]}/void`, { reason: 'Shine was not done' });
check('Voiding the short wash puts back only what it really took', r.status === 200 && near(await balance(GEL), 0.01), `${show(r)} ${await balance(GEL)}`);

// ─── Unlinking ───────────────────────────────────────────────────────────────

r = await call(T.staff, 'DELETE', `/stock/${FLUID}/addons/${WASHER}`);
check('Staff can’t unlink', r.status === 403, show(r));
r = await call(T.owner, 'DELETE', `/stock/${FLUID}/addons/${WASHER}`);
check('Owner unlinks the washer liquid', r.status === 200 && (await itemOf(FLUID))?.addonUses?.length === 0, show(r));
const after = await wash([BASIC, WASHER]);
await pay(after.id);
check('…and a paid wash with it takes no more stock', near(await balance(FLUID), 1), String(await balance(FLUID)));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
