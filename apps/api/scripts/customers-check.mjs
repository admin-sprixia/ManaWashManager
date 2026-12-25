// Adding, editing and deleting customers and their vehicles from the profile, end to end: who may,
// taken numbers and plates, a vehicle that was never washed really goes while one with washes
// only leaves the lists (its bills stay), one still on the board or on a plan can't go, and a
// deleted plate starts afresh with whoever brings it next. Run against the local API:
//   cd apps/api && npm run db:reset:local && npm run dev        (in one terminal)
//   cd apps/api && npm run test:customers                       (in another)
import { API, apiFetch, d1Rows, d1Run, signIn as signInWith } from './lib/target.mjs';

const PIN = '258025';
let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `\n      ${detail}` : ''}`);
}
const show = (r) => `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`;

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

const run = Date.now().toString(36);
const rand = (n) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, '0');
const BIZ = `biz_cu_${run}`;
const SHOP = `shop_cu_${run}`;
const OTHER = `shop_cu2_${run}`;
const VT = `vt_cu_h_${run}`;
const SUV = `vt_cu_s_${run}`;
const FAR = `vt_cu_x_${run}`;
const WASH = `svc_cu_${run}`;
const phone = { owner: `94${rand(8)}`, manager: `94${rand(8)}`, staff: `94${rand(8)}`, other: `94${rand(8)}` };

d1Run(
  `INSERT INTO businesses (id, name) VALUES ('${BIZ}', 'Customers Co');` +
    `INSERT INTO shops (id, code, name, business_id, menu_version) VALUES ('${SHOP}', '${rand(6)}', 'Cust Hub', '${BIZ}', 1), ('${OTHER}', '${rand(6)}', 'Cust Other', '${BIZ}', 1);` +
    `INSERT INTO users (id, shop_id, name, phone, role) VALUES ('u_cu_o_${run}', '${SHOP}', 'Owner', '${phone.owner}', 'owner'), ('u_cu_m_${run}', '${SHOP}', 'Manager', '${phone.manager}', 'manager'), ('u_cu_s_${run}', '${SHOP}', 'Ravi', '${phone.staff}', 'staff'), ('u_cu_x_${run}', '${OTHER}', 'Other', '${phone.other}', 'owner');` +
    `INSERT INTO vehicle_types (id, shop_id, name, category, sort_order) VALUES ('${VT}', '${SHOP}', 'Hatchback', 'car', 0), ('${SUV}', '${SHOP}', 'SUV', 'car', 1), ('${FAR}', '${OTHER}', 'Hatchback', 'car', 0);` +
    `INSERT INTO services (id, shop_id, name, applies_to, sort_order, kind) VALUES ('${WASH}', '${SHOP}', 'Basic Wash', 'car', 0, 'wash');` +
    `INSERT INTO service_prices (id, shop_id, service_id, vehicle_type_id, price) VALUES ('sp_cu_${run}', '${SHOP}', '${WASH}', '${VT}', 49900), ('sp_cu2_${run}', '${SHOP}', '${WASH}', '${SUV}', 79900);`,
);

const T = {};
for (const [who, p] of Object.entries(phone)) T[who] = (await signInWith(p, PIN)).body?.token;
check('Owner, manager, staff and another branch’s owner sign in', Object.values(T).every(Boolean));
if (!Object.values(T).every(Boolean)) process.exit(1);

const plate = () => `AP39CU${rand(4)}`;
const mobile = () => `98${rand(8)}`;
const profile = async (id) => (await call(T.owner, 'GET', `/customers/${id}`)).body;
const plates = async (id) => ((await profile(id))?.vehicles ?? []).map((v) => v.registrationNumber).sort().join(',');
async function directory() {
  const all = [];
  let cursor = '';
  let total = 0;
  for (;;) {
    const { body } = await call(T.staff, 'GET', `/customers/directory${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
    all.push(...body.entries);
    total = body.total;
    if (!body.hasMore) return { all, total };
    cursor = body.nextCursor;
  }
}
const listed = async (reg) => (await directory()).all.some((e) => e.registrationNumber === reg);
async function wash(reg, { phoneNo = null, name = 'Walk In', pay = true } = {}) {
  const id = `job_cu_${run}_${rand(8)}`;
  const r = await call(T.staff, 'POST', '/jobs/start', {
    id, customer: { phone: phoneNo, name }, registrationNumber: reg, vehicleTypeId: VT, services: [{ serviceId: WASH, quantity: 1 }],
  });
  if (pay && r.status === 201) d1Run(`UPDATE jobs SET status = 'paid', payment_status = 'paid', payment_method = 'cash', completed_at = created_at WHERE id = '${id}';`);
  return { id, r };
}

