// A customer we know, on WhatsApp, end to end: after a paid wash and with a wash plan, their "Hi"
// gets their own welcome (the plan and washes left, a menu with My plan, My washes, Refer a friend
// and Is it busy now?), "balance" opens My plan, My washes lists their bills and a row shows one,
// someone else's bill is never shown, Is it busy now? reads the board, Refer a friend gives their
// own number, Telugu works, and a number we don't know still gets the plain welcome. A stand-in
// Graph API on :8798 records what the server sends; nothing reaches WhatsApp. Run the API with
// the same --var flags as whatsapp-check.mjs (WHATSAPP_BUSINESS_ID:biz_mana on seeded data), then:
//   cd apps/api && npm run test:whatsapp-account
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { API, apiFetch, d1Rows, d1Run, signIn } from './lib/target.mjs';

const APP_SECRET = process.env.WHATSAPP_APP_SECRET ?? 'local-app-secret';
const PHONE_ID = process.env.WHATSAPP_PHONE_NUMBER_ID ?? 'standin-phone';
const BUSINESS = process.env.WHATSAPP_BUSINESS_ID ?? 'biz_mana';

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `\n      ${detail}` : ''}`);
}

// ─── Stand-in Graph API ──────────────────────────────────────────────────────
const sent = [];
let n = 0;
const graph = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks);
  res.writeHead(200, { 'content-type': 'application/json' });
  if ((req.headers['content-type'] ?? '').startsWith('multipart/form-data')) return res.end(JSON.stringify({ id: `media.standin.${++n}` }));
  const body = raw.length ? JSON.parse(raw.toString()) : {};
  if (body.status === 'read') return res.end(JSON.stringify({ success: true }));
  sent.push(body);
  res.end(JSON.stringify({ messages: [{ id: `wamid.standin.${Date.now().toString(36)}.${++n}` }] }));
});
await new Promise((resolve, reject) => {
  graph.once('error', reject);
  graph.listen(8798, '127.0.0.1', resolve);
});

const rand = (k) => String(Math.floor(Math.random() * 10 ** k)).padStart(k, '0');
const sign = (body) => `sha256=${createHmac('sha256', APP_SECRET).update(body).digest('hex')}`;
let msgN = 0;

/** A message from `from`; returns what the server sent back to that number. */
async function sayFrom(from, message) {
  const before = sent.length;
  const body = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'waba',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { phone_number_id: PHONE_ID },
              contacts: [{ wa_id: `91${from}`, profile: { name: 'Gnani' } }],
              messages: [{ from: `91${from}`, id: `wamid.in.${from}.${++msgN}`, timestamp: `${Math.floor(Date.now() / 1000)}`, ...message }],
            },
          },
        ],
      },
    ],
  });
  const res = await apiFetch(`${API}/whatsapp/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': sign(body) }, body });
  if (res.status !== 200) throw new Error(`webhook ${res.status} ${await res.text()}`);
  return sent.slice(before).filter((m) => m.to === `91${from}`);
}
const bodyOf = (m) => m?.text?.body ?? m?.interactive?.body?.text ?? '';
const rowsOf = (m) => m?.interactive?.action?.sections?.flatMap((s) => s.rows) ?? [];

// ─── A customer with a paid wash and a plan ──────────────────────────────────

