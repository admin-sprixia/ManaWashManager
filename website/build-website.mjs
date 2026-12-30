// The shop's public website: a few static pages (home with the menu and prices, contact, and the
// terms, privacy, refund and service policies a payment gateway asks to see). Prices and what each
// wash includes come from the live menu (the API's catalog, like the menu booklet), so the site
// always matches the app and WhatsApp. Never a supplier's name (the build stops if one slips in).
//   npm run website            → website/dist/
//   npm run website -- --deploy → also publishes it (Cloudflare Worker "sri-mana-wash-site")

import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const DIST = join(HERE, 'dist');
const API = process.env.API ?? 'https://api.manawashmanager.com';
/** Brands we buy from: trade secrets, never in front of a customer. */
const SECRET = /k(a|ä)rcher|wavex|motul|shakti|promec|aquaforce|hybrid-?x|autogo|plvr/i;

// ─── The shop ────────────────────────────────────────────────────────────────
const SHOP = {
  name: 'Sri Mana Wash',
  owner: 'Vetagiri Hrushikesh',
  address: [
    'Door No 1-0, Near Highway',
    'Near Sai Baba Temple',
    'Kovur, SPSR Nellore District',
    'Andhra Pradesh 524137',
  ],
  phones: [
    ['91547 52999', '+919154752999'],
    ['77802 76797', '+917780276797'],
  ],
  email: 'manawash9@gmail.com',
  whatsapp: 'https://wa.me/919154752999',
  maps: 'https://maps.google.com/?cid=10658237330665318327',
  review: 'https://g.page/r/CbcnHephqumTEBM/review',
  hours: '8 AM – 7 PM',
  days: 'Open every day',
};
const UPDATED = '4 December 2026';

// ─── The menu ────────────────────────────────────────────────────────────────
const info = await fetch(`${API}/whatsapp/catalog.json`).then((r) => {
  if (!r.ok) throw new Error(`catalog: ${r.status}`);
  return r.json();
});
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') ((cell += '"'), i++);
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') (row.push(cell), (cell = ''));
    else if (ch === '\n') (row.push(cell), rows.push(row), (row = []), (cell = ''));
    else cell += ch;
  }
  if (cell || row.length) (row.push(cell), rows.push(row));
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
const csv = await fetch(`${API}/whatsapp/catalog.csv`).then((r) => {
  if (!r.ok) throw new Error(`catalog.csv: ${r.status}`);
  return r.text();
});
const prices = new Map(
  parseCsv(csv).map((r) => [r.id, Math.round(Number(String(r.price).split(' ')[0]))]),
);
const card = (id) => info.products.find((p) => p.id === id);
const price = (id) => prices.get(id) ?? null;
const rupees = (n) => (n == null ? '—' : `₹${n.toLocaleString('en-IN')}`);
const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const SIZES = [
  ['small', 'Hatchback', 'Swift, i20, Baleno, Kwid'],
  ['mid', 'Sedan / Compact SUV', 'Dzire, City, Nexon, Brezza'],
  ['large', 'SUV / 7-seater', 'Creta, XUV700, Innova'],
];
const washes = info.products
  .filter((p) => p.section === 'Hatchbacks' && p.kind === 'service')
  .map((p) => p.id.split('--')[0]);
const bikeWashes = info.products
  .filter((p) => p.id.endsWith('--bike') && p.kind === 'service')
  .map((p) => p.id.split('--')[0]);
const plans = info.products
  .filter((p) => p.id.endsWith('--small') && p.kind === 'plan' && !/-\d+-months?--/.test(p.id))
  .map((p) => p.id.split('--')[0]);
/** Membership cards on sale, with a price per car size (S, M, L). */
const memberCards = info.cards ?? [];
if (!washes.length || !bikeWashes.length)
  throw new Error('The catalog has no washes: check the API.');

// ─── Pieces ──────────────────────────────────────────────────────────────────
const NAV = [
  ['index.html', 'Home'],
  ['index.html#prices', 'Prices'],
  ['contact.html', 'Contact'],
];
const POLICIES = [
  ['terms.html', 'Terms & Conditions'],
  ['privacy.html', 'Privacy Policy'],
  ['refunds.html', 'Refund & Cancellation'],
  ['service-policy.html', 'Service Delivery'],
];