// ─── Add ─────────────────────────────────────────────────────────────────────
const p1 = mobile();
const reg1 = plate();
const first = { registrationNumber: reg1, vehicleTypeId: VT };
let r = await call(T.staff, 'POST', '/customers', { name: 'Asha', phone: p1, vehicle: first });
check('Staff can’t add a customer by hand', r.status === 403, show(r));
r = await call(T.manager, 'POST', '/customers', { name: 'Asha', phone: p1, vehicle: first });
const asha = r.body?.customer?.id;
check('The manager adds a customer with only a car size, no company', r.status === 201 && r.body.vehicle.make === null, show(r));
check('They’re on every phone’s list at once', await listed(reg1));
r = await call(T.owner, 'POST', '/customers', { name: 'Other', phone: p1, vehicle: { registrationNumber: plate(), vehicleTypeId: VT } });
check('A taken number says whose it is', r.status === 409 && r.body.error === 'phone_taken' && r.body.customerId === asha && /Asha/.test(r.body.message), show(r));
r = await call(T.owner, 'POST', '/customers', { name: 'Other', phone: null, vehicle: first });
check('A taken plate says whose it is, and nobody is half added', r.status === 409 && r.body.error === 'registration_taken' && d1Rows(`SELECT COUNT(*) AS n FROM customers WHERE shop_id = '${SHOP}'`)[0].n === 1, show(r));
r = await call(T.owner, 'POST', '/customers', { name: 'X', phone: null, vehicle: { registrationNumber: plate(), vehicleTypeId: FAR } });
check('Another branch’s vehicle size is refused', r.status === 400, show(r));

const reg2 = plate();
r = await call(T.staff, 'POST', `/customers/${asha}/vehicles`, { registrationNumber: reg2, vehicleTypeId: SUV });
check('Staff can’t add a vehicle', r.status === 403, show(r));
r = await call(T.manager, 'POST', `/customers/${asha}/vehicles`, { registrationNumber: reg2, vehicleTypeId: SUV, make: 'Hyundai', model: 'Creta' });
const car2 = r.body?.vehicle?.id;
check('A second car joins the profile', r.status === 201 && (await plates(asha)) === [reg1, reg2].sort().join(','), show(r));
r = await call(T.manager, 'POST', `/customers/${asha}/vehicles`, { registrationNumber: reg2, vehicleTypeId: SUV });
check('The same plate twice is refused', r.status === 409, show(r));
r = await call(T.other, 'POST', `/customers/${asha}/vehicles`, { registrationNumber: plate(), vehicleTypeId: FAR });
check('Another branch can’t reach this customer', r.status === 404, show(r));

