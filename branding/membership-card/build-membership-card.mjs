// Builds the membership cards, one colour per plan, front and back, as print-ready SVGs, plus one
// preview sheet with all eight faces.
//   PYTHON=/path/to/python-with-fonttools node branding/membership-card/build-membership-card.mjs
//
// Colour = plan, like bank-card levels, so people want the next card up:
//   blue = Smart 6, gold = Smart 12 (the one to push), black = Basic 12, platinum = Premium 12.
// One design per plan fits every vehicle size: the app knows the size and the price.
// Card: CR80 (85.6 × 54 mm, bank-card size) with 3 mm bleed on every side, 1 unit = 0.1 mm, so the file
// is 916 × 600 units and the trim line sits 30 units in. Corners are rounded by the printer's die.
// Front: the shop's logo, the colour name, the plan in big letters with what's in it and its free
// washes, a short line, and the card's QR code with its number. Nothing is written on the card by hand:
// the QR finds the card and the app shows the vehicle.
// Back: the rules, two small QR codes (Google review and the shop on Google Maps), and how to reach us.
// The QR on these design files is a sample (card 0001). A real print run gets one number and one QR per
// card, https://manawashmanager.com/c/<card code>, from the same layout:
//   ... build-membership-card.mjs --batch "Cards" blue=100@1001 gold=100@2001 black=100@3001 platinum=100@4001
// (count@first number). It writes an SVG per face and A4 sheets as PDF, four cards to a sheet.
// The codes are random and kept in that batch's card-list.csv, outside this repo (it is public; a code
// opens a member's card). Running a batch again reuses its list, so a printed card never changes.
// All lettering is outlined (branding/card/outline-text.py), so the files print with no fonts.
// Version 2 (after the first test print): local PVC printing blurs fine strokes and low-contrast text,
// so every line is Avenir Next Demi/Bold at 6 pt or more (21 units = 2.1 mm ≈ 6 pt), the card is a
// soft even gradient with no sheen, wave lines or grain, and the free-washes badge is solid.

import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import qrcode from 'qrcode-generator';
import sharp from 'sharp';
import { outputDir } from '../lib/output.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = outputDir(HERE);
const PYTHON = process.env.PYTHON || 'python3';

const SAMPLE = { no: 'MW 0001', code: 'S7K2QX' };
const cardUrl = (code) => `https://manawashmanager.com/c/${code}`;
const REVIEW_URL = 'https://g.page/r/CbcnHephqumTEBM/review';
const MAPS_URL = 'https://maps.google.com/?cid=10658237330665318327'; // Sri Mana Wash on Google Maps

const BLEED = 30;
const TRIM_W = 856;
const TRIM_H = 540;
const W = TRIM_W + BLEED * 2;
const H = TRIM_H + BLEED * 2;
const L = BLEED + 40; // safe left / top: 4 mm inside the cut
const T0 = BLEED + 36;
const RT = W - BLEED - 40; // safe right
const B0 = H - BLEED - 34; // safe bottom

const n = (v) => String(Math.round(v * 100) / 100);

// ---------- the four cards ----------
/**
 * bg: three stops, top-left to bottom-right. ink: main lettering. soft: second lettering and lines.
 * accent: the rule bullets. dark: true when the card is dark (white lettering).
 */
const SMART_RULE = 'Pick Express or Basic each visit.';
const TIERS = {
  blue: {
    name: 'BLUE', plan: 'SMART 6', detail: '3 Express + 3 Basic · 6 months', free: 'PAY FOR 5, GET 6', rule: SMART_RULE, dark: true,
    bg: ['#2A62CF', '#1C4AA8', '#123580'], ink: '#FFFFFF', soft: '#E1EBFF', accent: '#9CC6FF',
    panel: '#FFFFFF', qrInk: '#0B1F55', glow: 0.3, shade: 0.22, ghost: 0.07, wave: 0.45,
  },
  gold: {
    name: 'GOLD', plan: 'SMART 12', detail: '6 Express + 6 Basic · 1 year', free: 'PAY FOR 10, GET 12', rule: SMART_RULE, dark: false,
    bg: ['#F6DC9C', '#E9C276', '#D6A65A'], ink: '#231603', soft: '#3A2808', accent: '#7A5418',
    panel: '#FFFDF6', qrInk: '#231603', glow: 0.55, shade: 0.12, ghost: 0.07, wave: 0.4,
  },
  black: {
    name: 'BLACK', plan: 'BASIC 12', detail: '11 Basic + 1 Express · 1 year', free: 'PAY FOR 10, GET 12',
    rule: SMART_RULE, dark: true,
    bg: ['#33343B', '#222328', '#141518'], ink: '#FFFFFF', soft: '#E4E7EE', accent: '#B4BAC8',
    panel: '#FFFFFF', qrInk: '#0C0D12', glow: 0.16, shade: 0.3, ghost: 0.08, wave: 0.4,
  },
  platinum: {
    name: 'PLATINUM', plan: 'PREMIUM 12', detail: '12 Premium Washes · 1 year', free: 'PAY FOR 10, GET 12',
    rule: 'Every wash is a Premium Wash.', dark: false,
    bg: ['#E3E6EE', '#C9CED9', '#A9B0C1'], ink: '#111842', soft: '#20284E', accent: '#4F587C',
    panel: '#FFFFFF', qrInk: '#111842', glow: 0.6, shade: 0.12, ghost: 0.07, wave: 0.4,
  },
};

