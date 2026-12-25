import { BRAND_SRI, paymentLabel } from '@mana/domain';
import { BRAND_NAME_LETTERS, LOTUS_PETALS, STARS, lotusPetal } from '@mana/ui';
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { DROP_PNG_BASE64 } from '../assets/dropPng';
import { APP_VERSION } from '../config/app';
import { SHOP } from '../config/shop';
import { formatRupees } from './format';
import {
  bestBar,
  hourName,
  trendBars,
  trendUnit,
  type TrendPoint,
  type TrendUnit,
} from './reportTrend';

export interface ReportExportJob {
  id: string;
  createdAt: string;
  completedAt?: string | null;
  status: string;
  total: number;
  discount: number;
  discountReason: string | null;
  paymentMethod: string | null;
  /** A split bill's cash part (the rest by paymentMethod). */
  cashAmount?: number | null;
  /** A wash plan sold at the counter: money in, not a car washed. */
  planSale?: boolean;
  customerName: string | null;
  /** Null when the customer didn't give a number. */
  customerPhone: string | null;
  registrationNumber: string;
  vehicleType: string;
  services: string[];
  createdBy?: string | null;
  paidBy?: string | null;
}

export interface ReportExportPayload {
  generatedAt: string;
  range: string;
  label: string;
  from: string;
  to: string;
  stats: {
    carsWashed: number;
    revenue: number;
    cash: number;
    upi: number;
    other: number;
    voided: number;
    newCustomers: number;
    repeatCustomers: number;
    pendingNow: number;
    discounts: number;
    expenses: number;
    planIncome?: number;
    planPayments?: number;
    doorstepWashes?: number;
    doorstepRevenue?: number;
    communityWashes?: number;
    shopPlansSold?: number;
    shopPlanRevenue?: number;
    net: number;
  };
  previous?: {
    from: string;
    to: string;
    carsWashed: number;
    revenue: number;
    expenses: number;
    planIncome?: number;
    planPayments?: number;
    net: number;
    cash: number;
    upi: number;
    other: number;
    discounts: number;
    voided: number;
  } | null;
  shop?: {
    name: string | null;
    city: string | null;
    code: string | null;
    address: string | null;
    phone: string | null;
    businessName: string | null;
    owners: { name: string; phone: string }[];
  } | null;
  gst?: {
    rateBp: number;
    gstin: string | null;
    legalName: string | null;
    taxable: number;
    cgst: number;
    sgst: number;
  } | null;
  expensesByCategory?: { category: string; label: string; amount: number; count: number }[];
  staff?: {
    name: string;
    role: string;
    washesDone: number;
    communityWashes: number;
    servicesSold: number;
    commission: number;
    jobsCollected: number;
    collected: number;
    cash: number;
    upi: number;
  }[];
  stock?: { name: string; unit: string; balance: number; lowAt: number | null; low: boolean }[];
  rewards?: ReportRewardsExtra | null;
  jobs: ReportExportJob[];
}

export interface ReportRewardsExtra {
  freeWashes: number;
  freeValue: number;
  giftsGiven: number;
  giftsOwedNow: number;
  gifts: { name: string; label: string; unit: string; quantity: number }[];
}

export interface ReportShopMeta {
  name: string;
  city?: string | null;
  code?: string | null;
  generatedBy?: { name: string; phone?: string | null; role?: string | null } | null;
  rewards?: ReportRewardsExtra | null;
  cards?: ReportCardsExtra | null;
}