// ─── Edit ────────────────────────────────────────────────────────────────────
const p2 = mobile();
r = await call(T.manager, 'PATCH', `/customers/${asha}`, { name: 'Asha Rao', phone: p2 });
check('Name and number change', r.status === 200 && (await profile(asha)).customer.phone === p2, show(r));
const reg3 = plate();
r = await call(T.manager, 'PATCH', `/customers/${asha}/vehicles/${car2}`, { registrationNumber: reg3, vehicleTypeId: VT, make: null, model: null });
check('A car’s number, size and company change together', r.status === 200 && r.body.vehicle.registrationNumber === reg3 && r.body.vehicle.vehicleTypeId === VT && r.body.vehicle.make === null, show(r));
r = await call(T.manager, 'PATCH', `/customers/${asha}/vehicles/${car2}`, { make: 'Hyundai' });
check('A company without its model is refused', r.status === 400, show(r));
r = await call(T.manager, 'PATCH', `/customers/${asha}/vehicles/${car2}`, { registrationNumber: reg1 });
check('A plate another car has is refused', r.status === 409 && r.body.error === 'registration_taken', show(r));
r = await call(T.manager, 'PATCH', `/customers/${asha}/vehicles/${car2}`, { vehicleTypeId: FAR });
check('A size of another branch is refused', r.status === 400, show(r));

// ─── Delete a vehicle ────────────────────────────────────────────────────────
r = await call(T.staff, 'DELETE', `/customers/${asha}/vehicles/${car2}`);
check('Staff can’t delete a vehicle', r.status === 403, show(r));
const before = (await directory()).total;
r = await call(T.manager, 'DELETE', `/customers/${asha}/vehicles/${car2}`);
check('A car never washed is really deleted', r.status === 200 && r.body.washesKept === false && d1Rows(`SELECT id FROM vehicles WHERE id = '${car2}'`).length === 0, show(r));
check('The list’s count drops, so phones know', (await directory()).total === before - 1);

const w1 = await wash(reg1, { phoneNo: p2, name: 'Asha Rao', pay: false });
const car1 = (await profile(asha)).vehicles[0].id;
r = await call(T.manager, 'DELETE', `/customers/${asha}/vehicles/${car1}`);
check('A car on the board can’t be deleted', w1.r.status === 201 && r.status === 409 && r.body.error === 'open_wash', show(r));
r = await call(T.owner, 'DELETE', `/customers/${asha}`);
check('…nor its customer', r.status === 409 && r.body.error === 'open_wash', show(r));
d1Run(`UPDATE jobs SET status = 'paid', payment_status = 'paid', payment_method = 'cash', completed_at = created_at WHERE id = '${w1.id}';`);

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const plan = `ord_cu_${run}`;
let planned = true;
try {
  d1Run(
    `INSERT INTO catalog_services (id, business_id, name) VALUES ('cat_cu_${run}', '${BIZ}', 'Basic Wash');` +
      `INSERT INTO wash_plans (id, business_id, name, washes, months, catalog_service_id) VALUES ('plan_cu_${run}', '${BIZ}', 'Test Plan', 4, 1, 'cat_cu_${run}');` +
      `INSERT INTO shop_plan_orders (id, shop_id, plan_id, customer_id, vehicle_id, title, catalog_service_id, washes_total, price, payment_method, sale_job_id, starts_on, ends_on, sold_by_user_id)` +
      ` VALUES ('${plan}', '${SHOP}', 'plan_cu_${run}', '${asha}', '${car1}', 'Test Plan', 'cat_cu_${run}', 4, 100000, 'cash', '${w1.id}', '${day(0)}', '${day(30)}', 'u_cu_o_${run}');`,
  );
} catch (e) {
  planned = false;
  console.log(String(e).slice(0, 300));
}
r = await call(T.manager, 'DELETE', `/customers/${asha}/vehicles/${car1}`);
check('A car with a running plan can’t be deleted', planned && r.status === 409 && r.body.error === 'live_plan', show(r));
if (planned) d1Run(`UPDATE shop_plan_orders SET ends_on = '${day(-40)}', starts_on = '${day(-70)}' WHERE id = '${plan}';`);

r = await call(T.manager, 'DELETE', `/customers/${asha}/vehicles/${car1}`);
check('Once the plan is over, the washed car goes and its washes stay', r.status === 200 && r.body.washesKept === true, show(r));
let prof = await profile(asha);
check('It’s off the profile, and its bill still shows the number', prof.vehicles.length === 0 && prof.history[0]?.vehicle?.registrationNumber === reg1, JSON.stringify(prof).slice(0, 300));
check('It’s off New Wash’s list and lookup', !(await listed(reg1)) && (await call(T.staff, 'GET', `/customers/lookup?registrationNumber=${reg1}`)).body === null);