// ---------- lettering ----------
const SUP = '/System/Library/Fonts/Supplemental';
const DIDOT = `${SUP}/Didot.ttc`;
const AVENIR = '/System/Library/Fonts/Avenir Next.ttc';
// Avenir Next faces: 0 Bold, 2 Demi Bold, 5 Medium, 7 Regular (as build-card.mjs uses them).
const BOLD = 0;
const DEMI = 2;
const MED = 5;
const REG = 7;

const RULES = [
  'Only for your registered cars.',
  null, // the plan's own rule (TIERS[*].rule)
  'Use your washes before it ends.',
  'Other services cost extra.',
  'Smaller car? You earn credit.',
  'Credit: next card only, 3 months.',
  'No refunds. New car? Ask us.',
];

// ---------- numbered print run (--batch) ----------
const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O or 1/I
const LIST = 'card-list.csv';
const readList = (file) =>
  readFileSync(file, 'utf8').trim().split('\n').slice(1).map((row) => {
    const [no, tier, , code] = row.split(',');
    return { no, tier, code };
  });
function loadBatch() {
  const at = process.argv.indexOf('--batch');
  if (at < 0) return null;
  const [name, ...counts] = process.argv.slice(at + 1);
  if (!name) throw new Error('--batch needs a name');
  const dir = join(OUT, name);
  const file = join(dir, LIST);
  if (existsSync(file)) return { dir, cards: readList(file) };
  // carry on after every card of the earlier batches
  const before = readdirSync(OUT, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(OUT, d.name, LIST)))
    .flatMap((d) => readList(join(OUT, d.name, LIST)));
  const used = new Set([SAMPLE.code, ...before.map((c) => c.code)]);
  const taken = new Set(before.map((c) => c.no));
  const cards = [];
  for (const c of counts) {
    const [, tier, count, first] = c.match(/^(\w+)=(\d+)@(\d+)$/) ?? [];
    if (!TIERS[tier] || !(Number(count) > 0)) throw new Error(`bad count: ${c} (like blue=100@1001)`);
    for (let i = 0; i < Number(count); i++) {
      const no = `MW ${String(Number(first) + i).padStart(4, '0')}`;
      if (taken.has(no)) throw new Error(`${no} is already on another card`);
      taken.add(no);
      let code;
      do code = Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
      while (used.has(code));
      used.add(code);
      cards.push({ no, tier, code });
    }
  }
  if (!cards.length) throw new Error('--batch needs counts, like blue=100@1001');
  mkdirSync(dir, { recursive: true });
  const rows = cards.map((c) => [c.no, c.tier, TIERS[c.tier].plan, c.code, cardUrl(c.code)].join(','));
  writeFileSync(file, ['number,colour,plan,code,qr', ...rows].join('\n') + '\n', { mode: 0o600 });
  return { dir, cards };
}
const BATCH = loadBatch();