/** Membership cards: sold in the period, and what's still to come out of the ones running. */
export interface ReportCardsExtra {
  sold: { name: string; count: number; paid: number }[];
  running: number;
  washesOwed: { name: string; left: number }[];
  moneyForWashesOwed: number;
  creditOwed: number;
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 36;
const CONTENT_W = PAGE_W - MARGIN * 2;
/** Nothing but the footer goes below this. */
const BOTTOM = 52;

const INK = rgb(0.05, 0.08, 0.26);
const BODY = rgb(0.27, 0.31, 0.47);
const MUTED = rgb(0.44, 0.48, 0.62);
const FAINT = rgb(0.64, 0.68, 0.78);
const LINE = rgb(0.89, 0.91, 0.97);
const TINT = rgb(0.955, 0.963, 1);
const PALE = rgb(0.91, 0.93, 1);
const GREY = rgb(0.79, 0.81, 0.9);
const WHITE = rgb(1, 1, 1);
const INDIGO = rgb(0.204, 0.275, 0.706);
const INDIGO_SOFT = rgb(0.61, 0.68, 0.96);
const GREEN = rgb(0.04, 0.45, 0.33);
const AMBER = rgb(0.68, 0.39, 0.02);
const DANGER = rgb(0.75, 0.14, 0.18);
/** On the night cover: quiet text, the logo's gold, and the sky from top to bottom. */
const SOFT = rgb(0.71, 0.76, 1);
const GOLD = rgb(0.973, 0.886, 0.69);
const NIGHT_TOP = [0.106, 0.157, 0.471] as const;
const NIGHT_MID = [0.047, 0.078, 0.259] as const;
const NIGHT_DEEP = [0.024, 0.039, 0.133] as const;

/** drop@2x.png's width ÷ height. */
const DROP_RATIO = 184 / 240;

/** The rupee sign as strokes, for a 100-unit font size, sitting on the baseline; and its width in ems. */
const RUPEE = 'M7 -67H52M7 -49H52M7 -67H20C45 -67 45 -31 20 -31H8L40 0';
const RUPEE_W = 0.58;

const PDF_REPLACEMENTS: Record<string, string> = {
  '→': '->',
  '₹': '₹',
  '−': '-',
  '—': '-',
  '–': '-',
  '…': '...',
  '‘': "'",
  '’': "'",
  '“': '"',
  '”': '"',
};

function pdfSafe(value: string): string {
  let out = '';
  for (const ch of value) {
    const mapped = PDF_REPLACEMENTS[ch];
    if (mapped !== undefined) out += mapped;
    else if (ch.charCodeAt(0) <= 0xff) out += ch;
    else out += '?';
  }
  return out;
}

function money(paise: number): string {
  return formatRupees(paise);
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

function prettyDay(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return new Date(`${iso}T12:00:00+05:30`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

function roleLabel(role?: string | null): string {
  if (role === 'owner') return 'Owner';
  if (role === 'manager') return 'Manager';
  if (role === 'staff') return 'Staff';
  return role?.trim() || '';
}

function formatPhone(p: string): string {
  const d = p.replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : p;
}

function deltaPct(cur: number, prev: number): string {
  if (prev === 0 && cur === 0) return '0%';
  if (prev === 0) return 'new';
  const pct = Math.round(((cur - prev) / Math.abs(prev)) * 100);
  if (pct === 0) return '0%';
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

/** "2026-10-18" for an instant, in India time. */
function istDay(iso: string): string {
  return new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/**
 * Washes in the report, on the day they were paid (India time), as Reports and the cash drawer
 * count them: unpaid washes, voids and plan sales are left out, so the totals match the summary.
 */
function buildInsights(jobs: ReportExportJob[], from: string, to: string) {
  const live = jobs.filter((j) => {
    if (j.status !== 'paid' || j.planSale || !j.completedAt) return false;
    const day = istDay(j.completedAt);
    return day >= from && day <= to;
  });
  const serviceCount = new Map<string, number>();
  const vehicleCount = new Map<string, number>();
  const dayCount = new Map<string, { key: string; label: string; n: number; revenue: number }>();
  const hourCount = new Map<number, { n: number; revenue: number }>();
  const customerCount = new Map<
    string,
    { name: string; phone: string | null; n: number; revenue: number }
  >();
  const collectorCount = new Map<string, { n: number; revenue: number }>();

  for (const j of live) {
    for (const s of j.services) serviceCount.set(s, (serviceCount.get(s) ?? 0) + 1);
    if (j.vehicleType) vehicleCount.set(j.vehicleType, (vehicleCount.get(j.vehicleType) ?? 0) + 1);

    const dayKey = istDay(j.completedAt!);
    const day = dayCount.get(dayKey) ?? { key: dayKey, label: prettyDay(dayKey), n: 0, revenue: 0 };
    day.n += 1;
    day.revenue += j.total;
    dayCount.set(dayKey, day);

    const hour = Number(
      new Date(j.createdAt).toLocaleString('en-GB', {
        hour: '2-digit',
        hour12: false,
        timeZone: 'Asia/Kolkata',
      }),
    );
    if (Number.isFinite(hour)) {
      const h = hourCount.get(hour) ?? { n: 0, revenue: 0 };
      h.n += 1;
      h.revenue += j.total;
      hourCount.set(hour, h);
    }

    // A customer without a number is counted by their vehicle.
    const custKey = j.customerPhone || `reg:${j.registrationNumber}`;
    const cust = customerCount.get(custKey) ?? {
      name: j.customerName?.trim() || j.customerPhone || j.registrationNumber,
      phone: j.customerPhone,
      n: 0,
      revenue: 0,
    };
    cust.n += 1;
    cust.revenue += j.total;
    customerCount.set(custKey, cust);

    const who = j.paidBy?.trim() || j.createdBy?.trim();
    if (who) {
      const row = collectorCount.get(who) ?? { n: 0, revenue: 0 };
      row.n += 1;
      row.revenue += j.total;
      collectorCount.set(who, row);
    }
  }

  const topN = <T extends { n: number }>(map: Map<string, T>, take: number) =>
    [...map.entries()]
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.n - a.n)
      .slice(0, take);

  return {
    liveCount: live.length,
    topServices: topN(new Map([...serviceCount].map(([k, n]) => [k, { n }])), 5),
    topVehicles: topN(new Map([...vehicleCount].map(([k, n]) => [k, { n }])), 4),
    busiestDay:
      [...dayCount.values()].sort((a, b) => b.n - a.n || b.revenue - a.revenue)[0] ?? null,
    topCollectors: [...collectorCount.entries()]
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5),
    days: [...dayCount.values()].sort((a, b) => a.key.localeCompare(b.key)),
    peakHours: [...hourCount.entries()]
      .map(([hour, v]) => ({ hour, ...v }))
      .sort((a, b) => b.n - a.n || b.revenue - a.revenue)
      .slice(0, 6),
    topCustomers: [...customerCount.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 8),
  };
}

/** "AP39AB1234" → "AP 39 AB 1234", as painted on the plate. */
function plate(reg: string): string {
  if (reg.startsWith('WALK-IN')) return 'Walk-in';
  const m = /^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/.exec(reg);
  return m ? [m[1], m[2], m[3], m[4]].filter(Boolean).join(' ') : reg;
}

function shortDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });
}

function shortTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Color = ReturnType<typeof rgb>;

/** The chart's points from the report's own bills: all money paid in the period, as Earned counts it. */
function jobTrend(
  jobs: ReportExportJob[],
  unit: TrendUnit,
  from: string,
  to: string,
): TrendPoint[] {
  const points = new Map<string, TrendPoint>();
  for (const j of jobs) {
    if (j.status !== 'paid' || !j.completedAt) continue;
    const ist = new Date(new Date(j.completedAt).getTime() + 330 * 60_000).toISOString();
    const day = ist.slice(0, 10);
    if (day < from || day > to) continue;
    const key = unit === 'hour' ? ist.slice(11, 13) : unit === 'day' ? day : ist.slice(0, 7);
    const p = points.get(key) ?? { key, revenue: 0, washes: 0 };
    p.revenue += j.total;
    if (!j.planSale) p.washes += 1;
    points.set(key, p);
  }
  return [...points.values()];
}

/** A round step (1, 2 or 5 × 10ⁿ rupees) that puts about four lines behind the chart. */
function niceStep(maxPaise: number): number {
  const raw = Math.max(100, maxPaise / 4);
  const ten = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5, 10].find((m) => m * ten >= raw) ?? 10) * ten;
}

/**
 * The owner's A4 report. A night cover like the app's, then white pages that are cheap to print. Every
 * block takes its own height from the top down, so nothing is drawn over anything else; a card that
 * doesn't fit moves to the next page whole, and only the long tables run on.
 */