// ─── A deleted plate comes back ──────────────────────────────────────────────
const p3 = mobile();
const w2 = await wash(reg1, { phoneNo: p3, name: 'New Owner' });
prof = await profile(asha);
const newOwner = (await directory()).all.find((e) => e.registrationNumber === reg1);
check('Washed again by someone else: it’s theirs, and Asha’s name and old bill stay', w2.r.status === 201 && newOwner?.customerPhone === p3 && prof.customer.name === 'Asha Rao' && prof.history.length === 1, JSON.stringify(newOwner));
await call(T.manager, 'DELETE', `/customers/${newOwner.customerId}/vehicles/${car1}`);
await wash(reg1, { name: 'No Number' });
const nn = (await directory()).all.find((e) => e.registrationNumber === reg1);
check('With no number given, a deleted plate doesn’t rename its last owner', nn?.customerName === 'No Number' && (await profile(newOwner.customerId)).customer.name === 'New Owner', JSON.stringify(nn));
await call(T.manager, 'DELETE', `/customers/${nn.customerId}/vehicles/${car1}`);
r = await call(T.manager, 'POST', `/customers/${asha}/vehicles`, { registrationNumber: reg1, vehicleTypeId: VT });
check('Or it’s added back by hand', r.status === 201 && (await plates(asha)) === reg1, show(r));

// ─── A name left out in New Wash ("Customer") ────────────────────────────────
const skipPhone = mobile();
const skipReg = plate();
await wash(skipReg, { phoneNo: skipPhone, name: 'Meena' });
await wash(skipReg, { phoneNo: skipPhone, name: 'Customer' });
let skipped = (await directory()).all.find((e) => e.registrationNumber === skipReg);
check('A skipped name doesn’t replace the saved one', skipped?.customerName === 'Meena', JSON.stringify(skipped));
const bareReg = plate();
await wash(bareReg, { name: 'Suri' });
await wash(bareReg, { name: 'Customer' });
skipped = (await directory()).all.find((e) => e.registrationNumber === bareReg);
check('Nor when there’s no number', skipped?.customerName === 'Suri', JSON.stringify(skipped));
const latePhone = mobile();
const lateReg = plate();
await wash(lateReg, { phoneNo: latePhone, name: 'Customer' });
await wash(lateReg, { phoneNo: latePhone, name: 'Kavya' });
skipped = (await directory()).all.find((e) => e.registrationNumber === lateReg);
check('A name given later is saved', skipped?.customerName === 'Kavya', JSON.stringify(skipped));

// ─── Delete a customer ───────────────────────────────────────────────────────
r = await call(T.manager, 'DELETE', `/customers/${asha}`);
check('Only the owner deletes a customer', r.status === 403, show(r));
r = await call(T.owner, 'DELETE', `/customers/${asha}`);
prof = await profile(asha);
check('Deleted: no car, no number, and the old bill stays', r.status === 200 && r.body.washesKept === true && prof.vehicles.length === 0 && prof.customer.phone === null && prof.history.length === 1, show(r));
r = await call(T.manager, 'POST', '/customers', { name: 'Fresh', phone: p2, vehicle: { registrationNumber: plate(), vehicleTypeId: VT } });
check('Their number is free for someone else', r.status === 201, show(r));
r = await call(T.owner, 'DELETE', `/customers/${r.body.customer.id}`);
check('A customer never washed is really deleted', r.status === 200 && r.body.washesKept === false && d1Rows(`SELECT id FROM customers WHERE shop_id = '${SHOP}' AND name = 'Fresh'`).length === 0, show(r));
r = await call(T.other, 'DELETE', `/customers/${newOwner.customerId}`);
check('Another branch’s owner can’t delete them', r.status === 404, show(r));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