const TEXT = [
  ...(BATCH?.cards ?? []).map((c) => ({ id: `no-${c.no}`, font: AVENIR, index: BOLD, text: c.no, size: 46, tracking: 0.14 })),
  { id: 'cardNo', font: AVENIR, index: BOLD, text: SAMPLE.no, size: 46, tracking: 0.14 },
  { id: 'cardNoLabel', font: AVENIR, index: DEMI, text: 'MEMBER NO.', size: 21, tracking: 0.16 },
  { id: 'tagline', font: AVENIR, index: DEMI, text: 'Pay once. Shine every time.', size: 25 },
  { id: 'scanMe', font: AVENIR, index: BOLD, text: 'SCAN FOR YOUR WASHES', size: 21, tracking: 0.04 },
  ...Object.entries(TIERS).flatMap(([k, t]) => [
    { id: `${k}-tier`, font: AVENIR, index: BOLD, text: t.name, size: 24, tracking: 0.28 },
    { id: `${k}-member`, font: AVENIR, index: DEMI, text: 'MEMBER CARD', size: 21, tracking: 0.12 },
    { id: `${k}-plan`, font: AVENIR, index: BOLD, text: t.plan, size: 68, tracking: 0.04 },
    { id: `${k}-detail`, font: AVENIR, index: DEMI, text: t.detail, size: 27 },
    { id: `${k}-free`, font: AVENIR, index: BOLD, text: t.free, size: 22, tracking: 0.12 },
    { id: `${k}-rule`, font: AVENIR, index: DEMI, text: t.rule, size: 24 },
  ]),
  // back
  { id: 'rulesTitle', font: AVENIR, index: BOLD, text: 'CARD RULES', size: 23, tracking: 0.24 },
  { id: 'review', font: AVENIR, index: BOLD, text: 'REVIEW US', size: 21, tracking: 0.08 },
  { id: 'find', font: AVENIR, index: BOLD, text: 'FIND US', size: 21, tracking: 0.08 },
  ...RULES.flatMap((text, i) => (text ? [{ id: `rule${i}`, font: AVENIR, index: DEMI, text, size: 24 }] : [])),
  { id: 'wa', font: AVENIR, index: BOLD, text: '91547 52999', size: 32, tracking: 0.02 },
  { id: 'hours', font: AVENIR, index: DEMI, text: 'Open every day · 8 AM – 7 PM', size: 22 },
  { id: 'addr', font: AVENIR, index: DEMI, text: 'Near Sai Baba Temple, Highway, Kovur', size: 22 },
  { id: 'site', font: AVENIR, index: DEMI, text: 'manawashmanager.com', size: 21, tracking: 0.02 },
];
const TX = JSON.parse(execFileSync(PYTHON, [join(HERE, '../card/outline-text.py')], { input: JSON.stringify(TEXT), maxBuffer: 1 << 28 }).toString());

/** Outlined text. align: 'l' (x is the left edge), 'c' (centre) or 'r' (right edge); baseline at y. */
const text = (id, x, y, fill, align = 'l', extra = '') => {
  const w = TX[id].width;
  const left = align === 'c' ? x - w / 2 : align === 'r' ? x - w : x;
  return `<path d="${TX[id].d}" transform="translate(${n(left)} ${n(y)})" fill="${fill}"${extra}/>`;
};

// ---------- card stock ----------
// Version 2.1, for a dye-sublimation ID-card printer: the soft gradient, light from the top right,
// a little depth to the bottom left, a large faint drop and a few water lines, all kept to the empty
// parts of the card so nothing sits behind the lettering.
function stockDefs(p, t) {
  return `
<linearGradient id="${p}-bg" x1="0" y1="0" x2="0.55" y2="1">
  <stop offset="0" stop-color="${t.bg[0]}"/><stop offset="0.5" stop-color="${t.bg[1]}"/><stop offset="1" stop-color="${t.bg[2]}"/>
</linearGradient>
<radialGradient id="${p}-glow" cx="${n(W * 0.88)}" cy="${n(-H * 0.12)}" r="${n(W * 0.75)}" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="#FFFFFF" stop-opacity="${t.glow}"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
</radialGradient>
<radialGradient id="${p}-shade" cx="0" cy="${H}" r="${n(W * 0.8)}" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="#000000" stop-opacity="${t.shade}"/><stop offset="1" stop-color="#000000" stop-opacity="0"/>
</radialGradient>
<linearGradient id="${p}-wave" x1="0" y1="0" x2="1" y2="0">
  <stop offset="0" stop-color="${t.accent}" stop-opacity="0"/>
  <stop offset="0.35" stop-color="${t.accent}" stop-opacity="1"/>
  <stop offset="1" stop-color="${t.accent}" stop-opacity="0.35"/>
</linearGradient>`;
}

/** The card itself: the gradient, the light and the depth, edge to edge (bleed included). */
function stock(p) {
  return `<rect width="${W}" height="${H}" fill="url(#${p}-bg)"/>
<rect width="${W}" height="${H}" fill="url(#${p}-shade)"/>
<rect width="${W}" height="${H}" fill="url(#${p}-glow)"/>`;
}

/** A large, faint drop (the logo's shape) as a watermark: top point at (cx, top), h tall. */
function ghostDrop(t, cx, top, h) {
  const w = h * 0.7;
  const r = w / 2;
  const y = top + h - r; // centre of the round bottom
  const d = `M${n(cx)} ${n(top)} C${n(cx + w * 0.12)} ${n(top + h * 0.22)} ${n(cx + r)} ${n(y - r * 0.75)} ${n(cx + r)} ${n(y)} A${n(r)} ${n(r)} 0 1 1 ${n(cx - r)} ${n(y)} C${n(cx - r)} ${n(y - r * 0.75)} ${n(cx - w * 0.12)} ${n(top + h * 0.22)} ${n(cx)} ${n(top)} Z`;
  return `<path d="${d}" fill="${t.ink}" fill-opacity="${t.ghost}"/>
<path d="${d}" fill="none" stroke="${t.ink}" stroke-opacity="${n(t.ghost * 1.8)}" stroke-width="2.4" transform="translate(${n(cx)} ${n(y)}) scale(0.84) translate(${n(-cx)} ${n(-y)})"/>`;
}