export async function buildReportPdf(
  data: ReportExportPayload,
  shopMeta?: ReportShopMeta,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const drop = await doc.embedPng(DROP_PNG_BASE64);

  const apiShop = data.shop;
  const shopName = (shopMeta?.name ?? apiShop?.name ?? SHOP.name)?.trim() || 'Mana Wash';
  const shopCity = (shopMeta?.city ?? apiShop?.city)?.trim() || null;
  const shopCode = (shopMeta?.code ?? apiShop?.code)?.trim() || null;
  const generatedBy = shopMeta?.generatedBy ?? null;
  const rewards = data.rewards ?? shopMeta?.rewards ?? null;
  const cards = shopMeta?.cards ?? null;
  const insights = buildInsights(data.jobs, data.from, data.to);
  const gst = data.gst ?? null;
  const previous = data.previous ?? null;
  const expensesByCategory = data.expensesByCategory ?? [];
  const staff = data.staff ?? [];
  const stock = data.stock ?? [];
  const { stats } = data;
  const planSales = stats.shopPlanRevenue ?? 0;
  const planIncome = stats.planIncome ?? 0;
  const washes = stats.carsWashed + (stats.communityWashes ?? 0);
  // Whole rupees: an average in paise reads like noise.
  const avg =
    stats.carsWashed > 0
      ? Math.round((stats.revenue - planSales) / stats.carsWashed / 100) * 100
      : 0;
  const dates =
    data.from === data.to
      ? prettyDay(data.from)
      : `${prettyDay(data.from)} to ${prettyDay(data.to)}`;

  const pages: PDFPage[] = [];
  let page = doc.addPage([PAGE_W, PAGE_H]);
  pages.push(page);
  /** The top of the next block. */
  let y = PAGE_H;

  // ── Text ───────────────────────────────────────────────────────────────────
  // The built-in fonts have no rupee sign, so it is drawn (see RUPEE) and measured here.
  const measure = (s: string, size: number, font: PDFFont) =>
    s
      .split('₹')
      .reduce(
        (w, part, i) =>
          w + (i > 0 ? RUPEE_W * size : 0) + (part ? font.widthOfTextAtSize(part, size) : 0),
        0,
      );
  const width = (t: string, size: number, font: PDFFont = regular) =>
    measure(pdfSafe(t), size, font);

  /** Shortens to fit `maxWidth`, ending in "...". */
  const fit = (t: string, size: number, font: PDFFont, maxWidth: number) => {
    let s = pdfSafe(t);
    if (measure(s, size, font) <= maxWidth) return s;
    while (s.length > 1 && measure(`${s}...`, size, font) > maxWidth) s = s.slice(0, -1);
    return `${s.trimEnd()}...`;
  };

  /** Breaks text into lines that fit `maxWidth`. */
  const wrap = (t: string, size: number, font: PDFFont, maxWidth: number): string[] => {
    const lines: string[] = [];
    let line = '';
    for (const w of pdfSafe(t).split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${w}` : w;
      if (measure(next, size, font) <= maxWidth) line = next;
      else {
        if (line) lines.push(line);
        line = measure(w, size, font) <= maxWidth ? w : fit(w, size, font, maxWidth);
      }
    }
    if (line) lines.push(line);
    return lines;
  };

  interface TextOptions {
    size?: number;
    font?: PDFFont;
    color?: Color;
    maxWidth?: number;
    align?: 'left' | 'right' | 'center';
  }
  /** Text with its baseline at `baseline`; `x` is its left edge, right edge or middle. */
  const text = (t: string, x: number, baseline: number, o: TextOptions = {}) => {
    const size = o.size ?? 9.5;
    const font = o.font ?? regular;
    const color = o.color ?? INK;
    const s = o.maxWidth ? fit(t, size, font, o.maxWidth) : pdfSafe(t);
    const w = measure(s, size, font);
    let at = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x;
    s.split('₹').forEach((part, i) => {
      if (i > 0) {
        page.drawSvgPath(RUPEE, {
          x: at,
          y: baseline,
          scale: size / 100,
          borderColor: color,
          borderWidth: font === bold ? 12 : 8,
        });
        at += RUPEE_W * size;
      }
      if (part) {
        page.drawText(part, { x: at, y: baseline, size, font, color });
        at += font.widthOfTextAtSize(part, size);
      }
    });
  };

  // ── Shapes ─────────────────────────────────────────────────────────────────
  /** A rounded box from its top left corner. */
  const box = (
    x: number,
    top: number,
    w: number,
    h: number,
    r: number,
    o: { color?: Color; border?: Color; opacity?: number },
  ) => {
    const k = Math.min(r, w / 2, h / 2);
    page.drawSvgPath(
      `M${k} 0H${w - k}Q${w} 0 ${w} ${k}V${h - k}Q${w} ${h} ${w - k} ${h}H${k}Q0 ${h} 0 ${h - k}V${k}Q0 0 ${k} 0Z`,
      {
        x,
        y: top,
        color: o.color,
        opacity: o.opacity,
        borderColor: o.border,
        borderWidth: o.border ? 0.8 : 0,
      },
    );
  };
  const line = (x1: number, x2: number, at: number) =>
    page.drawLine({ start: { x: x1, y: at }, end: { x: x2, y: at }, thickness: 0.6, color: LINE });
  const image = (x: number, top: number, h: number, opacity = 1) =>
    page.drawImage(drop, { x, y: top - h, width: h * DROP_RATIO, height: h, opacity });

  // ── Pages ──────────────────────────────────────────────────────────────────
  const newPage = () => {
    page = doc.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    image(MARGIN, PAGE_H - 22, 24);
    text(shopName, MARGIN + 28, PAGE_H - 38, {
      size: 10.5,
      font: bold,
      maxWidth: CONTENT_W * 0.55,
    });
    text(dates, PAGE_W - MARGIN, PAGE_H - 38, { size: 9, color: MUTED, align: 'right' });
    line(MARGIN, PAGE_W - MARGIN, PAGE_H - 54);
    y = PAGE_H - 72;
  };
  /** Starts a new page unless `need` points fit above the footer. */
  const ensure = (need: number) => {
    if (y - need < BOTTOM) newPage();
  };

  // ── Cards ──────────────────────────────────────────────────────────────────
  interface Card {
    title: string;
    /** Height of what's under the title. */
    h: number;
    draw: (x: number, top: number, w: number) => void;
  }
  const GAP = 12;
  const PAD = 14;
  const HEAD = 36;
  const HALF = (CONTENT_W - GAP) / 2;
  const cardH = (c: Card) => HEAD + c.h + PAD;

  const drawCard = (c: Card, x: number, w: number, h: number) => {
    box(x, y, w, h, 11, { color: WHITE, border: LINE });
    text(c.title, x + PAD, y - 22, { size: 11.5, font: bold, maxWidth: w - PAD * 2 });
    c.draw(x + PAD, y - HEAD, w - PAD * 2);
  };
  const wide = (c: Card | null) => {
    if (!c) return;
    ensure(cardH(c));
    drawCard(c, MARGIN, CONTENT_W, cardH(c));
    y -= cardH(c) + GAP;
  };
  /** Cards two by two; an odd one out takes the full width. */
  const pairs = (cards: (Card | null)[]) => {
    const list = cards.filter((c): c is Card => c != null);
    for (let i = 0; i < list.length; i += 2) {
      const a = list[i]!;
      const b = list[i + 1];
      if (!b) {
        wide(a);
        continue;
      }
      const h = Math.max(cardH(a), cardH(b));
      ensure(h);
      drawCard(a, MARGIN, HALF, h);
      drawCard(b, MARGIN + HALF + GAP, HALF, h);
      y -= h + GAP;
    }
  };

  interface Row {
    label: string;
    value: string;
    /** Under the label, in grey. */
    note?: string;
    color?: Color;
    strong?: boolean;
  }
  const ROW = 21;
  const rowH = (r: Row) => (r.note ? 31 : ROW);
  /** Names on the left, figures on the right, a hairline between. */
  const rowsCard = (title: string, rows: Row[]): Card | null =>
    rows.length
      ? {
          title,
          h: rows.reduce((h, r) => h + rowH(r), 0),
          draw: (x, top, w) => {
            let at = top;
            rows.forEach((r, i) => {
              if (i > 0) line(x, x + w, at);
              const size = r.strong ? 12 : 9.5;
              const vw = Math.min(width(r.value, size, bold), w * 0.62);
              text(r.label, x, at - 14, {
                size: 9.5,
                font: r.strong ? bold : regular,
                color: r.strong ? INK : BODY,
                maxWidth: w - vw - 10,
              });
              text(r.value, x + w, at - 14, {
                size,
                font: bold,
                color: r.color ?? INK,
                align: 'right',
                maxWidth: w * 0.62,
              });
              if (r.note) text(r.note, x, at - 25, { size: 8, color: MUTED, maxWidth: w });
              at -= rowH(r);
            });
          },
        }
      : null;

  interface Bar {
    label: string;
    value: string;
    n: number;
  }
  const BAR = 24;
  /** Names with a bar each, the longest first. */
  const barsCard = (title: string, rows: Bar[]): Card | null => {
    const top1 = Math.max(1, ...rows.map((r) => r.n));
    return rows.length
      ? {
          title,
          h: rows.length * BAR,
          draw: (x, top, w) =>
            rows.forEach((r, i) => {
              const at = top - i * BAR;
              const vw = width(r.value, 9, bold);
              text(r.label, x, at - 11, { size: 9.5, color: BODY, maxWidth: w - vw - 10 });
              text(r.value, x + w, at - 11, { size: 9, font: bold, align: 'right' });
              box(x, at - 16, w, 5, 2.5, { color: PALE });
              if (r.n > 0)
                box(x, at - 16, Math.max(5, (r.n / top1) * w), 5, 2.5, {
                  color: i === 0 ? INDIGO : INDIGO_SOFT,
                });
            }),
        }
      : null;
  };

  // ── Cover ──────────────────────────────────────────────────────────────────
  const COVER = 318;
  const STRIPS = 106;
  const shade = (f: number) => {
    const [a, b, t] = f < 0.5 ? [NIGHT_TOP, NIGHT_MID, f * 2] : [NIGHT_MID, NIGHT_DEEP, f * 2 - 1];
    return rgb(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
  };
  for (let i = 0; i < STRIPS; i++) {
    // Each strip runs a little under the next, so no white line shows between them.
    const h = COVER / STRIPS;
    page.drawRectangle({
      x: 0,
      y: PAGE_H - (i + 1) * h - 1,
      width: PAGE_W,
      height: h + 1,
      color: shade(i / (STRIPS - 1)),
    });
  }
  for (const [sx, sy, size] of STARS) {
    if (sy < 0.72)
      page.drawCircle({
        x: sx * PAGE_W,
        y: PAGE_H - sy * COVER,
        size: size / 2.4,
        color: WHITE,
        opacity: 0.55,
      });
  }
  const foot = { x: PAGE_W - 132, y: PAGE_H - 252 };
  for (const [angle, l, w] of LOTUS_PETALS) {
    page.drawSvgPath(lotusPetal(206 * l, 206 * w), {
      ...foot,
      rotate: degrees(-angle),
      color: rgb(0.69, 0.75, 1),
      opacity: 0.08,
      borderColor: rgb(0.78, 0.82, 1),
      borderOpacity: 0.32,
      borderWidth: 0.9,
    });
  }
  image(foot.x - 47, PAGE_H - 96, 122);
  // The way home: a wave onto the white page, like the app's.
  const waveAt = (d: number, o: { color: Color; opacity?: number }) =>
    page.drawSvgPath(
      `M0 ${-20 * d}C${PAGE_W * 0.2} ${-58 * d} ${PAGE_W * 0.42} ${-46 * d} ${PAGE_W * 0.6} ${-20 * d}S${PAGE_W * 0.88} 0 ${PAGE_W} ${-34 * d}V3H0Z`,
      { x: 0, y: PAGE_H - COVER, ...o },
    );
  waveAt(1.35, { color: INDIGO_SOFT, opacity: 0.25 });
  waveAt(0.85, { color: WHITE });

  // The logo's lettering, 150 wide.
  const nameScale = 150 / 929.2;
  page.drawSvgPath(BRAND_SRI.d, {
    x: MARGIN + 38.35 * nameScale - 4,
    y: PAGE_H - 34 - 121.62 * nameScale,
    scale: nameScale * 0.76,
    color: GOLD,
  });
  page.drawSvgPath(BRAND_NAME_LETTERS, {
    x: MARGIN + 120.85 * nameScale - 4,
    y: PAGE_H - 34 - 129.61 * nameScale,
    scale: nameScale,
    color: WHITE,
  });

  const LEFT_W = PAGE_W - MARGIN * 2 - 200;
  const place = [shopName, shopCity && shopCity !== shopName ? shopCity : null, shopCode]
    .filter(Boolean)
    .join('  ·  ');
  text(place, MARGIN, PAGE_H - 92, { size: 13, font: bold, color: WHITE, maxWidth: LEFT_W });
  text(
    dates === data.label
      ? dates
      : `${data.label.includes('→') ? 'Report' : data.label}  ·  ${dates}`,
    MARGIN,
    PAGE_H - 109,
    { size: 10, color: SOFT, maxWidth: LEFT_W },
  );
  text('Earned', MARGIN, PAGE_H - 150, { size: 11, color: SOFT });
  let bigSize = 46;
  while (bigSize > 24 && width(money(stats.revenue), bigSize, bold) > LEFT_W) bigSize -= 1;
  text(money(stats.revenue), MARGIN, PAGE_H - 192, { size: bigSize, font: bold, color: WHITE });
  if (previous && previous.revenue > 0) {
    const madeOn = new Date(new Date(data.generatedAt).getTime() + 330 * 60_000)
      .toISOString()
      .slice(0, 10);
    // Today isn't over, so it only names the day before's total.
    const against =
      data.from === data.to && data.to === madeOn
        ? `Yesterday: ${money(previous.revenue)}`
        : `${deltaPct(stats.revenue, previous.revenue)} against ${money(previous.revenue)} before`;
    text(against, MARGIN, PAGE_H - 213, { size: 10, color: WHITE, maxWidth: LEFT_W });
  }
  const by = generatedBy?.name
    ? ` by ${[generatedBy.name.trim(), roleLabel(generatedBy.role)].filter(Boolean).join(', ')}`
    : '';
  text(`Made ${formatWhen(data.generatedAt)}${by}`, MARGIN, PAGE_H - 240, {
    size: 8.5,
    color: SOFT,
    maxWidth: LEFT_W,
  });
  y = PAGE_H - COVER - 8;

  // Four figures.
  const tiles: [string, string, string, Color][] = [
    [
      'Expenses',
      money(stats.expenses),
      stats.expenses > 0
        ? plural(
            expensesByCategory.reduce((n, e) => n + e.count, 0),
            'bill',
          )
        : 'None',
      INK,
    ],
    [
      stats.net < 0 ? 'Loss' : 'Profit',
      money(Math.abs(stats.net)),
      planIncome ? 'With community plans' : 'Earned less expenses',
      stats.net < 0 ? DANGER : GREEN,
    ],
    ['Washes', String(washes), stats.carsWashed > 0 ? `${money(avg)} each` : ' ', INK],
    [
      'Customers',
      String(stats.newCustomers + stats.repeatCustomers),
      `${stats.newCustomers} new, ${stats.repeatCustomers} came back`,
      INK,
    ],
  ];
  const TILE_W = (CONTENT_W - GAP * 3) / 4;
  tiles.forEach(([label, value, hint, color], i) => {
    const x = MARGIN + i * (TILE_W + GAP);
    box(x, y, TILE_W, 70, 11, { color: TINT });
    text(label, x + 12, y - 18, { size: 9, color: BODY });
    let size = 18;
    while (size > 9 && width(value, size, bold) > TILE_W - 24) size -= 0.5;
    text(value, x + 12, y - 41, { size, font: bold, color });
    text(hint, x + 12, y - 57, { size: 7.5, color: MUTED, maxWidth: TILE_W - 20 });
  });
  y -= 70 + GAP;

  // ── The chart ──────────────────────────────────────────────────────────────
  const unit = trendUnit(data.from, data.to);
  const bars = trendBars(unit, jobTrend(data.jobs, unit, data.from, data.to), data.from, data.to);
  const best = bestBar(bars);
  if (best) {
    const CHART = 128;
    wide({
      title: unit === 'hour' ? 'Hour by hour' : unit === 'day' ? 'Day by day' : 'Month by month',
      h: CHART + 18,
      draw: (x, top, w) => {
        text(`Best: ${best.long}, ${money(best.revenue)}`, x + w, top + 14, {
          size: 9,
          color: BODY,
          align: 'right',
        });
        const step = niceStep(best.revenue);
        const max = Math.ceil(best.revenue / step) * step;
        const left = 44;
        const ground = top - CHART;
        const plot = CHART - 12;
        for (let v = 0; v <= max; v += step) {
          const at = ground + (v / max) * plot;
          line(x + left, x + w, at);
          text(money(v), x + left - 7, at - 3, { size: 7.5, color: MUTED, align: 'right' });
        }
        const slot = (w - left) / bars.length;
        const bw = Math.min(26, slot * 0.62);
        const every = bars.length > 24 ? 2 : 1;
        bars.forEach((b, i) => {
          const mid = x + left + slot * (i + 0.5);
          const h = (b.revenue / max) * plot;
          if (h > 0) {
            const r = Math.min(3.5, bw / 2, h);
            page.drawSvgPath(
              `M0 0V${-h + r}Q0 ${-h} ${r} ${-h}H${bw - r}Q${bw} ${-h} ${bw} ${-h + r}V0Z`,
              { x: mid - bw / 2, y: ground, color: b === best ? INDIGO : INDIGO_SOFT },
            );
          }
          if (i % every === 0)
            text(b.short, mid, ground - 12, {
              size: 7.5,
              color: b === best ? INK : MUTED,
              font: b === best ? bold : regular,
              align: 'center',
            });
        });
      },
    });
  }

  // ── Cash and UPI, beside the period before ─────────────────────────────────
  const pays: [string, number, Color][] = [
    ['Cash', stats.cash, INDIGO],
    ['UPI', stats.upi, INDIGO_SOFT],
    ...(stats.other > 0 ? ([['Other', stats.other, GREY]] as [string, number, Color][]) : []),
  ];
  const payCard: Card = {
    title: 'Cash and UPI',
    h: 92,
    draw: (x, top, w) => {
      const R = 34;
      const cx = x + R + 7;
      const cy = top - 46;
      page.drawCircle({ x: cx, y: cy, size: R, borderColor: PALE, borderWidth: 13 });
      let from = 0;
      const total = pays.reduce((s, p) => s + p[1], 0);
      for (const [, amount, color] of pays) {
        if (!amount || !total) continue;
        const part = amount / total;
        if (part > 0.999)
          page.drawCircle({ x: cx, y: cy, size: R, borderColor: color, borderWidth: 13 });
        else {
          const cut = 0.006;
          const a = (from + cut) * 2 * Math.PI;
          const b = Math.max(from + cut + 0.002, from + part - cut) * 2 * Math.PI;
          const p = (t: number) =>
            `${(R * Math.sin(t)).toFixed(3)} ${(-R * Math.cos(t)).toFixed(3)}`;
          page.drawSvgPath(`M${p(a)}A${R} ${R} 0 ${b - a > Math.PI ? 1 : 0} 1 ${p(b)}`, {
            x: cx,
            y: cy,
            borderColor: color,
            borderWidth: 13,
          });
        }
        from += part;
      }
      const lx = cx + R + 24;
      pays.forEach(([label, amount, color], i) => {
        const at = top - (pays.length === 3 ? 12 : 24) - i * 30;
        box(lx, at + 1, 8, 8, 2.5, { color });
        text(label, lx + 14, at - 6, { size: 9.5, color: BODY });
        text(total ? `${Math.round((amount / total) * 100)}%` : '0%', x + w, at - 6, {
          size: 9,
          color: MUTED,
          align: 'right',
        });
        text(money(amount), lx + 14, at - 19, { size: 11, font: bold });
      });
    },
  };
  const compare: Card | null = previous
    ? {
        title: 'Against the period before',
        h: 92,
        draw: (x, top, w) => {
          const cmp: [string, number, number, boolean, boolean][] = [
            ['Earned', stats.revenue, previous.revenue, true, true],
            ['Expenses', stats.expenses, previous.expenses, true, false],
            ['Profit', stats.net, previous.net, true, true],
            ['Washes', stats.carsWashed, previous.carsWashed, false, true],
          ];
          text(
            previous.from === previous.to
              ? prettyDay(previous.from)
              : `${prettyDay(previous.from)} to ${prettyDay(previous.to)}`,
            x,
            top + 3,
            { size: 8, color: MUTED, maxWidth: w },
          );
          cmp.forEach(([label, now, was, isMoney, upIsGood], i) => {
            const at = top - 4 - i * 22;
            const delta = deltaPct(now, was);
            const color =
              delta === '0%' || delta === 'new'
                ? MUTED
                : delta.startsWith('+') === upIsGood
                  ? GREEN
                  : DANGER;
            if (i > 0) line(x, x + w, at);
            text(label, x, at - 14, { size: 9.5, color: BODY });
            text(isMoney ? money(was) : String(was), x + w - 58, at - 14, {
              size: 9.5,
              align: 'right',
              color: BODY,
            });
            text(delta, x + w, at - 14, { size: 9.5, font: bold, color, align: 'right' });
          });
        },
      }
    : null;
  pairs([payCard, compare]);

  // ── The money, and the washes ──────────────────────────────────────────────
  const elsewhere = (stats.doorstepWashes ?? 0) > 0 || (stats.communityWashes ?? 0) > 0;
  pairs([
    rowsCard('Money', [
      { label: 'Washes', value: money(stats.revenue - planSales) },
      ...(planSales
        ? [{ label: `Cards and plans sold (${stats.shopPlansSold ?? 0})`, value: money(planSales) }]
        : []),
      ...(planIncome
        ? [{ label: `Community plans (${stats.planPayments ?? 0})`, value: money(planIncome) }]
        : []),
      { label: 'Expenses', value: stats.expenses > 0 ? `- ${money(stats.expenses)}` : money(0) },
      {
        label: stats.net < 0 ? 'Loss' : 'Profit',
        value: money(Math.abs(stats.net)),
        strong: true,
        color: stats.net < 0 ? DANGER : GREEN,
      },
      { label: 'Discounts given', value: money(stats.discounts) },
    ]),
    rowsCard('Washes and customers', [
      ...(elsewhere
        ? [
            { label: 'At the shop', value: String(stats.carsWashed - (stats.doorstepWashes ?? 0)) },
            {
              label: 'At customers’ homes',
              value: `${stats.doorstepWashes ?? 0}  ·  ${money(stats.doorstepRevenue ?? 0)}`,
            },
            { label: 'At communities', value: String(stats.communityWashes ?? 0) },
          ]
        : []),
      { label: 'Average for one wash', value: stats.carsWashed > 0 ? money(avg) : '-' },
      { label: 'New customers', value: String(stats.newCustomers) },
      { label: 'Came back', value: String(stats.repeatCustomers) },
      { label: 'In the shop now, not paid', value: String(stats.pendingNow) },
      { label: 'Cancelled', value: String(stats.voided) },
    ]),
  ]);

  const gstRate = gst ? (gst.rateBp / 100).toFixed(gst.rateBp % 100 === 0 ? 0 : 1) : '0';
  pairs([
    barsCard(
      'Where money was spent',
      expensesByCategory.map((e) => ({
        label: `${e.label} (${plural(e.count, 'bill')})`,
        value: money(e.amount),
        n: e.amount,
      })),
    ),
    gst && gst.rateBp > 0
      ? rowsCard(`GST at ${gstRate}%`, [
          { label: 'Before tax', value: money(gst.taxable) },
          { label: 'CGST', value: money(gst.cgst) },
          { label: 'SGST', value: money(gst.sgst) },
          { label: 'Total with GST', value: money(stats.revenue + planIncome), strong: true },
          ...(gst.legalName ? [{ label: 'Name', value: gst.legalName }] : []),
          ...(gst.gstin ? [{ label: 'GSTIN', value: gst.gstin }] : []),
        ])
      : null,
    barsCard(
      'Most sold',
      insights.topServices.map((s) => ({ label: s.name, value: String(s.n), n: s.n })),
    ),
    barsCard(
      'Vehicles',
      insights.topVehicles.map((v) => ({
        label: v.name,
        value: `${v.n}  ·  ${Math.round((v.n / insights.liveCount) * 100)}%`,
        n: v.n,
      })),
    ),
    barsCard(
      'Busiest hours',
      insights.peakHours.map((h) => ({
        label: `${hourName(h.hour)} to ${hourName(h.hour + 1)}`,
        value: `${h.n}  ·  ${money(h.revenue)}`,
        n: h.n,
      })),
    ),
    barsCard(
      'Money collected by',
      insights.topCollectors.map((c) => ({
        label: c.name,
        value: `${c.n}  ·  ${money(c.revenue)}`,
        n: c.revenue,
      })),
    ),
  ]);

  // ── Tables: they run on over pages, with their heading again ───────────────
  interface Column {
    title: string;
    /** Left edge, from the margin. */
    x: number;
    w: number;
    align?: 'left' | 'right';
  }
  const tableHead = (cols: Column[]) => {
    box(MARGIN, y, CONTENT_W, 22, 7, { color: TINT });
    for (const c of cols) {
      text(c.title, c.align === 'right' ? MARGIN + c.x + c.w : MARGIN + c.x, y - 14.5, {
        size: 8.5,
        font: bold,
        color: INDIGO,
        align: c.align,
        maxWidth: c.w,
      });
    }
    y -= 22;
  };
  const table = (
    title: string,
    cols: Column[],
    count: number,
    h: number,
    draw: (i: number, top: number) => void,
  ) => {
    // Its title, heading and first rows stay together.
    ensure(34 + 22 + h * Math.min(count, 3));
    y -= 8;
    text(title, MARGIN, y - 12, { size: 14, font: bold });
    y -= 26;
    tableHead(cols);
    for (let i = 0; i < count; i++) {
      if (y - h < BOTTOM) {
        newPage();
        tableHead(cols);
      } else if (i > 0) line(MARGIN + 10, PAGE_W - MARGIN - 10, y);
      draw(i, y);
      y -= h;
    }
    y -= GAP;
  };
  const cell = (c: Column, t: string, baseline: number, o: TextOptions = {}) =>
    text(t, c.align === 'right' ? MARGIN + c.x + c.w : MARGIN + c.x, baseline, {
      size: 9.5,
      align: c.align,
      maxWidth: c.w,
      ...o,
    });

  if (insights.days.length > 1) {
    const half = Math.ceil(insights.days.length / 2);
    const toRow = (d: (typeof insights.days)[number]): Row => ({
      label: `${d.label}  ·  ${plural(d.n, 'wash', 'washes')}`,
      value: money(d.revenue),
    });
    // A page holds about 30 rows; a longer period is a table instead.
    if (insights.days.length <= 31) {
      pairs([
        rowsCard('Washes, each day', insights.days.slice(0, half).map(toRow)),
        rowsCard(' ', insights.days.slice(half).map(toRow)),
      ]);
    } else {
      const cols: [Column, Column, Column] = [
        { title: 'Day', x: 10, w: 200 },
        { title: 'Washes', x: 230, w: 90, align: 'right' },
        { title: 'Money', x: 340, w: CONTENT_W - 350, align: 'right' },
      ];
      table('Washes, each day', cols, insights.days.length, ROW, (i, top) => {
        const d = insights.days[i]!;
        cell(cols[0], d.label, top - 14);
        cell(cols[1], String(d.n), top - 14, { color: BODY });
        cell(cols[2], money(d.revenue), top - 14, { font: bold });
      });
    }
  }

  if (insights.topCustomers.length) {
    const cols: [Column, Column, Column, Column] = [
      { title: 'Customer', x: 10, w: 190 },
      { title: 'Phone', x: 210, w: 110 },
      { title: 'Visits', x: 330, w: 60, align: 'right' },
      { title: 'Paid', x: 400, w: CONTENT_W - 410, align: 'right' },
    ];
    table('Top customers', cols, insights.topCustomers.length, 23, (i, top) => {
      const c = insights.topCustomers[i]!;
      cell(cols[0], c.name, top - 15, { font: bold });
      cell(cols[1], c.phone ? formatPhone(c.phone) : '-', top - 15, { color: BODY });
      cell(cols[2], String(c.n), top - 15, { color: BODY });
      cell(cols[3], money(c.revenue), top - 15, { font: bold });
    });
  }

  if (staff.length) {
    const cols: [Column, Column, Column, Column, Column] = [
      { title: 'Name', x: 10, w: 160 },
      { title: 'Washed', x: 180, w: 60, align: 'right' },
      { title: 'Services sold', x: 250, w: 75, align: 'right' },
      { title: 'Commission', x: 335, w: 75, align: 'right' },
      { title: 'Collected', x: 420, w: CONTENT_W - 430, align: 'right' },
    ];
    table('Staff', cols, staff.length, 23, (i, top) => {
      const m = staff[i]!;
      cell(cols[0], m.name, top - 15, { font: bold });
      cell(cols[1], String(m.washesDone + m.communityWashes), top - 15, { color: BODY });
      cell(cols[2], String(m.servicesSold), top - 15, { color: BODY });
      cell(cols[3], m.commission > 0 ? money(m.commission) : '-', top - 15, { color: BODY });
      cell(cols[4], money(m.collected), top - 15, { font: bold });
    });
  }

  // ── Rewards and stock ──────────────────────────────────────────────────────
  const low = stock.filter((s) => s.low);
  const fine = stock.filter((s) => !s.low);
  const shownFine = fine.slice(0, 14);
  const stockRow = (s: (typeof stock)[number]): Row => ({
    label: s.name,
    value: `${s.balance} ${s.unit}`,
    color: s.low ? DANGER : INK,
  });
  const hasRewards =
    rewards &&
    (rewards.freeWashes > 0 ||
      rewards.giftsGiven > 0 ||
      rewards.giftsOwedNow > 0 ||
      rewards.freeValue > 0);
  pairs([
    cards
      ? rowsCard('Membership cards', [
          ...cards.sold
            .filter((c) => c.count > 0)
            .map((c) => ({ label: `${c.name} (${c.count} sold)`, value: money(c.paid) })),
          { label: 'Cards running now', value: String(cards.running) },
          {
            label: 'Washes still to give',
            value: String(cards.washesOwed.reduce((n, w) => n + w.left, 0)),
            note: cards.washesOwed.map((w) => `${w.left} ${w.name}`).join(', ') || undefined,
          },
          { label: 'Money taken for those washes', value: money(cards.moneyForWashesOwed), color: AMBER },
          { label: 'Credit to give', value: money(cards.creditOwed) },
        ])
      : null,
    hasRewards
      ? rowsCard('Rewards', [
          {
            label: 'Free washes',
            value: String(rewards.freeWashes),
            note: 'Their value is inside Discounts',
          },
          { label: 'Given free', value: money(rewards.freeValue) },
          {
            label: 'Gifts given',
            value: String(rewards.giftsGiven),
            note: rewards.gifts.length
              ? rewards.gifts
                  .map((g) =>
                    g.unit === 'pcs' ? `${g.name} x ${g.quantity}` : `${g.name} ${g.label}`,
                  )
                  .join(', ')
              : undefined,
          },
          {
            label: 'Gifts still owed',
            value: String(rewards.giftsOwedNow),
            color: rewards.giftsOwedNow > 0 ? AMBER : INK,
          },
        ])
      : null,
    rowsCard('Buy soon', low.slice(0, 25).map(stockRow)),
    rowsCard(
      fine.length > shownFine.length
        ? `In stock (${shownFine.length} of ${fine.length})`
        : 'In stock',
      shownFine.map(stockRow),
    ),
  ]);

  // ── Every wash ─────────────────────────────────────────────────────────────
  if (data.jobs.length) {
    const cols: [Column, Column, Column, Column] = [
      { title: 'When', x: 10, w: 60 },
      { title: 'Customer and wash', x: 78, w: 200 },
      { title: 'Vehicle', x: 288, w: 108 },
      { title: 'Amount', x: 402, w: CONTENT_W - 412, align: 'right' },
    ];
    table(`Every wash (${data.jobs.length})`, cols, data.jobs.length, 34, (i, top) => {
      const job = data.jobs[i]!;
      const voided = /void|cancel/i.test(job.status);
      const a = top - 14;
      const b = top - 26;
      const small = { size: 8, color: MUTED };
      cell(cols[0], shortDay(job.createdAt), a, { font: bold });
      cell(cols[0], shortTime(job.createdAt), b, small);
      cell(
        cols[1],
        job.customerName?.trim() ||
          (job.customerPhone ? formatPhone(job.customerPhone) : 'Customer'),
        a,
        { font: bold },
      );
      const services = job.planSale
        ? 'Wash card or plan sold at the shop'
        : job.services.join(', ') || '-';
      cell(
        cols[1],
        job.discount > 0 ? `${money(job.discount)} off  ·  ${services}` : services,
        b,
        small,
      );
      cell(cols[2], plate(job.registrationNumber), a);
      cell(cols[2], job.vehicleType || '-', b, small);
      cell(cols[3], money(job.total), a, { size: 10.5, font: bold, color: voided ? FAINT : INK });
      const status = voided
        ? 'Cancelled'
        : job.status === 'paid'
          ? [
              job.paymentMethod ? paymentLabel(job) : 'Paid',
              job.paidBy ? job.paidBy.split(/\s+/)[0] : null,
            ]
              .filter(Boolean)
              .join('  ·  ')
          : 'Not paid yet';
      cell(cols[3], status, b, {
        size: 8,
        color: voided ? DANGER : job.status === 'paid' ? GREEN : AMBER,
      });
    });
  } else {
    ensure(40);
    text('No washes in this period.', PAGE_W / 2, y - 20, {
      size: 11,
      color: MUTED,
      align: 'center',
    });
    y -= 30;
  }

  // ── The shop's details, to close ───────────────────────────────────────────
  const contact = [
    apiShop?.businessName?.trim(),
    apiShop?.address?.trim(),
    apiShop?.phone?.trim() ? `Phone ${formatPhone(apiShop.phone)}` : null,
    gst?.gstin?.trim() ? `GSTIN ${gst.gstin.trim()}` : null,
    apiShop?.owners?.length
      ? `Owner${apiShop.owners.length > 1 ? 's' : ''}: ${apiShop.owners.map((o) => o.name).join(', ')}`
      : null,
  ]
    .filter(Boolean)
    .join('  ·  ');
  if (contact) {
    const lines = wrap(contact, 8.5, regular, CONTENT_W - 40);
    const h = lines.length * 13 + 14;
    // Not worth a page of its own.
    if (y - h >= BOTTOM)
      lines.forEach((l, i) =>
        text(l, PAGE_W / 2, y - 16 - i * 13, { size: 8.5, color: MUTED, align: 'center' }),
      );
  }

  pages.forEach((p, i) => {
    page = p;
    line(MARGIN, PAGE_W - MARGIN, 40);
    text(`Private: for ${shopName} only`, MARGIN, 25, {
      size: 8,
      color: MUTED,
      maxWidth: CONTENT_W - 180,
    });
    text(
      `Mana Wash Manager ${APP_VERSION}   ·   Page ${i + 1} of ${pages.length}`,
      PAGE_W - MARGIN,
      25,
      { size: 8, color: MUTED, align: 'right' },
    );
  });

  doc.setTitle(pdfSafe(`${shopName} report, ${dates}`));
  return doc.save();
}

const fileSafe = (s: string) => s.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '');

export function reportFilename(data: ReportExportPayload, shopName?: string): string {
  const shop = fileSafe(shopName ?? SHOP.name) || 'Shop';
  return `${shop}-Report-${fileSafe(data.label) || data.from}-${data.to}.pdf`;
}