const shop = d1Rows(`SELECT id FROM shops WHERE business_id = '${BUSINESS}' ORDER BY created_at LIMIT 1`)[0]?.id;
const priced = d1Rows(
  `SELECT p.service_id, p.vehicle_type_id FROM service_prices p JOIN services v ON v.id = p.service_id JOIN vehicle_types t ON t.id = p.vehicle_type_id
   WHERE p.shop_id = '${shop}' AND p.mode = 'hub' AND p.price > 0 AND v.active = 1 AND v.kind = 'wash' AND t.category = 'car' LIMIT 1`,
)[0];
if (!shop || !priced || !d1Rows(`SELECT id FROM wash_plans WHERE business_id = '${BUSINESS}' LIMIT 1`)[0]) {
  console.log(`No priced car wash or wash plan at ${BUSINESS}: run on seeded data (npm run db:reset:local).`);
  process.exit(1);
}
const phone = `7${rand(9)}`;
const reg = `AP39WC${rand(4)}`;
const ownerPhone = `93${rand(8)}`;
const OWNER = `user_wac_${ownerPhone}`;
d1Run(`INSERT INTO users (id, shop_id, name, phone, role) VALUES ('${OWNER}', '${shop}', 'Account Check', '${ownerPhone}', 'owner')`);
const token = (await signIn(ownerPhone, '258025')).body?.token;
const call = async (method, path, body) => {
  const res = await apiFetch(API + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};

const jobId = `job_wac_${phone}`;
let r = await call('POST', '/jobs/start', {
  id: jobId,
  customer: { phone, name: 'Gnani' },
  registrationNumber: reg,
  vehicleTypeId: priced.vehicle_type_id,
  services: [{ serviceId: priced.service_id, quantity: 1 }],
});
check('a wash starts for the customer', r.status === 201, JSON.stringify(r.body).slice(0, 300));
await call('PATCH', `/jobs/${jobId}/status`, { status: 'washing' });
await call('PATCH', `/jobs/${jobId}/status`, { status: 'ready' });
r = await call('POST', `/jobs/${jobId}/pay`, { paymentMethod: 'upi' });
check('…and is paid by UPI', r.status === 200, JSON.stringify(r.body).slice(0, 200));

// A plan on the car, 1 of its 4 washes used (written directly: plan selling has its own checks).
const ids = d1Rows(`SELECT c.id AS customer, v.id AS vehicle FROM vehicles v JOIN customers c ON c.id = v.customer_id WHERE v.shop_id = '${shop}' AND v.registration_number = '${reg}'`)[0];
const { id: plan, catalog_service_id: planWash } = d1Rows(`SELECT id, catalog_service_id FROM wash_plans WHERE business_id = '${BUSINESS}' LIMIT 1`)[0] ?? {};
const ORDER = `order_wac_${phone}`;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const ends = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
d1Run(
  `INSERT INTO shop_plan_orders (id, shop_id, plan_id, customer_id, vehicle_id, title, catalog_service_id, washes_total, washes_used, price, payment_method, sale_job_id, starts_on, ends_on, sold_by_user_id)
   VALUES ('${ORDER}', '${shop}', '${plan}', '${ids.customer}', '${ids.vehicle}', 'Check Plan', '${planWash}', 4, 1, 100000, 'cash', 'sale_wac_${phone}', '${today}', '${ends}', '${OWNER}');` +
    `INSERT INTO shop_plan_order_washes (shop_id, order_id, catalog_service_id, washes_total, washes_used, sort_order) VALUES ('${shop}', '${ORDER}', '${planWash}', 4, 1, 0);` +
    `INSERT INTO shop_plan_uses (id, shop_id, order_id, job_id, vehicle_id, day, catalog_service_id) VALUES ('use_wac_${phone}', '${shop}', '${ORDER}', 'job_wac_used_${phone}', '${ids.vehicle}', '${today}', '${planWash}');`,
);

// ─── Their welcome and menu ──────────────────────────────────────────────────

const say = (message) => sayFrom(phone, message);
const text = (body) => say({ type: 'text', text: { body } });
const choose = (id) => say({ type: 'interactive', interactive: { type: 'list_reply', list_reply: { id, title: 'x' } } });

let got = await text('Hi');
const rows = rowsOf(got[0]).map((x) => x.id);
check(
  'their "Hi" gets their own welcome, as a list with a Menu',
  got.length === 1 && got[0]?.interactive?.type === 'list' && bodyOf(got[0]).includes('Welcome back, Gnani') && got[0].interactive.action.button === 'Menu',
  JSON.stringify(got).slice(0, 500),
);
check('…showing their car, the plan and 3 washes left', bodyOf(got[0]).includes(`*${reg}*`) && bodyOf(got[0]).includes('*Check Plan*: *3 washes left*') && bodyOf(got[0]).includes('Valid till'), bodyOf(got[0]));
check(
  '…and a menu: My plan, My washes, Refer a friend, Is it busy now?, directions, talk to us',
  ['plan', 'washes', 'refer'].every((k) => rows.includes(`me|${shop}|${k}`)) && rows.includes(`busy|${shop}`) && rows.includes(`loc|${shop}`) && rows.includes(`talk|${shop}`) && rows.length <= 10,
  JSON.stringify(rows),
);

got = await text('balance');
check('"balance" opens My plan: what’s left, until when and the day used', bodyOf(got[0]).includes('Your wash plan') && bodyOf(got[0]).includes('Used 1 of 4'), bodyOf(got[0]));
got = await choose(`me|${shop}|plan`);
check('…and so does the My plan row', bodyOf(got[0]).includes('Your wash plan'), bodyOf(got[0]));

got = await choose(`me|${shop}|washes`);
check('My washes lists their paid wash', rowsOf(got[0]).some((x) => x.id === `bill|${shop}|${jobId}`), JSON.stringify(got).slice(0, 400));
got = await choose(`bill|${shop}|${jobId}`);
check(
  'its row shows the bill: the car, the total and paid by UPI',
  bodyOf(got[0]).includes('🧾 *Bill*') && bodyOf(got[0]).includes(reg) && bodyOf(got[0]).includes('*Total: ₹') && bodyOf(got[0]).includes('Paid by UPI'),
  bodyOf(got[0]),
);

// Someone else's wash at the same shop: its bill never shows here.
const otherJob = d1Rows(`SELECT id FROM jobs WHERE shop_id = '${shop}' AND status = 'paid' AND customer_id <> '${ids.customer}' LIMIT 1`)[0]?.id ?? 'job_of_someone_else';
got = await choose(`bill|${shop}|${otherJob}`);
check('another customer’s bill is never shown', bodyOf(got[0]).includes("isn't in your last few washes") && !bodyOf(got[0]).includes('*Total'), bodyOf(got[0]));

got = await choose(`busy|${shop}`);
check('Is it busy now? answers from the board (or says it’s closed)', /Being washed|No queue right now|closed right now/.test(bodyOf(got[0])), bodyOf(got[0]));
got = await text('refer');
check('Refer a friend gives their own number to tell the counter', bodyOf(got[0]).includes(phone.slice(-5)), bodyOf(got[0]));

got = await text('తెలుగు');
check('in Telugu too', got[0]?.interactive?.type === 'list' && bodyOf(got[0]).includes('మళ్ళీ స్వాగతం') && bodyOf(got[0]).includes('మిగిలాయి'), bodyOf(got[0]));
await text('English');

// ─── A number we don't know ──────────────────────────────────────────────────

const stranger = `6${rand(9)}`;
got = await sayFrom(stranger, { type: 'text', text: { body: 'Hi' } });
check('a number we don’t know gets the plain welcome with buttons', got[0]?.interactive?.type === 'button' && !bodyOf(got[0]).includes('Welcome back'), JSON.stringify(got).slice(0, 300));
got = await sayFrom(stranger, { type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: `bill|${shop}|${jobId}`, title: 'x' } } });
check('…and can’t open a customer’s bill by its id', !bodyOf(got[0]).includes('*Total') && bodyOf(got[0]).includes("isn't in your last few washes"), bodyOf(got[0]));
got = await sayFrom(stranger, { type: 'text', text: { body: 'my bill' } });
check('…"my bill" says there’s no wash for their number', bodyOf(got[0]).includes("We can't find a paid wash for this number"), bodyOf(got[0]));

d1Run(`DELETE FROM rate_limits WHERE key IN ('wa:${phone}', 'wa:${stranger}')`);
graph.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