/** A large, faint lotus as the back's watermark, in the same light touch as the front's drop:
 *  seven pointed petals fanning up from (cx, by), the middle one `h` tall, and a shallow bowl under them. */
function ghostLotus(t, cx, by, h) {
  const petal = (angle, len, wid) => {
    const d = `M0 0 C${n(wid)} ${n(-len * 0.32)} ${n(wid * 0.62)} ${n(-len * 0.8)} 0 ${n(-len)} C${n(-wid * 0.62)} ${n(-len * 0.8)} ${n(-wid)} ${n(-len * 0.32)} 0 0 Z`;
    return `<path d="${d}" transform="translate(${n(cx)} ${n(by)}) rotate(${angle})"/>`;
  };
  // [angle in degrees, length and width as parts of h], back petals first
  const set = [
    [-66, 0.6, 0.2], [66, 0.6, 0.2],
    [-44, 0.8, 0.24], [44, 0.8, 0.24],
    [-21, 0.94, 0.26], [21, 0.94, 0.26],
    [0, 1, 0.27],
  ];
  const petals = set.map(([a, l, w]) => petal(a, h * l, h * w)).join('');
  const bowl = `<path d="M${n(cx - h * 0.62)} ${n(by - h * 0.1)} Q${n(cx)} ${n(by + h * 0.22)} ${n(cx + h * 0.62)} ${n(by - h * 0.1)}"/>`;
  return `<g fill="${t.ink}" opacity="${t.ghost}">${petals}</g>
<g fill="none" stroke="${t.ink}" stroke-opacity="${n(t.ghost * 2)}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round">${petals}${bowl}</g>`;
}

/** Fine water lines flowing across a band, x0 to the right bleed. */
function waves(p, t, { x0, y0, y1, lines = 7 }) {
  let out = '';
  for (let i = 0; i < lines; i++) {
    const f = i / (lines - 1);
    const base = y0 + (y1 - y0) * f;
    let d = '';
    for (let x = x0; x <= W + 10; x += 8) {
      const u = (x - x0) / (W - x0);
      const y = base + 16 * Math.sin(u * Math.PI * 1.6 + f * 1.3) - 10 * u * (1 - f);
      d += `${x === x0 ? 'M' : 'L'}${n(x)} ${n(y)}`;
    }
    out += `<path d="${d}" stroke-opacity="${n(0.5 + 0.5 * Math.sin(f * Math.PI))}"/>`;
  }
  return `<g fill="none" stroke="url(#${p}-wave)" stroke-width="2" stroke-linecap="round" opacity="${t.wave}">${out}</g>`;
}

// ---------- QR ----------
/** logo: the shop's mark in the middle (needs high error correction); small QRs go without it. */
function qr(t, url, cx, cy, size, logo = true) {
  const q = qrcode(0, logo ? 'H' : 'M');
  q.addData(url);
  q.make();
  const m = q.getModuleCount();
  const cell = size / m;
  const x0 = cx - size / 2;
  const y0 = cy - size / 2;
  const finder = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= m - 7) || (r >= m - 7 && c < 7);
  const clear = logo ? Math.ceil(m * 0.24) | 1 : 0;
  const lo = (m - clear) / 2;
  const inLogo = (r, c) => r >= lo && r < lo + clear && c >= lo && c < lo + clear;
  let dots = '';
  for (let r = 0; r < m; r++)
    for (let c = 0; c < m; c++) {
      if (!q.isDark(r, c) || finder(r, c) || inLogo(r, c)) continue;
      dots += `<rect x="${n(x0 + c * cell + cell * 0.06)}" y="${n(y0 + r * cell + cell * 0.06)}" width="${n(cell * 0.88)}" height="${n(cell * 0.88)}" rx="${n(cell * 0.36)}"/>`;
    }
  const eye = (r, c) => {
    const x = x0 + c * cell;
    const y = y0 + r * cell;
    return (
      `<rect x="${n(x + cell * 0.5)}" y="${n(y + cell * 0.5)}" width="${n(cell * 6)}" height="${n(cell * 6)}" rx="${n(cell * 1.9)}" fill="none" stroke="${t.qrInk}" stroke-width="${n(cell)}"/>` +
      `<rect x="${n(x + cell * 2)}" y="${n(y + cell * 2)}" width="${n(cell * 3)}" height="${n(cell * 3)}" rx="${n(cell * 0.95)}" fill="#2D3D9E"/>`
    );
  };
  const box = clear * cell;
  const eyes = `<g fill="${t.qrInk}">${dots}</g>${eye(0, 0)}${eye(0, m - 7)}${eye(m - 7, 0)}`;
  if (!logo) return eyes;
  return `${eyes}
<rect x="${n(cx - box / 2 + cell * 0.6)}" y="${n(cy - box / 2 + cell * 0.6)}" width="${n(box - cell * 1.2)}" height="${n(box - cell * 1.2)}" rx="${n(box * 0.24)}" fill="#FFFFFF"/>
${place(MARK, cx - (box * 0.62 * MARK.w) / MARK.h / 2, cy - box * 0.31, (box * 0.62 * MARK.w) / MARK.h)}`;
}