function page(file, title, description, body, { hero = '' } = {}) {
  const nav = NAV.map(([href, label]) => `<a href="${href}">${label}</a>`).join('');
  const foot = POLICIES.map(([href, label]) => `<a href="${href}">${label}</a>`).join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="icon" href="mark.svg" type="image/svg+xml">
<link rel="stylesheet" href="site.css">
</head>
<body>
<header class="top"><div class="wrap bar">
  <a class="logo" href="index.html" aria-label="${SHOP.name} home"><img src="logo.svg" alt="${SHOP.name}" width="190" height="56"></a>
  <nav>${nav}</nav>
</div>${hero}</header>
<main class="wrap">${body}</main>
<footer class="foot"><div class="wrap">
  <div class="cols">
    <div><b>${SHOP.name}</b><br>${SHOP.address.map(esc).join('<br>')}</div>
    <div><b>Call or WhatsApp</b><br>${SHOP.phones.map(([l, t]) => `<a href="tel:${t}">${l}</a>`).join('<br>')}<br><a href="mailto:${SHOP.email}">${SHOP.email}</a></div>
    <div><b>Open</b><br>${SHOP.hours}<br>${SHOP.days}</div>
  </div>
  <div class="links">${foot}</div>
  <p class="small">© 2026 ${SHOP.name}, Kovur. Proprietor: ${SHOP.owner}.</p>
</div></footer>
</body>
</html>
`;
}

const ticks = (lines) =>
  `<ul class="ticks">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;

function washCard(id) {
  const c = card(`${id}--small`);
  const row = SIZES.map(
    ([size, label]) =>
      `<tr><td>${label}</td><td class="num">${rupees(price(`${id}--${size}`))}</td></tr>`,
  ).join('');
  return `<article class="card${c.card.popular ? ' popular' : ''}">
  ${c.card.popular ? '<span class="badge">Most popular</span>' : ''}
  <h3>${esc(c.title)}</h3>
  <p class="sub">${esc(c.card.subtitle)}</p>
  ${ticks(c.card.lines)}
  <table class="prices">${row}</table>
  <p class="time">${esc(c.card.footer)}</p>
</article>`;
}

function bikeCard(id) {
  const c = card(`${id}--bike`);
  return `<article class="card${c.card.popular ? ' popular' : ''}">
  ${c.card.popular ? '<span class="badge">Most popular</span>' : ''}
  <h3>${esc(c.title)}</h3>
  <p class="sub">${esc(c.card.subtitle)}</p>
  ${ticks(c.card.lines)}
  <p class="one-price">${rupees(price(`${id}--bike`))}</p>
  <p class="time">${esc(c.card.footer)}</p>
</article>`;
}

function planCard(id) {
  const c = card(`${id}--small`);
  const row = SIZES.map(
    ([size, label]) =>
      `<tr><td>${label}</td><td class="num">${rupees(price(`${id}--${size}`))}</td></tr>`,
  ).join('');
  return `<article class="card${c.card.popular ? ' popular' : ''}">
  ${c.card.popular ? '<span class="badge">Best value</span>' : ''}
  <h3>${esc(c.title)}</h3>
  ${ticks(c.card.lines.filter((l) => !/^Just ₹/.test(l)))}
  <table class="prices">${row}</table>
</article>`;
}

const CARD_SIZES = { S: 'Hatchback', M: 'Sedan / Compact SUV', L: 'SUV / 7-seater' };
function memberCard(c) {
  const row = c.prices.map((p) => `<tr><td>${CARD_SIZES[p.size]}</td><td class="num">₹${(p.price / 100).toLocaleString('en-IN')}</td></tr>`).join('');
  return `<article class="card tier ${esc(c.tier)}">
  <h3>${esc(c.name)} <span class="chip">${esc(c.colour)}</span></h3>
  <p class="sub">${c.washesTotal} washes · ${c.months === 12 ? 'valid 1 year' : `valid ${c.months} months`}</p>
  ${ticks(c.washes.map((w) => `${w.count} ${w.name}${w.count > 1 ? 'es' : ''}`))}
  <table class="prices">${row}</table>
</article>`;
}

// ─── Pages ───────────────────────────────────────────────────────────────────
const sizesNote = SIZES.map(([, label, eg]) => `<b>${label}</b>: ${eg}`).join(' · ');

const home = page(
  'index.html',
  `${SHOP.name} · Car & bike wash in Kovur`,
  `${SHOP.name}, Kovur: careful car and bike washes on a lift, membership cards. Near the highway by the Sai Baba Temple. Open every day, 8 AM – 7 PM.`,
  `
<section class="intro">
  <div class="facts">
    <div><span class="k">Where</span>${esc(SHOP.address[0])}, ${esc(SHOP.address[1])}, Kovur</div>
    <div><span class="k">When</span>${SHOP.hours} · ${SHOP.days}</div>
    <div><span class="k">Call</span><a href="tel:${SHOP.phones[0][1]}">${SHOP.phones[0][0]}</a></div>
  </div>
</section>

<section id="prices">
  <h2>Car washes <span class="te">కార్ వాష్</span></h2>
  <p class="lead">Prices by car size. ${sizesNote}.</p>
  <div class="grid">${washes.map(washCard).join('')}</div>
</section>

<section>
  <h2>Bikes &amp; scooters <span class="te">బైక్ &amp; స్కూటర్ వాష్</span></h2>
  <div class="grid">${bikeWashes.map(bikeCard).join('')}</div>
</section>

${
  memberCards.length
    ? `<section id="cards">
  <h2>Membership cards <span class="te">మెంబర్‌షిప్ కార్డ్‌లు</span></h2>
  <p class="lead">Pay once and every wash costs less. One card can be used by up to 4 cars at home: the biggest car sets the price, and smaller cars earn credit for your next card. Buy it at our counter.</p>
  <div class="grid">${memberCards.map(memberCard).join('')}</div>
</section>`
    : ''
}
${
  plans.length
    ? `<section>
  <h2>Wash plans <span class="te">వాష్ ప్లాన్‌లు</span></h2>
  <p class="lead">Pay once for 4 washes and save. Ask at the counter or on WhatsApp.</p>
  <div class="grid">${plans.map(planCard).join('')}</div>
</section>`
    : ''
}

<section class="how">
  <h2>How it works <span class="te">ఎలా పనిచేస్తుంది</span></h2>
  <ol class="steps">
    <li><b>Drive in</b> any time we are open, or message us on WhatsApp first.</li>
    <li><b>Choose your wash</b> at the counter. The price is fixed by your car's size, as listed above.</li>
    <li><b>We message you on WhatsApp</b> when your car is ready, with the bill.</li>
    <li><b>Pay</b> at the counter by UPI (scan our QR) or cash when you collect your vehicle.</li>
  </ol>
  <p class="cta"><a class="btn" href="${SHOP.whatsapp}">Message us on WhatsApp</a> <a class="btn ghost" href="${SHOP.maps}">Directions</a></p>
</section>

<p class="small">All prices are in Indian Rupees and include all taxes. Prices may change; the price on your bill is the one shown at the counter when you book.</p>
`,
  {
    hero: `<div class="hero"><div class="wrap">
  <p class="kicker">Car &amp; bike wash · Kovur</p>
  <h1>A careful wash, <em>every time.</em></h1>
  <p class="te-hero">కోవూరులో మీ కారు, బైక్‌కి జాగ్రత్తగా వాష్</p>
  <p class="lede">Foam, hand wash, vacuum and shine, on a lift. Walk in, or message us on WhatsApp.</p>
  <p class="cta"><a class="btn gold" href="#prices">See prices</a> <a class="btn light" href="${SHOP.whatsapp}">WhatsApp</a></p>
</div></div>`,
  },
);

const contact = page(
  'contact.html',
  `Contact · ${SHOP.name}`,
  `Address, phone, WhatsApp, email and opening hours of ${SHOP.name}, Kovur.`,
  `
<h1 class="page">Contact us <span class="te">మమ్మల్ని సంప్రదించండి</span></h1>
<div class="grid two">
  <article class="card">
    <h3>Visit</h3>
    <p>${SHOP.address.map(esc).join('<br>')}</p>
    <p><a class="btn" href="${SHOP.maps}">Open in Google Maps</a></p>
  </article>
  <article class="card">
    <h3>Call or WhatsApp</h3>
    <p>${SHOP.phones.map(([l, t]) => `<a href="tel:${t}">${l}</a>`).join('<br>')}</p>
    <p>Email: <a href="mailto:${SHOP.email}">${SHOP.email}</a></p>
    <p><a class="btn" href="${SHOP.whatsapp}">Message on WhatsApp</a></p>
  </article>
  <article class="card">
    <h3>Opening hours</h3>
    <p>${SHOP.hours}<br>${SHOP.days}</p>
  </article>
  <article class="card">
    <h3>Questions about a payment?</h3>
    <p>Send us your car number, the date and the amount on WhatsApp or by email. We reply within 1 working day.</p>
  </article>
</div>
<p class="small">${SHOP.name} is a proprietorship of ${SHOP.owner}, Kovur, Andhra Pradesh.</p>
`,
);

const legal = (file, title, intro, sections) =>
  page(
    file,
    `${title} · ${SHOP.name}`,
    `${title} of ${SHOP.name}, Kovur.`,
    `
<h1 class="page">${esc(title)}</h1>
<p class="small">Last updated: ${UPDATED}</p>
<div class="legal">
<p>${intro}</p>
${sections.map(([h, ...ps]) => `<h2>${h}</h2>${ps.map((p) => (Array.isArray(p) ? `<ul>${p.map((li) => `<li>${li}</li>`).join('')}</ul>` : `<p>${p}</p>`)).join('')}`).join('\n')}
<h2>Contact</h2>
<p>${SHOP.name}, ${SHOP.address.map(esc).join(', ')}. Phone / WhatsApp <a href="tel:${SHOP.phones[0][1]}">${SHOP.phones[0][0]}</a>, email <a href="mailto:${SHOP.email}">${SHOP.email}</a>.</p>
</div>
`,
  );

const terms = legal(
  'terms.html',
  'Terms & Conditions',
  `These terms apply when you use the services of ${SHOP.name} (“we”, “us”), a car and bike wash in Kovur run by ${SHOP.owner} as a sole proprietor, at our shop, on WhatsApp, or through this website. By booking a wash, buying a wash plan or paying us, you agree to them.`,
  [
    [
      'Our services',
      'We wash and clean cars, bikes and scooters at our shop in Kovur, as described on our <a href="index.html#prices">price list</a>. All work is done at our shop; we do not come to your home.',
    ],
    [
      'Prices and payment',
      'Prices are in Indian Rupees and include all taxes. The price depends on the vehicle size and the service chosen. The amount on your bill is final for that visit.',
      'You pay at the counter when you collect your vehicle, by UPI (scanning our shop QR code) or in cash. UPI payments go through your own UPI app and bank; we never see or store your UPI PIN or bank details.',
    ],
    [
      'Membership cards',
      'A membership card is a prepaid pack of washes for the cars registered on it (up to 4 cars at one home), used before its last day. Each car can have one card wash a day. The price is set by the biggest car on the card. A bigger car added later pays the difference. A smaller car’s wash earns credit, which only comes off your next card and ends 3 months after the card it came from. Credit is never paid in cash. Taxis, company cars and dealer cars cannot be registered. A lost card can be replaced for ₹100; its washes stay safe. Cards are not refundable.',
    ],
    [
      'Founder cards',
      'There are 50 Founder cards, numbered 01 to 50. A Founder card holds 16 washes for the price of the Gold, Black or Platinum card you choose, used within 1 year. Renew it within 30 days after its last wash or its last day, whichever comes first, and it holds 16 washes again, each time, for as long as you keep renewing and we run the car wash. Each renewal is at that day’s price. Renewed later than that, it holds the usual number of washes and the Founder offer ends. It is only for the cars registered on it (up to 4) and cannot be sold or given to anyone else. A lost card is printed again for ₹100. Everything said above about membership cards applies too.',
    ],
    [
      'Wash plans',
      'A wash plan is a prepaid pack of washes for one vehicle, used within the period printed on your bill. Plans are for the registered vehicle only and cannot be moved to another vehicle or person, or exchanged for cash, except as set out in our <a href="refunds.html">Refund &amp; Cancellation Policy</a>.',
    ],
    [
      'Your vehicle',
      'Please remove cash, jewellery, documents and other valuables before handing over your vehicle. We are not responsible for loose items left inside.',
      'Tell us before the wash about any existing damage, loose parts, aftermarket fittings, or water leaks. We take care with every vehicle, but we cannot be responsible for damage that was already there, for parts that were already loose or faulty, or for water entering through faulty seals.',
      'If you believe we damaged your vehicle, show it to us before you leave the shop so we can check it together. We will look into every complaint fairly.',
    ],
    [
      'Collection',
      'We message you on WhatsApp when your vehicle is ready. Please collect it before we close that day.',
    ],
    [
      'Changes',
      'We may update our prices, services and these terms. The version on this website on the day of your visit applies.',
    ],
    [
      'Law',
      'These terms are governed by the laws of India. Any dispute is subject to the courts at Nellore, Andhra Pradesh.',
    ],
  ],
);

const privacy = legal(
  'privacy.html',
  'Privacy Policy',
  `This policy explains what ${SHOP.name} collects about you and how we use it.`,
  [
    [
      'What we collect',
      [
        'Your name and mobile number.',
        'Your vehicle number, make, model and size.',
        'The services you had, your bills and payments, and any wash plan or loyalty stamps.',
        'Messages you send us on WhatsApp, including photos you share.',
        'Before and after photos of your vehicle that our staff may take at the shop.',
      ],
    ],
    [
      'How we use it',
      [
        'To do the wash you asked for and keep a record of it.',
        'To send you WhatsApp messages about your wash: that it is ready, your bill, your payment receipt, and reminders about your plan.',
        'With your permission, an occasional offer or reminder for your next wash. You can stop these at any time by telling us on WhatsApp.',
        'To answer your questions and complaints.',
      ],
    ],
    [
      'Payments',
      'When you pay by UPI, the payment is made in your own UPI app and goes through your bank to ours. We see only what our bank shows us (the amount, a reference and the payer name). We never see or store your UPI PIN or bank login.',
    ],
    [
      'Who we share it with',
      'We do not sell your data. We share it only with the services we need to run the shop: WhatsApp (Meta) to message you, and our cloud provider where our records are stored securely in encrypted form. We may also share it if the law requires.',
    ],
    [
      'How long we keep it',
      'We keep your records as long as you are our customer, and bills for as long as tax law requires. You can ask us to delete your data that we do not have to keep by law.',
    ],
    [
      'Your choices',
      'You can ask to see, correct or delete your data, or to stop messages, on WhatsApp or by email. We reply within 7 working days.',
    ],
  ],
);

const refunds = legal(
  'refunds.html',
  'Refund & Cancellation Policy',
  `We want you to be happy with every wash. This policy explains cancellations and refunds at ${SHOP.name}.`,
  [
    [
      'Cancelling a wash',
      'You can cancel a wash any time before we start work on your vehicle. If you already paid, we refund the full amount.',
      'Once the wash has started, it cannot be cancelled.',
    ],
    [
      'Not happy with a wash?',
      'Please check your vehicle before you leave and tell us anything we missed. We will redo that part free, right away. If something comes up later, message us on WhatsApp within 24 hours with photos, and we will make it right.',
    ],
    [
      'Membership cards and wash plans',
      'Membership cards and wash plans are prepaid and are not refundable. Please use your washes before the last day; unused washes end then.',
    ],
    [
      'Paid twice or paid the wrong amount?',
      'If you paid more than your bill, or paid twice by mistake, tell us with the payment reference. We refund the extra amount in full.',
    ],
    [
      'How refunds are paid',
      'Refunds go back the same way you paid: UPI payments to the same UPI ID, and cash payments in cash at the shop.',
      'We pay a refund within 2 working days of approving it.',
    ],
    [
      'How to ask',
      `Message us on WhatsApp at ${SHOP.phones[0][0]} or email <a href="mailto:${SHOP.email}">${SHOP.email}</a> with your vehicle number, the date and the payment reference.`,
    ],
  ],
);

const service = legal(
  'service-policy.html',
  'Service Delivery Policy',
  `${SHOP.name} sells services, not goods: nothing is shipped or delivered to you.`,
  [
    [
      'Where and when',
      `All washes are done at our shop: ${SHOP.address.map(esc).join(', ')}. We are open every day, ${SHOP.hours}.`,
    ],
    [
      'How long it takes',
      'Each wash on our price list shows about how long it takes, usually 25 to 50 minutes. On busy days there may be a short wait before we start; we tell you at the counter.',
    ],
    [
      'When the service is complete',
      'The service is complete when we hand your vehicle back to you. We message you on WhatsApp when it is ready, along with the bill.',
    ],
    [
      'Payment',
      'You pay at the counter, by UPI or cash, when you collect your vehicle. There is no shipping or delivery charge.',
    ],
  ],
);

// ─── Style ───────────────────────────────────────────────────────────────────
const css = `
:root { --night:#060A22; --deep:#0C1442; --indigo:#1B2878; --mid:#3A4DB0; --bright:#5468D4; --soft:#9BAEF5; --mist:#C4CCF0; --pale:#E8ECFF;
  --surface:#F4F6FF; --ink:#0F1743; --slate:#4A5280; --border:#E2E7FB; --gold:#F0CF8E; --goldDeep:#B07C2C; --goldInk:#4D2F00; }
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body { margin: 0; font-family: "Avenir Next", "Segoe UI", Roboto, "Noto Sans", "Noto Sans Telugu", system-ui, sans-serif; color: var(--ink); background: var(--surface); line-height: 1.55; }
a { color: var(--mid); }
.wrap { max-width: 1080px; margin: 0 auto; padding: 0 20px; }
.top { background: linear-gradient(172deg, #1F2E86 0%, #0E1650 55%, #05081C 100%); color: #fff; }
.bar { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-top: 14px; padding-bottom: 14px; flex-wrap: wrap; }
.logo img { display: block; height: 52px; width: auto; }
nav { display: flex; gap: 20px; }
nav a { color: var(--mist); text-decoration: none; font-weight: 600; }
nav a:hover { color: #fff; }
.hero { padding: 40px 0 56px; }
.kicker { letter-spacing: .18em; text-transform: uppercase; font-size: 13px; color: var(--gold); margin: 0 0 8px; font-weight: 600; }
h1 { font-family: Didot, "Bodoni 72", Georgia, serif; font-weight: 400; font-size: clamp(34px, 6vw, 58px); line-height: 1.1; margin: 0; }
h1 em { color: #EBC97F; }
.te-hero { color: var(--gold); font-size: 18px; margin: 10px 0 0; }
.lede { color: var(--mist); font-size: 18px; max-width: 560px; }
.btn { display: inline-block; padding: 12px 20px; border-radius: 999px; background: var(--indigo); color: #fff; font-weight: 700; text-decoration: none; margin: 4px 8px 4px 0; }
.btn.gold { background: linear-gradient(180deg, #F8E2B0, #E2BD76); color: var(--goldInk); }
.btn.light { background: rgba(255,255,255,.12); color: #fff; border: 1px solid rgba(255,255,255,.35); }
.btn.ghost { background: #fff; color: var(--indigo); border: 1px solid var(--mist); }
.intro { margin-top: -28px; }
.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr)); gap: 12px; background: #fff; border: 1px solid var(--border); border-radius: 18px; padding: 18px 20px; box-shadow: 0 10px 30px rgba(12,20,66,.08); }
.facts .k { display: block; font-size: 12px; letter-spacing: .14em; text-transform: uppercase; color: var(--slate); }
section { margin: 48px 0; }
h2 { font-size: 26px; margin: 0 0 6px; color: var(--indigo); }
.te { font-size: 16px; color: var(--slate); font-weight: 500; margin-left: 8px; }
.lead { color: var(--slate); margin: 0 0 18px; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(270px, 100%), 1fr)); gap: 16px; }
.grid.two { grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); }
.card { position: relative; background: #fff; border: 1px solid var(--border); border-radius: 18px; padding: 20px; }
.card.popular { border: 2px solid #E2BD76; }
.badge { position: absolute; top: -12px; right: 16px; background: linear-gradient(180deg, #F8E2B0, #E2BD76); color: var(--goldInk); font-size: 12px; font-weight: 700; padding: 3px 10px; border-radius: 999px; }
.card h3 { margin: 0 0 4px; font-size: 20px; color: var(--indigo); }
.sub { color: var(--slate); margin: 0 0 10px; }
.ticks { list-style: none; padding: 0; margin: 0 0 14px; }
.ticks li { padding-left: 22px; position: relative; margin: 4px 0; font-size: 15px; }
.ticks li::before { content: "✓"; position: absolute; left: 0; color: var(--mid); font-weight: 700; }
.prices { width: 100%; border-collapse: collapse; }
.prices td { padding: 7px 0; border-top: 1px solid var(--border); }
.num { text-align: right; font-weight: 700; font-size: 17px; }
.one-price { font-size: 26px; font-weight: 700; margin: 0; color: var(--indigo); }
.time { color: var(--slate); font-size: 13px; margin: 10px 0 0; }
.steps { padding-left: 20px; }
.steps li { margin: 8px 0; }
.small { color: var(--slate); font-size: 13px; }
h1.page { font-family: inherit; font-weight: 700; font-size: 32px; color: var(--indigo); margin: 36px 0 4px; }
.legal { background: #fff; border: 1px solid var(--border); border-radius: 18px; padding: 8px 24px 20px; margin: 16px 0 40px; }
.legal h2 { font-size: 19px; margin: 22px 0 6px; }
.foot { background: var(--deep); color: var(--mist); padding: 32px 0 20px; margin-top: 56px; font-size: 14px; }
.foot b { color: #fff; }
.foot a { color: var(--gold); text-decoration: none; }
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr)); gap: 20px; }
.links { display: flex; flex-wrap: wrap; gap: 8px 20px; margin: 22px 0 8px; padding-top: 16px; border-top: 1px solid rgba(196,204,240,.2); }
.foot .small { color: var(--soft); }
.tier { border-top: 6px solid var(--tier); }
.tier.blue { --tier: #2B4CC4; } .tier.gold { --tier: #D9AE57; } .tier.black { --tier: #1A1B22; } .tier.platinum { --tier: #A9B2C3; }
.chip { font-size: 12px; font-weight: 700; padding: 2px 10px; border-radius: 999px; background: var(--pale); color: var(--indigo); vertical-align: middle; }
body { overflow-wrap: anywhere; }
@media (max-width: 560px) { nav { gap: 14px; font-size: 15px; } .logo img { height: 40px; } .hero { padding: 24px 0 48px; } }
`;

// ─── A card's own page ───────────────────────────────────────────────────────
// What a card's QR code opens (/c/<code>): washes left, the last day and any credit. One page for
// every card (worker.js serves it); it asks the API for the card in the address. Never a name,
// number or vehicle: anyone holding the card can open it.
const cardPage = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>Your wash card · ${SHOP.name}</title>
<link rel="icon" href="/mark.svg" type="image/svg+xml">
<link rel="stylesheet" href="/card.css">
</head>
<body>
<header><img src="/logo.svg" alt="${SHOP.name}" width="190" height="56"></header>
<main id="card" aria-live="polite"><div class="wait"><span></span>Checking your card…</div></main>
<noscript><p class="note">Please call us on ${SHOP.phones[0][0]} to know your washes left.</p></noscript>
<footer>
  <div class="actions">
    <a class="btn gold" href="${SHOP.whatsapp}">WhatsApp</a>
    <a class="btn" href="tel:${SHOP.phones[0][1]}">Call</a>
    <a class="btn" href="${SHOP.maps}">Directions</a>
  </div>
  <p>${SHOP.hours} · ${SHOP.days}<br>${SHOP.address[0]}, Kovur</p>
</footer>
<script src="/card.js"></script>
</body>
</html>
`;

const cardJs = `'use strict';
(function () {
  var box = document.getElementById('card');
  var code = decodeURIComponent(location.pathname.split('/')[2] || '').toUpperCase();
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function day(iso) {
    var p = iso.split('-').map(Number);
    return p[2] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][p[1] - 1] + ' ' + p[0];
  }
  function rupees(paise) { return '\\u20B9' + (paise / 100).toLocaleString('en-IN'); }
  function show(nodes) { box.replaceChildren.apply(box, nodes); }
  function message(title, text, retry) {
    var m = el('section', 'panel message');
    m.append(el('h1', '', title), el('p', '', text));
    if (retry) { var b = el('button', 'btn gold', 'Try again'); b.onclick = load; m.append(b); }
    return m;
  }
  function face(c) {
    var f = el('section', 'face ' + (c.founder ? 'founder' : c.tier));
    f.append(el('span', 'name', c.name), el('span', 'number', c.label));
    return f;
  }
  function plan(c) {
    var p = el('section', 'panel');
    var big = el('p', 'big');
    big.append(el('b', '', String(c.washesLeft)), el('span', '', 'of ' + c.washesTotal + ' washes left'));
    p.append(big);
    c.washes.forEach(function (w) {
      var row = el('div', 'row');
      var dots = el('span', 'dots');
      dots.setAttribute('aria-hidden', 'true');
      for (var i = 0; i < w.total; i++) dots.append(el('i', i < w.left ? 'on' : ''));
      row.append(el('b', '', w.name), el('span', 'count', w.left + ' of ' + w.total), dots);
      p.append(row);
    });
    if (c.endsOn) {
      var end = el('p', 'line');
      end.append(el('span', '', c.state === 'ended' ? 'Ended on' : 'Use before'), el('b', '', day(c.endsOn)));
      p.append(end);
    }
    if (c.credit > 0) {
      var cr = el('p', 'line credit');
      cr.append(el('span', '', 'Credit for your next card'), el('b', '', rupees(c.credit)));
      p.append(cr);
      if (c.creditUseBy) p.append(el('p', 'note', 'Take your next card by ' + day(c.creditUseBy) + ' to use it.'));
    }
    return p;
  }
  function again(c) {
    if (!c.founder) return 'Renew this same card at our counter.';
    if (c.founder.keeps && c.founder.renewBy) return 'Renew this same card by ' + day(c.founder.renewBy) + ' and get 16 washes again.';
    return 'Your Founder offer has ended. You can still renew this same card at our counter.';
  }
  function render(c) {
    if (c.state === 'new') return show([face(c), message('Not in use yet', (c.founder ? 'Pay for 10 washes, get 16. ' : '') + 'This card starts when you buy it at our counter.')]);
    if (c.state === 'blocked') return show([face(c), message('Please contact us', 'This card is stopped. If it is yours, call us or come to the counter.')]);
    var out = [face(c), plan(c)];
    if (c.state === 'finished') out.push(message('All washes used', 'Thank you! ' + again(c)));
    if (c.state === 'ended') out.push(message('This card has ended', again(c)));
    show(out);
  }
  function load() {
    show([el('div', 'wait', 'Checking your card\\u2026')]);
    fetch('${API}/c/' + encodeURIComponent(code), { cache: 'no-store' })
      .then(function (r) {
        if (r.status === 404) return show([message('Card not found', 'Please scan the QR on your card again, or call us.')]);
        if (r.status === 429) return show([message('One moment', 'Please try again in a few minutes.', true)]);
        if (!r.ok) throw new Error(String(r.status));
        return r.json().then(render);
      })
      .catch(function () { show([message('Could not check your card', 'Please check your internet and try again.', true)]); });
  }
  load();
})();
`;

const cardCss = `
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; font-family: "Avenir Next", "Segoe UI", Roboto, "Noto Sans", system-ui, sans-serif; line-height: 1.5; color: #0F1743; background: linear-gradient(172deg, #1F2E86 0, #0E1650 300px, #F4F6FF 300px); }
header { padding: 22px 20px 14px; text-align: center; }
header img { height: 48px; width: auto; }
main, footer { max-width: 440px; margin: 0 auto; padding: 0 18px; }
.face { aspect-ratio: 85.6 / 54; border-radius: 18px; padding: 22px; display: flex; flex-direction: column; justify-content: space-between; color: #fff; box-shadow: 0 16px 40px rgba(6,10,34,.35); }
.face.blue { background: linear-gradient(135deg, #3E62E0, #14226F); }
.face.gold { background: linear-gradient(135deg, #F6DE9F, #C08E33); color: #3A2600; }
.face.black { background: linear-gradient(135deg, #3A3C47, #08080B); }
.face.platinum { background: linear-gradient(135deg, #EEF1F6, #98A2B5); color: #1C2333; }
.face.founder { background: linear-gradient(135deg, #FFFFFF, #D9DFFA); color: #141C5A; }
.name { font-size: 28px; font-weight: 700; }
.number { font-size: 22px; letter-spacing: .12em; font-variant-numeric: tabular-nums; }
.panel { background: #fff; border: 1px solid #E2E7FB; border-radius: 18px; padding: 20px; margin: 16px 0; box-shadow: 0 8px 24px rgba(12,20,66,.08); }
.big { display: flex; align-items: baseline; gap: 10px; margin: 0 0 8px; font-size: 18px; color: #4A5280; }
.big b { font-size: 52px; line-height: 1; color: #1B2878; }
.row { display: grid; grid-template-columns: 1fr auto; gap: 4px 12px; padding: 12px 0; border-top: 1px solid #E2E7FB; }
.count { color: #4A5280; }
.dots { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 6px; }
.dots i { width: 16px; height: 16px; border-radius: 50%; border: 2px solid #C4CCF0; }
.dots i.on { background: #3A4DB0; border-color: #3A4DB0; }
.line { display: flex; justify-content: space-between; gap: 12px; margin: 0; padding: 12px 0; border-top: 1px solid #E2E7FB; }
.credit { background: #FFF7E3; border: 0; border-radius: 12px; padding: 12px 14px; margin-top: 4px; }
.message h1 { font-size: 20px; margin: 0 0 4px; color: #1B2878; }
.message p { margin: 0; color: #4A5280; }
.message .btn { margin-top: 14px; }
.wait { background: #fff; border-radius: 18px; padding: 60px 20px; text-align: center; color: #4A5280; }
.note { color: #4A5280; font-size: 14px; margin: 8px 0 0; text-align: center; }
.actions { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.btn { font: inherit; font-weight: 700; font-size: 15px; text-align: center; text-decoration: none; padding: 13px 8px; border-radius: 999px; border: 1px solid #C4CCF0; background: #fff; color: #1B2878; cursor: pointer; }
.btn.gold { background: linear-gradient(180deg, #F8E2B0, #E2BD76); border-color: #E2BD76; color: #4D2F00; }
.message .btn { padding: 11px 22px; }
footer { text-align: center; color: #4A5280; font-size: 14px; padding-bottom: 30px; }
`;

// ─── Write ───────────────────────────────────────────────────────────────────
const files = {
  'index.html': home,
  'contact.html': contact,
  'terms.html': terms,
  'privacy.html': privacy,
  'refunds.html': refunds,
  'service-policy.html': service,
  'site.css': css,
  'card.html': cardPage,
  'card.js': cardJs,
  'card.css': cardCss,
  'robots.txt': 'User-agent: *\nDisallow: /c/\nAllow: /\n',
  '404.html': page(
    '404.html',
    `Page not found · ${SHOP.name}`,
    'Page not found.',
    `<h1 class="page">Page not found</h1><p>That page isn't here. <a href="index.html">Go to the home page</a>.</p>`,
  ),
};
for (const [name, text] of Object.entries(files)) {
  const hit = text.match(SECRET);
  if (hit) throw new Error(`${name} names a supplier ("${hit[0]}"): use the SMW code name.`);
}
rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
for (const [name, text] of Object.entries(files)) writeFileSync(join(DIST, name), text);
const LOGO = join(ROOT, 'branding/sri-mana-wash-logo');
copyFileSync(join(LOGO, 'sri-mana-wash-horizontal-on-dark.svg'), join(DIST, 'logo.svg'));
copyFileSync(join(LOGO, 'sri-mana-wash-mark.svg'), join(DIST, 'mark.svg'));
console.log(
  `Built ${Object.keys(files).length + 2} files in website/dist (${washes.length} car washes, ${bikeWashes.length} bike washes, ${plans.length} plans, ${memberCards.length} membership cards).`,
);

if (process.argv.includes('--deploy')) {
  execFileSync('npx', ['wrangler', 'deploy'], { cwd: HERE, stdio: 'inherit' });
}