// ---------- pieces ----------
// ---------- the shop's logo (branding/sri-mana-wash-logo) ----------
const LOGO_DIR = join(HERE, '../sri-mana-wash-logo');
function logoFile(name) {
  const f = readFileSync(join(LOGO_DIR, `${name}.svg`), 'utf8');
  const [, vw, vh] = f.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const inner = f.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/<title>.*?<\/title>/, '');
  return { w: Number(vw), h: Number(vh), inner };
}
const LOGO = { dark: logoFile('sri-mana-wash-horizontal-on-dark'), light: logoFile('sri-mana-wash-horizontal-on-light') };
// The gold శ్రీ fades into the gold and platinum cards, so there it takes the name's dark blue.
LOGO.light.inner = LOGO.light.inner.replace('fill="url(#gold-deep)"', 'fill="#1B2878"');
const MARK = logoFile('sri-mana-wash-mark');
/** A logo file placed with its top-left at x, y and the given width. */
const place = (f, x, y, w) =>
  `<svg x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n((w * f.h) / f.w)}" viewBox="0 0 ${f.w} ${f.h}">${f.inner}</svg>`;

/** The horizontal logo: the mark, then శ్రీ MANA WASH on one line. */
function brand(p, t, x, y) {
  // The logo file has a margin of a sixth of its height on every side (build-logo.mjs: PAD = CAP / 2,
  // height = 3 CAP). Line the drop up with the left edge and centre the logo on the colour name block.
  const f = t.dark ? LOGO.dark : LOGO.light;
  const w = 440;
  const h = (w * f.h) / f.w;
  const pad = h / 6;
  const mid = T0 + 33; // middle of GOLD + SEDAN · COMPACT SUV
  return place(f, x - pad, mid - h / 2, w);
}

// ---------- faces ----------
const doc = (title, defs, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${n(W / 10)}mm" height="${n(H / 10)}mm" role="img" aria-label="${title}">
<title>${title}</title>
<defs>${defs}</defs>
${body}
</svg>
`;

const TITLE_Y = T0 + 168;
// The card's own QR is scanned at the counter on every visit: 23 mm panel, about 21 mm of code.
const FRONT_QR = 230;
// The review and map QRs on the back.
const BACK_QR = 166;
const BACK_GAP = 16;
const CARDNO_Y = B0 - 6;

function front(key, card = null) {
  const t = TIERS[key];
  const p = `${key}-f`;

  // bottom row: the member number on the left, the QR's caption on the right, on one baseline
  const baseY = CARDNO_Y;
  const qrPanel = FRONT_QR;
  const qx = RT - qrPanel;
  const qy = baseY - 34 - qrPanel;
  const qrCx = qx + qrPanel / 2;

  // the colour name top-right, its block's middle level with the logo
  const chip = `${text(`${key}-tier`, RT, T0 + 28, t.ink, 'r')}
${text(`${key}-member`, RT, T0 + 58, t.soft, 'r')}`;

  // left column: plan, what's in it, the free-washes badge, the line
  const pillTop = TITLE_Y + 66;
  const pillH = 42;
  const free = TX[`${key}-free`];
  const freeW = free.width + 44;
  const taglineY = pillTop + pillH + 56;
  // solid badge: white on dark cards, the card's ink on light ones
  const pillFill = t.dark ? '#FFFFFF' : t.ink;
  const pillInk = t.dark ? t.qrInk : '#FFFFFF';

  const body = `
${stock(p)}
${ghostDrop(t, W - 150, 70, 600)}
${waves(p, t, { x0: 520, y0: 165, y1: 265 })}
${brand(p, t, L, T0 - 6)}
${chip}
${text(`${key}-plan`, L - 2, TITLE_Y, t.ink)}
${text(`${key}-detail`, L, TITLE_Y + 44, t.soft)}
<rect x="${L}" y="${pillTop}" width="${n(freeW)}" height="${pillH}" rx="${pillH / 2}" fill="${pillFill}"/>
${text(`${key}-free`, L + 22, pillTop + pillH / 2 - (free.top + free.bottom) / 2, pillInk)}
${text('tagline', L, taglineY, t.soft)}
${text('cardNoLabel', L, baseY - 56, t.soft)}
${text(card ? `no-${card.no}` : 'cardNo', L - 1, baseY, t.ink)}
<rect x="${qx}" y="${qy}" width="${qrPanel}" height="${qrPanel}" rx="18" fill="${t.panel}"/>
${qr(t, cardUrl((card ?? SAMPLE).code), qrCx, qy + qrPanel / 2, qrPanel - 24)}
${text('scanMe', RT, baseY, t.ink, 'r')}`;
  return doc(`Sri Mana Wash ${t.plan} member card (${t.name.toLowerCase()}), front`, stockDefs(p, t), body);
}

/**
 * Spot-UV layer for the printer: black where the shiny raised varnish goes (the plan name and the
 * member number), nothing elsewhere. Same size and position as the front.
 */
function frontUv(key) {
  const t = TIERS[key];
  const body = `<rect width="${W}" height="${H}" fill="#FFFFFF"/>
${text(`${key}-plan`, L - 2, TITLE_Y, '#000000')}
${text('cardNo', L - 1, CARDNO_Y, '#000000')}`;
  return doc(`Sri Mana Wash ${t.plan} member card (${t.name.toLowerCase()}), front, spot UV layer`, '', body);
}

/** Little pictures for the two QR codes: a star (review) and a map pin (location). */
const STAR = (c) =>
  `<path d="M0 -11 L3.2 -3.5 L11 -3.4 L4.9 1.6 L7 9.3 L0 4.8 L-7 9.3 L-4.9 1.6 L-11 -3.4 L-3.2 -3.5 Z" fill="${c}"/>`;
const PIN = (c) => `<path d="M0 11 C-6 3 -9 -1 -9 -4 A9 9 0 0 1 9 -4 C9 -1 6 3 0 11 Z" fill="${c}"/><circle cy="-4" r="3.3" fill="#FFFFFF"/>`;

function back(key) {
  const t = TIERS[key];
  const p = `${key}-b`;

  // rules on the left
  const rulesTop = T0 + 10;
  const step = 48;
  const rules = RULES.map((_, i) => {
    const y = rulesTop + 58 + i * step;
    return `<circle cx="${L + 6}" cy="${n(y - 8)}" r="5" fill="${t.accent}"/>${text(RULES[i] ? `rule${i}` : `${key}-rule`, L + 24, y, t.ink)}`;
  }).join('');

  // two QR codes on the right: review and location
  const panel = BACK_QR;
  const gap = BACK_GAP;
  // the codes with their labels sit level with the middle of the rules
  const rulesMid = (rulesTop + 58 - 18 + rulesTop + 58 + (RULES.length - 1) * step) / 2;
  const qTop = Math.round(rulesMid - (panel + 38) / 2);
  const codes = [
    [REVIEW_URL, 'review', STAR('#F4B400')],
    [MAPS_URL, 'find', PIN('#EA4335')],
  ]
    .map(([url, label, icon], i) => {
      const x = RT - panel * (2 - i) - gap * (1 - i);
      const cx = x + panel / 2;
      const BADGE = 16; // radius of the white circle the icon sits on, like the QR's white square
      const labelW = BADGE * 2 + 10 + TX[label].width;
      const ly = qTop + panel + 38;
      return `<rect x="${n(x)}" y="${qTop}" width="${panel}" height="${panel}" rx="16" fill="${t.panel}"/>
${qr(t, url, cx, qTop + panel / 2, panel - 22, false)}
<circle cx="${n(cx - labelW / 2 + BADGE)}" cy="${n(ly - 8)}" r="${BADGE}" fill="${t.panel}"/>
<g transform="translate(${n(cx - labelW / 2 + BADGE)} ${n(ly - 7)}) scale(0.95)">${icon}</g>
${text(label, cx - labelW / 2 + BADGE * 2 + 10, ly, t.ink)}`;
    })
    .join('');

  // contact strip along the bottom: WhatsApp number, then hours over address
  const stripH = 84;
  const stripY = B0 - stripH + 4;
  const mid = stripY + stripH / 2;
  const base = (id) => mid - (TX[id].top + TX[id].bottom) / 2; // baseline that centres a line on mid
  const infoX = L + 72 + TX.wa.width + 34;
  // WhatsApp logo: the white bubble-and-handset glyph (Simple Icons "whatsapp", CC0, on a 24 grid)
  // over WhatsApp green that fills the inside of the bubble.
  const WA_SIZE = 48; // 4.8 mm
  const waS = WA_SIZE / 24;
  const waIcon = `<g transform="translate(${n(L + 34 - 12 * waS)} ${n(mid - 12 * waS)}) scale(${n(waS)})">
<circle cx="12.05" cy="11.9" r="10.6" fill="#25D366"/>
<path d="M3.2 18.6 L1.2 22.9 L6.6 21.4 Z" fill="#25D366"/>
<path fill="#FFFFFF" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/>
</g>`;
  const stripFill = t.dark ? '#FFFFFF' : t.ink;
  const body = `
${stock(p)}
${ghostLotus(t, W - 120, H - 150, 340)}
${text('rulesTitle', L, rulesTop, t.soft)}
<rect x="${L}" y="${rulesTop + 14}" width="64" height="5" rx="2.5" fill="${t.accent}"/>
${rules}
${codes}
${text('site', RT, stripY - 22, t.ink, 'r')}
<rect x="${L}" y="${stripY}" width="${RT - L}" height="${stripH}" rx="16" fill="${stripFill}" fill-opacity="${t.dark ? 0.14 : 0.1}"/>
${waIcon}
${text('wa', L + 72, base('wa'), t.ink)}
<line x1="${n(infoX - 17)}" y1="${n(mid - 22)}" x2="${n(infoX - 17)}" y2="${n(mid + 22)}" stroke="${t.ink}" stroke-opacity="0.35" stroke-width="2"/>
${text('hours', infoX, base('hours') - 15, t.ink)}
${text('addr', infoX, base('addr') + 15, t.ink)}`;
  return doc(`Sri Mana Wash ${t.plan} member card (${t.name.toLowerCase()}), back`, stockDefs(p, t), body);
}

// Fail the build if any line runs into its neighbour or off the safe area.
function checkFit() {
  const ruleRight = RT - BACK_QR * 2 - BACK_GAP - 20;
  const long = Object.keys(TIERS).map((k) => [`${k}-rule`, TX[`${k}-rule`].width]).concat(
    RULES.map((r, i) => (r ? [`rule${i}`, TX[`rule${i}`].width] : null)).filter(Boolean),
  );
  for (const [id, w] of long) if (L + 24 + w > ruleRight) throw new Error(`${id} is too long: ${n(L + 24 + w)} > ${ruleRight}`);
  const stripEnd = L + 72 + TX.wa.width + 34 + Math.max(TX.hours.width, TX.addr.width);
  if (stripEnd > RT - 14) throw new Error(`contact strip too long: ${n(stripEnd)} > ${RT - 14}`);
  for (const k of Object.keys(TIERS)) {
    const end = L + TX[`${k}-detail`].width;
    if (end > RT - FRONT_QR - 20) throw new Error(`${k}-detail runs into the QR: ${n(end)}`);
  }
  for (const id of Object.keys(TX).filter((k) => k === 'cardNo' || k.startsWith('no-')))
    if (RT - TX.scanMe.width < L + TX[id].width + 30) throw new Error(`scan caption hits the member number (${id})`);
}
checkFit();

// ---------- A4 sheets ----------
const DPI = 600;
const px = (mm) => Math.round((mm / 25.4) * DPI);
/** One face at 600 dpi, cut to the card's exact size (85.6 × 54 mm). */
const cutFace = (svg) =>
  sharp(Buffer.from(svg), { density: DPI })
    .resize({ width: px(W / 10) })
    .extract({ left: px(BLEED / 10), top: px(BLEED / 10), width: px(TRIM_W / 10), height: px(TRIM_H / 10) })
    .flatten({ background: '#ffffff' })
    .png({ compressionLevel: 1 })
    .toBuffer();
/** A PDF with one A4 page per JPEG. */
function a4Pdf(jpegs) {
  const parts = [Buffer.from('%PDF-1.4\n')];
  const offsets = [];
  let size = parts[0].length;
  const add = (...bufs) => bufs.forEach((x) => { const v = Buffer.from(x); parts.push(v); size += v.length; });
  const obj = (id, ...body) => { offsets[id] = size; add(`${id} 0 obj\n`, ...body, '\nendobj\n'); };
  const [pw, ph] = [(210 / 25.4) * 72, (297 / 25.4) * 72].map((v) => v.toFixed(3));
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${jpegs.length}/Kids[${jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  jpegs.forEach((jpg, i) => {
    const id = 3 + i * 3;
    const draw = `${pw} 0 0 ${ph} 0 0 cm /I Do`;
    obj(id, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${pw} ${ph}]/Resources<</XObject<</I ${id + 2} 0 R>>>>/Contents ${id + 1} 0 R>>`);
    obj(id + 1, `<</Length ${draw.length}>>stream\n${draw}\nendstream`);
    obj(id + 2, `<</Type/XObject/Subtype/Image/Width ${px(210)}/Height ${px(297)}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>stream\n`, jpg, '\nendstream');
  });
  const xref = size;
  add(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${offsets.length}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(parts);
}

if (BATCH) {
  const cap = (k) => k[0].toUpperCase() + k.slice(1);
  const PER = 4; // cards on a sheet: front left, back right, white space all round, for cutting by hand
  const [gx, gy] = [12, 14];
  const mx = (210 - (TRIM_W / 10) * 2 - gx) / 2;
  const my = (297 - (TRIM_H / 10) * PER - gy * (PER - 1)) / 2;
  mkdirSync(join(BATCH.dir, 'SVG'), { recursive: true });
  const firsts = [];
  for (const [ti, tier] of [...new Set(BATCH.cards.map((c) => c.tier))].entries()) {
    const cards = BATCH.cards.filter((c) => c.tier === tier);
    const dir = join(BATCH.dir, 'A4 sheets', `${ti + 1}. ${cap(tier)}`);
    mkdirSync(dir, { recursive: true });
    const backSvg = back(tier);
    writeFileSync(join(BATCH.dir, 'SVG', `${cap(tier)} - Back.svg`), backSvg);
    const backPng = await cutFace(backSvg);
    const groups = Array.from({ length: Math.ceil(cards.length / PER) }, (_, i) => cards.slice(i * PER, i * PER + PER));
    const sheet = async (group, i) => {
      const layers = await Promise.all(group.map(async (c, r) => {
        const svg = front(tier, c);
        writeFileSync(join(BATCH.dir, 'SVG', `${cap(tier)} - ${c.no} - Front.svg`), svg);
        const top = px(my + r * (TRIM_H / 10 + gy));
        return [
          { input: await cutFace(svg), left: px(mx), top },
          { input: backPng, left: px(mx + TRIM_W / 10 + gx), top },
        ];
      }));
      const jpg = await sharp({ create: { width: px(210), height: px(297), channels: 3, background: '#ffffff' } })
        .composite(layers.flat())
        .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
        .withMetadata({ density: DPI })
        .toBuffer();
      if (i === 0) firsts[ti] = jpg;
      writeFileSync(join(dir, `Sheet ${String(i + 1).padStart(2, '0')} - ${group[0].no} to ${group.at(-1).no.slice(3)}.pdf`), a4Pdf([jpg]));
    };
    for (let i = 0; i < groups.length; i += 4) await Promise.all(groups.slice(i, i + 4).map((g, k) => sheet(g, i + k)));
  }
  writeFileSync(join(BATCH.dir, 'PRINT FIRST - one sheet of each colour.pdf'), a4Pdf(firsts));
  console.log(`wrote ${BATCH.cards.length} cards →`, BATCH.dir);
  process.exit(0);
}

// ---------- write ----------
const faces = [];
for (const key of Object.keys(TIERS)) {
  for (const [side, make] of [
    ['front', front],
    ['back', back],
  ]) {
    const name = `mana-card-${key}-${TIERS[key].plan.toLowerCase().replace(' ', '-')}-${side}.svg`;
    const svg = make(key);
    writeFileSync(join(OUT, name), svg);
    faces.push({ key, side, svg });
    console.log('wrote', name);
  }
  const uv = `mana-card-${key}-${TIERS[key].plan.toLowerCase().replace(' ', '-')}-front-spot-uv.svg`;
  writeFileSync(join(OUT, uv), frontUv(key));
  console.log('wrote', uv);
}

// Preview sheet: each face cut to the card (trim, rounded corners), fronts left, backs right.
const PW = TRIM_W;
const PH = TRIM_H;
const GAP = 60;
const sheetW = PW * 2 + GAP * 3;
const sheetH = PH * 4 + GAP * 5;
const cards = await Promise.all(
  faces.map(async ({ svg }) => {
    const full = await sharp(Buffer.from(svg), { density: 300 }).png().toBuffer();
    const scale = 300 / 25.4 / 10; // px per unit
    const cut = await sharp(full)
      .extract({ left: Math.round(BLEED * scale), top: Math.round(BLEED * scale), width: Math.round(PW * scale), height: Math.round(PH * scale) })
      .toBuffer();
    const w = Math.round(PW * scale);
    const h = Math.round(PH * scale);
    const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${Math.round(32 * scale)}" fill="#fff"/></svg>`);
    return sharp(cut).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  }),
);
const s = 300 / 25.4 / 10;
await sharp({ create: { width: Math.round(sheetW * s), height: Math.round(sheetH * s), channels: 4, background: '#EEF0F5' } })
  .composite(
    cards.map((buf, i) => ({
      input: buf,
      left: Math.round((GAP + (i % 2) * (PW + GAP)) * s),
      top: Math.round((GAP + Math.floor(i / 2) * (PH + GAP)) * s),
    })),
  )
  .png()
  .toFile(join(OUT, 'mana-card-preview.png'));
console.log('wrote mana-card-preview.png →', OUT);
