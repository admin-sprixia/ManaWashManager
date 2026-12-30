import { clockMinutes, formatClock, offDaysOf, WEEKDAY_LABELS, type OpeningHours } from './openingHours';
import type { VehicleCategory } from './types';
import { PRICE_SIZES, priceSize, priceSizeOfBody, type PriceSize } from './priceSizes';
import { buildPlan, MONTHLY_PLAN_VALID_MONTHS, PLAN_GRACE_DAYS, PLAN_LENGTHS, PLAN_WASHES_A_MONTH, upgradeWashes } from './washPlans';
import type { ServiceKind } from './serviceNetwork';
import { bodyTypeDef, bodyTypeForName } from './vehicleCatalog';
import { VEHICLE_MAKES, vehicleGuideRows, vehicleTypeKeysFor, type VehicleGuideRow, type VehicleModelEdit } from './vehicleMakes';
import { istDay } from './places';
import { CARD_MAX_CARS, FOUNDER_CARDS, FOUNDER_RENEW_DAYS } from './memberCards';

/**
 * The WhatsApp assistant on the business number. "Hi" gets the welcome: the banner, a greeting by
 * name, today's hours, the address and phone, and Car services / Bike services / Get Directions.
 * Prices go by size (see priceSizes.ts): Car services lists Hatchback, Sedan / Compact SUV and
 * SUV / 7-seater with
 * well-known models, and a size shows its washes, the Premium Care add-on and monthly plans,
 * numbered; a number shows what's included, PLANS the 3- and 12-month plans. "Not sure?" walks
 * company → model ("Brezza is a Mid-size car"), and a typed model name works too. Everything is
 * in English or Telugu: writing in Telugu (or "తెలుగు") switches. Pure: the API feeds in the
 * branches, who's writing and what they sent, and sends back what this returns.
 *
 * Every button and list row carries everything the next step needs in its id
 * ("sz|<branch>|large", "pr|<branch>|Maruti Suzuki|Brezza"), so the assistant keeps no
 * conversation state beyond the customer's language and the last list they saw, which the API
 * stores.
 */

// WhatsApp's limits for interactive messages.
export const WA_MAX_BUTTONS = 3;
export const WA_MAX_LIST_ROWS = 10;
export const WA_BUTTON_TITLE_MAX = 20;
export const WA_ROW_TITLE_MAX = 24;
export const WA_ROW_DESCRIPTION_MAX = 72;
export const WA_BUTTONS_BODY_MAX = 1024;
export const WA_LIST_BODY_MAX = 4096;
export const WA_FOOTER_MAX = 60;
export const WA_ID_MAX = 200;

export interface ChatBranch {
  id: string;
  name: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  location: { latitude: number; longitude: number } | null;
  hours: OpeningHours;
  reviewUrl: string | null;
  vehicleTypes: { id: string; name: string; category: VehicleCategory; bodyKey: string | null }[];
  /** Hub services in menu order, prices in paise. */
  services: {
    id: string;
    name: string;
    popular: boolean;
    /** Add-ons are listed apart, as "+₹249 with wash 1, 2 or 3". */
    kind?: ServiceKind;
    /** Not on sale yet: listed in its place with "(🔜 Coming soon)", never sold. */
    comingSoon?: boolean;
    description?: string | null;
    /** What's included, one short line each. */
    checklist?: string[];
    durationMin?: number | null;
    prices: { vehicleTypeId: string; price: number }[];
  }[];
  /** Cars in the shop right now (for "Is it busy now?"); absent = not known. */
  queue?: { washing: number; waiting: number } | null;
  /** Wash plans sold at the shop, prices in paise. */
  plans: {
    name: string;
    washes: number;
    months: number;
    popular: boolean;
    /** The wash each visit gets, and the better one every Nth visit. */
    serviceName?: string | null;
    upgrade?: { every: number; name: string } | null;
    prices: { vehicleTypeId: string; total: number; listTotal: number }[];
  }[];
  /** Membership cards sold here, prices in paise. Where a vehicle has cards, they're offered instead of plans. */
  cards?: ChatCardOffer[];
  /** The founder cards' packs, only while some of the 50 are left. */
  founder?: ChatCardOffer[];
}

export interface ChatCardOffer {
  name: string;
  /** "Gold", as printed. */
  colour: string;
  months: number;
  washes: { name: string; count: number }[];
  prices: { vehicleTypeId: string; total: number; listTotal: number }[];
}

export type ChatLang = 'en' | 'te';

/** Who's writing, as far as we know them. */
export interface ChatPerson {
  /** Their name on our books, else on their WhatsApp profile. */
  name: string | null;
  /** They've washed with us or written to us before. */
  returning: boolean;
  /** The language they picked earlier, if any. */
  lang: ChatLang | null;
  /** The list they saw last ("sz|<branch>|large", "pr|<branch>|<make>|<model>", "pl|…"), so a number picks from it. */
  context?: string | null;
  /** A teammate replied lately: typed messages go to them, not the assistant. */
  paused?: boolean;
  /** They're a customer on our books: their vehicles, plans, rewards and recent bills. */
  account?: ChatAccount | null;
}

/**
 * A customer's own details, read for the number writing to us (never anyone else's): shown in
 * the welcome and in My plan / My washes / My rewards. Days are India dates (YYYY-MM-DD).
 */
export interface ChatAccount {
  /** Their number, for Refer a friend ("give the counter my number"). */
  phone: string;
  vehicles: ChatAccountVehicle[];
  /** Their last paid washes, newest first (at most CHAT_WASHES_MAX). */
  washes: ChatAccountWash[];
  /** They've had a paid wash, so they can refer friends. */
  canRefer: boolean;
  /** Membership card credit (paise) waiting for their next card, and the first day some of it ends. */
  credit?: { amount: number; useBy: string } | null;
}

export interface ChatAccountVehicle {
  branchId: string;
  registrationNumber: string;
  category: VehicleCategory;
  /** India date of the last paid wash; null = none yet. */
  lastWashOn: string | null;
  /** Running wash plans: what's left of each wash in the pack, and the days washes were used. */
  plans: {
    title: string;
    /** On a membership card: its number ("MW 2001") and the page its QR opens. */
    card?: { label: string; link: string } | null;
    /** Last day to use it (the plan's end plus its grace week). */
    useBy: string;
    washesLeft: number;
    washesTotal: number;
    items: { name: string; left: number }[];
    /** Days a wash was used, newest first. */
    usedOn: string[];
  }[];
  /** Stamp cards with something on them. */
  cards: { name: string; stamps: number; every: number; free: number }[];
  /** Welcome gifts waiting at the counter. */
  gifts: string[];
  /** Discount coupons to use on this vehicle. */
  coupons: { percent: number; useBy: string }[];
}

export interface ChatAccountWash {
  id: string;
  branchId: string;
  /** When it was paid (ISO). */
  paidAt: string;
  registrationNumber: string;
  lines: { name: string; quantity: number; amount: number }[];
  subtotal: number;
  discount: number;
  discountReason: string | null;
  total: number;
  method: 'cash' | 'upi' | 'other' | null;
  /** Split bill: its cash part (the rest by `method`). */
  cashAmount: number | null;
  /** A wash plan paid for it. */
  planWash: boolean;
}

/** A vehicle shows "last washed on …" in the welcome this many days after its last wash. */
export const CHAT_DUE_DAYS = 15;
/** A plan this close to its last day gets the "use them or renew" line. */
export const CHAT_PLAN_ENDING_DAYS = 7;
/** Bills kept for My washes. */
export const CHAT_WASHES_MAX = 5;
/** Vehicles shown in the welcome; the rest are in My plan / My rewards. */
const WELCOME_VEHICLES_MAX = 3;

export interface ChatContext {
  /** The name customers know, e.g. "Sri Mana Wash". */
  businessName: string;
  branches: ChatBranch[];
  /** Head office's changes to the model list. */
  edits?: readonly VehicleModelEdit[];
  /** The picture on top of the welcome (a public https link). */
  bannerUrl?: string | null;
  person?: ChatPerson | null;
  /** For the greeting and today's hours (India time); defaults to now. */
  now?: Date;
  /** The Services & Prices Flow is published: Car / Bike opens it instead of the company list. */
  flows?: boolean;
}

/** What the customer sent: words, a tap on a button or list, or a photo / voice note / file. */
export type ChatInput = { kind: 'text'; text: string } | { kind: 'choice'; id: string } | { kind: 'media' };

export interface ChatButton {
  id: string;
  title: string;
}
export interface ChatRow {
  id: string;
  title: string;
  description?: string;
}

export type ChatMessage =
  | { type: 'text'; text: string }
  | { type: 'buttons'; text: string; buttons: ChatButton[]; footer?: string; imageUrl?: string }
  | { type: 'list'; text: string; button: string; title: string; rows: ChatRow[]; footer?: string }
  /** One button that opens a link (Google Maps, the review page). */
  | { type: 'link'; text: string; button: string; url: string; footer?: string }
  /** One button that opens the Services & Prices Flow; `token` says which branch and vehicle. */
  | { type: 'flow'; text: string; button: string; token: string }
  | { type: 'location'; latitude: number; longitude: number; name: string; address: string };

export interface ChatResult {
  messages: ChatMessage[];
  /** The customer asked for no more offers and reminders (STOP), or asked for them again (START). */
  marketing?: 'stop' | 'start';
  /** The language to answer this customer in from now on, when it changed. */
  lang?: ChatLang;
  /** The price list just sent, to remember for this customer (see ChatPerson.context). */
  context?: string;
  /** Something only a person can answer: it waits in the team's inbox. */
  forTeam?: true;
}

const STOP_WORDS = new Set(['stop', 'unsubscribe', 'stop offers', 'no offers', 'opt out', 'optout']);
const START_WORDS = new Set(['start', 'subscribe', 'opt in', 'optin']);
const THANKS =
  /^(thanks?( you)?|thank u|thx|ty|ok(ay)?|k|👍|🙏|super|great|nice|good|ధన్యవాదాలు|థాంక్స్|థ్యాంక్స్|సరే)(\s|[.!]|🙏|👍|😊)*$/iu;
const TELUGU_SCRIPT = /[ఀ-౿]/u;
/** "Hi", "hello", "menu", "prices"…: answered with the welcome. Anything else unrecognised is a question for the team. */
const GREETING =
  /^(h+i+|hai|hey+|hello+|helo|hlo|hola|namaste|namaskaram|namaskar|good (morning|afternoon|evening)|gm|menu|price|prices|rate|rates|cost|services?|start over|నమస్కారం|నమస్తే|హాయ్|హలో)$/iu;
const TELUGU_WORDS = new Set(['telugu', 'తెలుగు']);
/** Asks for the wash plans of the last price list. */
const PLAN_WORDS = new Set(['plan', 'plans', 'monthly plan', 'monthly plans', 'wash plan', 'wash plans', 'ప్లాన్', 'ప్లాన్లు', 'ప్లాన్‌లు',
  'card', 'cards', 'wash card', 'wash cards', 'membership', 'membership card', 'membership cards', 'కార్డ్', 'కార్డులు', 'మెంబర్‌షిప్']);
const ENGLISH_WORDS = new Set(['english', 'ఇంగ్లీష్']);
/** Typed shortcuts to a customer's own details. Matched on the message with punctuation dropped. */
const MY_PLAN_WORDS = new Set([
  'my plan', 'my plans', 'my card', 'my credit', 'credit', 'balance', 'plan balance', 'my balance', 'washes left', 'how many washes left', 'how many washes',
  'remaining washes', 'remaining', 'pending washes', 'నా ప్లాన్', 'బ్యాలెన్స్', 'ఎన్ని వాష్‌లు ఉన్నాయి', 'మిగిలిన వాష్‌లు',
]);
const BILL_WORDS = new Set([
  'bill', 'bills', 'my bill', 'my bills', 'last bill', 'receipt', 'invoice', 'my washes', 'history', 'wash history', 'బిల్లు', 'బిల్', 'బిల్లులు',
]);
const REWARD_WORDS = new Set([
  'reward', 'rewards', 'my rewards', 'stamp', 'stamps', 'stamp card', 'free wash', 'gift', 'my gift', 'coupon', 'coupons', 'రివార్డ్స్', 'గిఫ్ట్', 'కూపన్',
]);
const BUSY_WORDS = new Set([
  'busy', 'is it busy', 'is it busy now', 'rush', 'queue', 'any queue', 'waiting time', 'wait time', 'crowd', 'రద్దీ', 'రష్', 'క్యూ',
]);
const REFER_WORDS = new Set(['refer', 'referral', 'refer a friend', 'invite', 'invite a friend', 'రెఫర్']);

/** The language a message is written in, if it says: Telugu script means Telugu. */
export function chatLanguageOf(text: string): ChatLang | null {
  return TELUGU_SCRIPT.test(text) ? 'te' : null;
}

const PAGE_ROWS = WA_MAX_LIST_ROWS - 1;
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;
const alnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const cut = (s: string, max: number) => ([...s].length <= max ? s : `${[...s].slice(0, max - 1).join('')}…`);

// ─── Ids ─────────────────────────────────────────────────────────────────────

const id = (...parts: (string | number)[]) => parts.map((p) => String(p).replace(/\|/g, '/')).join('|');

/** The quick-reply id on the bill's "Rate us" button. */
export const rateChoiceId = (branchId: string) => id('rate', branchId);

// ─── One conversation turn ───────────────────────────────────────────────────

/** What every reply needs: the business, who's writing, in which language, and when. */
interface Turn {
  ctx: ChatContext;
  lang: ChatLang;
  now: Date;
  edits: readonly VehicleModelEdit[];
}
const te = (t: Turn) => t.lang === 'te';
/** English or Telugu. */
const say = (t: Turn, en: string, telugu: string) => (te(t) ? telugu : en);

// ─── Time (India) ────────────────────────────────────────────────────────────

const IST_OFFSET_MINUTES = 5 * 60 + 30;
function indiaClock(now: Date): { day: number; minutes: number } {
  const d = new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000);
  return { day: d.getUTCDay(), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

const TE_WEEKDAYS = ['ఆదివారం', 'సోమవారం', 'మంగళవారం', 'బుధవారం', 'గురువారం', 'శుక్రవారం', 'శనివారం'] as const;

/** "07:30" → "ఉదయం 7:30", "20:00" → "రాత్రి 8". */
function teluguClock(value: string): string {
  const minutes = clockMinutes(value);
  const h24 = Math.floor(minutes / 60);
  const m = minutes % 60;
  const part = h24 < 4 ? 'తెల్లవారుజామున' : h24 < 12 ? 'ఉదయం' : h24 < 16 ? 'మధ్యాహ్నం' : h24 < 19 ? 'సాయంత్రం' : 'రాత్రి';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${part} ${h12}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

const clock = (t: Turn, value: string) => (te(t) ? teluguClock(value) : formatClock(value));

function hoursRange(t: Turn, h: OpeningHours): string | null {
  return h.opensAt && h.closesAt ? `${clock(t, h.opensAt)} – ${clock(t, h.closesAt)}` : null;
}

/** "🕗 Open today: 7 am – 8 pm", or when it opens next if it's closed now. */
function todayLine(t: Turn, h: OpeningHours): string | null {
  const range = hoursRange(t, h);
  if (!range || !h.opensAt || !h.closesAt) return null;
  const off = offDaysOf(h);
  const { day, minutes } = indiaClock(t.now);
  const workday = !off.includes(day);
  if (workday && minutes < clockMinutes(h.closesAt)) return say(t, `🕗 Open today: ${range}`, `🕗 ఈరోజు: ${range}`);
  const ahead = [1, 2, 3, 4, 5, 6, 7].find((k) => !off.includes((day + k) % 7));
  if (ahead == null) return null;
  const nextDay = (day + ahead) % 7;
  const when =
    ahead === 1 ? say(t, 'tomorrow', 'రేపు') : say(t, WEEKDAY_LABELS[nextDay]!, TE_WEEKDAYS[nextDay]!);
  const opens = clock(t, h.opensAt);
  return workday
    ? say(t, `🌙 Closed for today · Opens ${when} at ${opens}`, `🌙 ఈరోజుకి మూసేశాం · ${when} ${opens} కి తెరుస్తాం`)
    : say(t, `🔒 Closed today · Opens ${when} at ${opens}`, `🔒 ఈరోజు సెలవు · ${when} ${opens} కి తెరుస్తాం`);
}

// ─── Vehicles at a branch ────────────────────────────────────────────────────

type VehicleType = ChatBranch['vehicleTypes'][number];
type Service = ChatBranch['services'][number];
type Plan = ChatBranch['plans'][number];

/** A vehicle type's catalog key: its linked body type, else what its name suggests. */
function typeKey(t: VehicleType): string | null {
  return t.bodyKey ?? bodyTypeForName(t.name)?.key ?? null;
}

/** The branch's vehicle type for a listed model (Swift → Hatchback), best fit first. */
export function chatVehicleType(
  branch: ChatBranch,
  make: string,
  model: string,
  edits: readonly VehicleModelEdit[] = [],
): VehicleType | null {
  const keys = vehicleTypeKeysFor(make, model, edits);
  if (!keys) return null;
  for (const key of keys) {
    const match = branch.vehicleTypes.find((t) => typeKey(t) === key);
    if (match) return match;
  }
  return null;
}

/** The branch sells something for this vehicle type (coming-soon services don't count). */
const priced = (branch: ChatBranch, typeId: string) =>
  branch.services.some((s) => !s.comingSoon && s.prices.some((p) => p.vehicleTypeId === typeId && p.price > 0));

/** The listed models this branch washes and has prices for, in one category. */
function modelsAt(branch: ChatBranch, category: VehicleCategory, edits: readonly VehicleModelEdit[]): VehicleGuideRow[] {
  return vehicleGuideRows(edits).filter((r) => {
    if (r.category !== category) return false;
    const t = chatVehicleType(branch, r.make, r.model, edits);
    return !!t && priced(branch, t.id);
  });
}

/** Companies in the order people pick them (Maruti Suzuki first), then ones head office added. */
function makesAt(branch: ChatBranch, category: VehicleCategory, edits: readonly VehicleModelEdit[]): string[] {
  const present = new Set(modelsAt(branch, category, edits).map((r) => r.make));
  const ordered = VEHICLE_MAKES.filter((m) => m.category === category && present.has(m.name)).map((m) => m.name);
  const extra = [...present].filter((m) => !ordered.includes(m)).sort((a, b) => a.localeCompare(b));
  return [...new Set([...ordered, ...extra])];
}

/** The vehicle type that stands for a size's prices at the branch: its first priced body type. */
function sizeType(b: ChatBranch, size: PriceSize): VehicleType | null {
  for (const key of size.bodyKeys) {
    const match = b.vehicleTypes.find((v) => typeKey(v) === key && priced(b, v.id));
    if (match) return match;
  }
  return null;
}

/** The sizes the branch has prices for, in one category. */
function sizesAt(b: ChatBranch, category: VehicleCategory): PriceSize[] {
  return PRICE_SIZES.filter((s) => s.category === category && sizeType(b, s));
}

/** The categories the branch has prices for, cars first. */
function categoriesAt(b: ChatBranch, edits: readonly VehicleModelEdit[]): VehicleCategory[] {
  return (['car', 'bike'] as const).filter((c) => sizesAt(b, c).length > 0 || modelsAt(b, c, edits).length > 0);
}

// ─── Shared pieces ───────────────────────────────────────────────────────────

function branchLine(t: Turn, b: ChatBranch): string {
  const place = b.city ? `, ${b.city}` : '';
  return t.ctx.branches.length > 1 ? `*${b.name}*${place}` : `*${t.ctx.businessName}*${place}`;
}

const placeName = (t: Turn, b: ChatBranch) => (t.ctx.branches.length > 1 ? b.name : t.ctx.businessName);

function formatPhone(phone: string): string {
  const d = phone.replace(/\D/g, '').slice(-10);
  return d.length === 10 ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : phone;
}

/** "Ravi Kumar" → "Ravi"; nothing usable → null. */
function firstName(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{M}.'-]/gu, '') ?? '';
  return [...first].length >= 2 ? cut(first, 20) : null;
}

/** "3 & 12", "3, 6 & 12". */
function joinAnd(parts: string[], and = '&'): string {
  return parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} ${and} ${parts[parts.length - 1]}`;
}

const sizeName = (t: Turn, s: PriceSize) => (te(t) ? s.te.name : s.name);

const categoryButton = (t: Turn, b: ChatBranch, category: VehicleCategory): ChatButton =>
  category === 'bike'
    ? { id: id('cat', b.id, 'bike'), title: say(t, '🏍️ Bike services', '🏍️ బైక్ సర్వీసులు') }
    : { id: id('cat', b.id, 'car'), title: say(t, '🚗 Car services', '🚗 కార్ సర్వీసులు') };
const directionsButton = (t: Turn, b: ChatBranch): ChatButton => ({ id: id('loc', b.id), title: say(t, '📍 Get Directions', '📍 దారి చూపించు') });
const talkButton = (t: Turn, b: ChatBranch): ChatButton => ({ id: id('talk', b.id), title: say(t, '📞 Talk to us', '📞 మాతో మాట్లాడండి') });
const menuFooter = (t: Turn) => say(t, 'Send Hi any time for the menu', 'మెనూ కోసం ఎప్పుడైనా Hi పంపండి');

/** Car services and Bike services (whichever the branch has), Get Directions, and Talk to us if there's room. */
function mainButtons(t: Turn, b: ChatBranch): ChatButton[] {
  const cats = categoriesAt(b, t.edits);
  return [...cats.map((c) => categoryButton(t, b, c)), directionsButton(t, b), talkButton(t, b)].slice(0, WA_MAX_BUTTONS);
}

// ─── The welcome ─────────────────────────────────────────────────────────────

function greeting(t: Turn): string {
  const p = t.ctx.person;
  const name = firstName(p?.name);
  if (te(t)) {
    const who = name ? `, ${name} గారు` : '';
    return p?.returning ? `మళ్ళీ స్వాగతం${who}! 👋` : `నమస్కారం${who}! 👋`;
  }
  const who = name ? `, ${name}` : '';
  if (p?.returning) return `Welcome back${who}! 👋`;
  const { minutes } = indiaClock(t.now);
  const part = minutes < 12 * 60 ? 'morning' : minutes < 17 * 60 ? 'afternoon' : 'evening';
  return `Good ${part}${who}! 👋`;
}

/**
 * The banner, a greeting with today's hours, and Car services / Bike services / Get Directions.
 * There's no language button: a line says how to switch, and writing in Telugu switches anyway.
 */
function welcome(t: Turn, b: ChatBranch): ChatMessage {
  const account = t.ctx.person?.account;
  if (account) return accountWelcome(t, b, account);
  const returning = !!t.ctx.person?.returning;
  const where = branchLine(t, b);
  const cats = categoriesAt(b, t.edits);
  const bikesOnly = cats.length === 1 && cats[0] === 'bike';
  const carsOnly = cats.length === 1 && cats[0] === 'car';
  const today = todayLine(t, b.hours);
  const address = b.address ?? b.city;
  const text = [
    greeting(t),
    te(t)
      ? returning
        ? `${where} కి మళ్ళీ వచ్చినందుకు సంతోషం.`
        : `${where} కి స్వాగతం.`
      : returning
        ? `Great to see you again at ${where}.`
        : `Welcome to ${where}.`,
    te(t)
      ? carsOnly
        ? 'కార్లకు ప్రొఫెషనల్ వాష్.'
        : bikesOnly
          ? 'బైక్‌లకు ప్రొఫెషనల్ వాష్.'
          : 'కార్లు, బైక్‌లకు ప్రొఫెషనల్ వాష్.'
      : carsOnly
        ? 'Professional car care.'
        : bikesOnly
          ? 'Professional bike care.'
          : 'Professional car and bike care.',
    ...(today || address || b.phone ? [''] : []),
    ...(today ? [today] : []),
    ...(address ? [`📍 ${address}`] : []),
    ...(b.phone ? [`📞 ${formatPhone(b.phone)}`] : []),
    '',
    say(t, 'How can we help you today?', 'మీకు ఎలా సహాయం చేయగలం?'),
    say(t, '(తెలుగు కోసం "తెలుగు" అని టైప్ చేయండి)', '(For English, type "English")'),
  ].join('\n');
  return {
    type: 'buttons',
    ...(t.ctx.bannerUrl ? { imageUrl: t.ctx.bannerUrl } : {}),
    text,
    buttons: mainButtons(t, b),
  };
}

// ─── Their account: plans, stamps, gifts and bills ───────────────────────────

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const TE_MONTHS = ['జనవరి', 'ఫిబ్రవరి', 'మార్చి', 'ఏప్రిల్', 'మే', 'జూన్', 'జులై', 'ఆగస్టు', 'సెప్టెంబర్', 'అక్టోబర్', 'నవంబర్', 'డిసెంబర్'] as const;

/** "6 Dec", or "6 Dec 2027" when it isn't this year. Telugu month names in Telugu. */
function dayText(t: Turn, day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  const month = te(t) ? TE_MONTHS[m - 1]! : EN_MONTHS[m - 1]!;
  const year = y === Number(istDay(t.now).slice(0, 4)) ? '' : ` ${y}`;
  return `${d} ${month}${year}`;
}

/** Whole days from today (India) to `day`; negative when it's past. */
function daysUntil(t: Turn, day: string): number {
  const at = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((at(day) - at(istDay(t.now))) / 86_400_000);
}

/** "8 Dec, 10:42 AM" in India time. */
function paidText(t: Turn, iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const ist = new Date(at.getTime() + IST_OFFSET_MINUTES * 60_000);
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${dayText(t, istDay(at))}, ${clock(t, `${hh}:${mm}`)}`;
}

const plural = (t: Turn, n: number, en: string, enMany: string, telugu: string) => (te(t) ? `${n} ${telugu}` : `${n} ${n === 1 ? en : enMany}`);
const washesText = (t: Turn, n: number) => plural(t, n, 'wash', 'washes', 'వాష్‌లు');
const vehicleEmoji = (v: Pick<ChatAccountVehicle, 'category'>) => (v.category === 'bike' ? '🏍️' : '🚗');
const methodText = (t: Turn, m: ChatAccountWash['method']) =>
  m === 'upi' ? 'UPI' : m === 'cash' ? say(t, 'cash', 'నగదు') : say(t, 'other', 'ఇతర');

/** Vehicles with a plan first, then the most recently washed. */
function vehicleOrder(account: ChatAccount): ChatAccountVehicle[] {
  return [...account.vehicles].sort(
    (a, b) => Number(b.plans.length > 0) - Number(a.plans.length > 0) || (b.lastWashOn ?? '').localeCompare(a.lastWashOn ?? ''),
  );
}

/** "(1 Express Wash, 1 Basic Wash)" — what's left, by wash. */
function planLeftItems(t: Turn, p: ChatAccountVehicle['plans'][number]): string {
  const left = p.items.filter((i) => i.left > 0);
  if (!left.length) return '';
  return ` (${left.map((i) => (left.length === 1 && i.left === p.washesLeft ? i.name : `${i.left} ${i.name}`)).join(', ')})`;
}

/** The "use them or renew" nudge for a plan running out, if it is. */
function planNudge(t: Turn, p: ChatAccountVehicle['plans'][number]): string | null {
  const days = daysUntil(t, p.useBy);
  if (p.washesLeft === 0) {
    return say(t, '✅ All washes used — renew at the counter to keep saving.', '✅ అన్ని వాష్‌లు వాడేశారు — ఆదా కొనసాగించడానికి కౌంటర్‌లో రెన్యూ చేయండి.');
  }
  if (days <= CHAT_PLAN_ENDING_DAYS) {
    const when =
      days <= 0 ? say(t, 'today', 'ఈరోజే') : days === 1 ? say(t, 'tomorrow', 'రేపు') : say(t, `in ${days} days`, `${days} రోజుల్లో`);
    // A card's unused washes end with it.
    if (p.card) return say(t, `⏳ Ends ${when} — use your ${washesText(t, p.washesLeft)} before then.`, `⏳ ${when} ముగుస్తుంది — ఆలోపు మీ ${washesText(t, p.washesLeft)} వాడుకోండి.`);
    return say(
      t,
      `⏳ Ends ${when} — use your ${washesText(t, p.washesLeft)}, or renew at the counter and 1 unused wash carries over.`,
      `⏳ ${when} ముగుస్తుంది — మీ ${washesText(t, p.washesLeft)} వాడుకోండి, లేదా కౌంటర్‌లో రెన్యూ చేస్తే 1 మిగిలిన వాష్ కొత్త ప్లాన్‌కి వస్తుంది.`,
    );
  }
  if (p.washesLeft === 1) {
    return say(t, '⏳ Last wash on your plan — renew at the counter to keep saving.', '⏳ మీ ప్లాన్‌లో ఇదే చివరి వాష్ — ఆదా కొనసాగించడానికి కౌంటర్‌లో రెన్యూ చేయండి.');
  }
  return null;
}

/** A plan in two or three lines: what's left, until when, and any nudge. */
function planLines(t: Turn, p: ChatAccountVehicle['plans'][number]): string[] {
  const nudge = planNudge(t, p);
  const icon = p.card ? '💳' : '📦';
  const title = p.card ? `${p.title} · ${p.card.label}` : p.title;
  return [
    say(
      t,
      `${icon} *${title}*: *${washesText(t, p.washesLeft)} left*${planLeftItems(t, p)}`,
      `${icon} *${title}*: *${washesText(t, p.washesLeft)} మిగిలాయి*${planLeftItems(t, p)}`,
    ),
    say(t, `      Valid till ${dayText(t, p.useBy)}`, `      ${dayText(t, p.useBy)} వరకు`),
    ...(nudge ? [nudge] : []),
  ];
}

function cardLines(t: Turn, c: ChatAccountVehicle['cards'][number]): string[] {
  if (c.free > 0) {
    const times = c.free > 1 ? ` ×${c.free}` : '';
    return [say(t, `🎉 *Free ${c.name} ready*${times} — just tell us at the counter`, `🎉 *ఉచిత ${c.name} రెడీ*${times} — కౌంటర్‌లో చెప్పండి చాలు`)];
  }
  if (c.stamps <= 0) return [];
  const togo = Math.max(0, c.every - c.stamps);
  return [
    say(
      t,
      `⭐ ${c.name} card: ${c.stamps} of ${c.every} stamps · ${togo} more for a free one`,
      `⭐ ${c.name} కార్డ్: ${c.every} లో ${c.stamps} స్టాంప్‌లు · ఇంకా ${togo} తో ఒకటి ఉచితం`,
    ),
  ];
}

function rewardLines(t: Turn, v: ChatAccountVehicle): string[] {
  return [
    ...v.cards.flatMap((c) => cardLines(t, c)),
    ...(v.gifts.length
      ? [say(t, `🎁 Your welcome gift (${v.gifts.join(', ')}) is waiting — ask at the counter`, `🎁 మీ వెల్‌కమ్ గిఫ్ట్ (${v.gifts.join(', ')}) రెడీగా ఉంది — కౌంటర్‌లో అడగండి`)]
      : []),
    ...v.coupons.map((c) =>
      say(t, `🏷️ *${c.percent}% off* your next wash · use by ${dayText(t, c.useBy)}`, `🏷️ తదుపరి వాష్‌పై *${c.percent}% తగ్గింపు* · ${dayText(t, c.useBy)} లోపు`),
    ),
  ];
}

function dueLine(t: Turn, v: ChatAccountVehicle): string | null {
  if (!v.lastWashOn || -daysUntil(t, v.lastWashOn) < CHAT_DUE_DAYS) return null;
  return say(t, `🚿 Last washed on ${dayText(t, v.lastWashOn)} — due for a wash?`, `🚿 చివరి వాష్ ${dayText(t, v.lastWashOn)} న — మళ్ళీ వాష్ చేయిద్దామా?`);
}

/** Everything worth knowing about one vehicle, or nothing when there's nothing to say. */
function vehicleBlock(t: Turn, v: ChatAccountVehicle): string[] {
  const due = dueLine(t, v);
  const lines = [...v.plans.flatMap((p) => planLines(t, p)), ...rewardLines(t, v), ...(due ? [due] : [])];
  return lines.length ? [`${vehicleEmoji(v)} *${v.registrationNumber}*`, ...lines] : [];
}

const hasRewards = (account: ChatAccount) =>
  account.vehicles.some((v) => v.gifts.length || v.coupons.length || v.cards.some((c) => c.free > 0 || c.stamps > 0));

/** The menu for a customer we know: services, their plan, bills and rewards, and the usual help. */
function accountRows(t: Turn, b: ChatBranch, account: ChatAccount): ChatRow[] {
  const rows: ChatRow[] = categoriesAt(b, t.edits).map((c) => ({
    id: id('cat', b.id, c),
    title: c === 'bike' ? say(t, '🏍️ Bike services', '🏍️ బైక్ సర్వీసులు') : say(t, '🚗 Car services', '🚗 కార్ సర్వీసులు'),
    description: c === 'bike' ? say(t, 'Prices and plans for bikes', 'బైక్‌ల ధరలు, ప్లాన్‌లు') : say(t, 'Prices and plans for cars', 'కార్ల ధరలు, ప్లాన్‌లు'),
  }));
  const plans = account.vehicles.flatMap((v) => v.plans);
  if (plans.length) {
    const left = plans.reduce((n, p) => n + p.washesLeft, 0);
    rows.push({
      id: id('me', b.id, 'plan'),
      title: say(t, '📦 My plan', '📦 నా ప్లాన్'),
      description: say(t, `${washesText(t, left)} left · washes used and when`, `${washesText(t, left)} మిగిలాయి · ఎప్పుడు వాడారో`),
    });
  }
  if (account.washes.length) {
    const last = account.washes[0]!;
    rows.push({
      id: id('me', b.id, 'washes'),
      title: say(t, '🧾 My washes & bills', '🧾 నా వాష్‌లు, బిల్లులు'),
      description: say(t, `Last: ${dayText(t, istDay(new Date(last.paidAt)))} · ${rupees(last.total)}`, `చివరిది: ${dayText(t, istDay(new Date(last.paidAt)))} · ${rupees(last.total)}`),
    });
  }
  if (hasRewards(account)) {
    const free = account.vehicles.some((v) => v.cards.some((c) => c.free > 0));
    rows.push({
      id: id('me', b.id, 'rewards'),
      title: say(t, '⭐ My rewards', '⭐ నా రివార్డ్స్'),
      description: free ? say(t, 'A free wash is ready for you 🎉', 'మీకు ఉచిత వాష్ రెడీ 🎉') : say(t, 'Stamps, gifts and offers', 'స్టాంప్‌లు, గిఫ్ట్‌లు, ఆఫర్లు'),
    });
  }
  if (account.canRefer) {
    rows.push({
      id: id('me', b.id, 'refer'),
      title: say(t, '👥 Refer a friend', '👥 స్నేహితుడిని పరిచయం చేయండి'),
      description: say(t, 'They save on their first wash, you get a coupon', 'వారికి మొదటి వాష్‌పై తగ్గింపు, మీకు కూపన్'),
    });
  }
  rows.push(
    { id: id('busy', b.id), title: say(t, '🕒 Is it busy now?', '🕒 ఇప్పుడు రద్దీగా ఉందా?'), description: say(t, 'Cars in the shop right now', 'ఇప్పుడు షాప్‌లో ఉన్న వాహనాలు') },
    { id: id('loc', b.id), title: say(t, '📍 Get directions', '📍 దారి చూపించు'), description: b.address ? b.address : undefined },
    { id: id('talk', b.id), title: say(t, '📞 Talk to us', '📞 మాతో మాట్లాడండి'), description: say(t, 'Call or visit us', 'కాల్ చేయండి లేదా రండి') },
  );
  return rows.slice(0, WA_MAX_LIST_ROWS).map((r) => ({
    ...r,
    title: cut(r.title, WA_ROW_TITLE_MAX),
    ...(r.description ? { description: cut(r.description, WA_ROW_DESCRIPTION_MAX) } : {}),
  }));
}

/** The welcome for a customer we know: their vehicles' plans, stamps and gifts, then the menu. */
function accountWelcome(t: Turn, b: ChatBranch, account: ChatAccount): ChatMessage {
  const blocks = vehicleOrder(account)
    .map((v) => vehicleBlock(t, v))
    .filter((x) => x.length);
  const shown = blocks.slice(0, WELCOME_VEHICLES_MAX);
  const more = blocks.length - shown.length;
  const today = todayLine(t, b.hours);
  const text = [
    greeting(t),
    say(t, `Great to see you again at ${branchLine(t, b)}.`, `${branchLine(t, b)} కి మళ్ళీ వచ్చినందుకు సంతోషం.`),
    ...shown.flatMap((x) => ['', ...x]),
    ...(more > 0 ? ['', say(t, `+${more} more — tap *My plan* or *My rewards*`, `+${more} ఇంకా — *నా ప్లాన్* లేదా *నా రివార్డ్స్* నొక్కండి`)] : []),
    '',
    ...(today ? [today] : []),
    say(t, 'How can we help you today? Tap *Menu* 👇', 'మీకు ఎలా సహాయం చేయగలం? *మెనూ* నొక్కండి 👇'),
    say(t, '(తెలుగు కోసం "తెలుగు" అని టైప్ చేయండి)', '(For English, type "English")'),
  ].join('\n');
  return {
    type: 'list',
    text: cut(text, WA_LIST_BODY_MAX),
    button: say(t, 'Menu', 'మెనూ'),
    title: say(t, 'How can we help?', 'ఎలా సహాయం చేయాలి?'),
    rows: accountRows(t, b, account),
    footer: menuFooter(t),
  };
}

/** "💰 Card credit: ₹260 · off your next card, use by 22 Mar 2028". */
function creditLine(t: Turn, account: ChatAccount | null | undefined): string | null {
  const c = account?.credit;
  if (!c || c.amount <= 0) return null;
  return say(
    t,
    `💰 Card credit: *${rupees(c.amount)}* · comes off your next card, use by ${dayText(t, c.useBy)}`,
    `💰 కార్డ్ క్రెడిట్: *${rupees(c.amount)}* · తదుపరి కార్డ్ ధరలో తగ్గుతుంది, ${dayText(t, c.useBy)} లోపు`,
  );
}

/** My plan: every plan on their vehicles, what's left of each wash, and the days they were used. */
function myPlanReply(t: Turn, b: ChatBranch, account: ChatAccount | null | undefined): ChatMessage[] {
  const withPlans = (account ? vehicleOrder(account) : []).filter((v) => v.plans.length);
  const credit = creditLine(t, account);
  if (!withPlans.length) {
    if (credit || b.cards?.length) {
      const text = [
        say(t, "You don't have a wash card right now. 💳", 'ఇప్పుడు మీకు వాష్ కార్డ్ లేదు. 💳'),
        ...(credit ? ['', credit] : []),
        '',
        say(
          t,
          'A card is 6 or 12 washes you pay for once, at a lower price, to use on any days you like. Pick your car to see the cards 👇',
          'కార్డ్ అంటే ఒకేసారి చెల్లించి, తక్కువ ధరకు, నచ్చిన రోజుల్లో వాడుకునే 6 లేదా 12 వాష్‌లు. కార్డ్‌లు చూడటానికి మీ కారు ఎంచుకోండి 👇',
        ),
      ].join('\n');
      return [{ type: 'buttons', text, buttons: mainButtons(t, b) }];
    }
    return [
      {
        type: 'buttons',
        text: say(
          t,
          "You don't have a wash plan right now. 📦\n\nA plan is 4 washes to use on any days you like, and saves 8%. Pick your vehicle to see its plans 👇",
          'ఇప్పుడు మీకు వాష్ ప్లాన్ లేదు. 📦\n\nప్లాన్ అంటే నచ్చిన రోజుల్లో వాడుకునే 4 వాష్‌లు, 8% ఆదా. ప్లాన్‌లు చూడటానికి మీ వాహనం ఎంచుకోండి 👇',
        ),
        buttons: mainButtons(t, b),
      },
    ];
  }
  const blocks = withPlans.map((v) => [
    `${vehicleEmoji(v)} *${v.registrationNumber}*`,
    ...v.plans.flatMap((p) => [
      ...planLines(t, p),
      ...(p.card ? [say(t, `      Your card's page: ${p.card.link}`, `      మీ కార్డ్ పేజీ: ${p.card.link}`)] : []),
      ...(p.usedOn.length
        ? [
            say(
              t,
              `      Used ${p.washesTotal - p.washesLeft} of ${p.washesTotal}: ${p.usedOn.slice(0, 6).map((d) => dayText(t, d)).join(', ')}`,
              `      ${p.washesTotal} లో ${p.washesTotal - p.washesLeft} వాడారు: ${p.usedOn.slice(0, 6).map((d) => dayText(t, d)).join(', ')}`,
            ),
          ]
        : [say(t, `      None used yet — ${washesText(t, p.washesTotal)} to go`, `      ఇంకా ఏదీ వాడలేదు — ${washesText(t, p.washesTotal)}`)]),
    ]),
  ]);
  const text = [
    say(t, '📦 *Your wash plan*', '📦 *మీ వాష్ ప్లాన్*'),
    ...blocks.flatMap((x) => ['', ...x]),
    ...(credit ? ['', credit] : []),
    '',
    say(t, 'Just tell us at the counter to use a plan wash (one a day).', 'ప్లాన్ వాష్ వాడాలంటే కౌంటర్‌లో చెప్పండి (రోజుకు ఒకటి).'),
  ].join('\n');
  return [{ type: 'buttons', text: cut(text, WA_BUTTONS_BODY_MAX), buttons: mainButtons(t, b), footer: menuFooter(t) }];
}

/** My washes: their last bills, one row each; a row opens the bill. */
function myWashesReply(t: Turn, b: ChatBranch, account: ChatAccount | null | undefined): ChatMessage[] {
  const washes = account?.washes ?? [];
  if (!washes.length) {
    return [
      {
        type: 'buttons',
        text: say(
          t,
          "We can't find a paid wash for this number yet. 🧾 If you gave another number at the counter, bills go there.",
          'ఈ నంబర్‌కు ఇంకా చెల్లించిన వాష్ కనిపించలేదు. 🧾 కౌంటర్‌లో వేరే నంబర్ ఇచ్చి ఉంటే, బిల్లులు ఆ నంబర్‌కే వెళ్తాయి.',
        ),
        buttons: mainButtons(t, b),
      },
    ];
  }
  return [
    {
      type: 'list',
      text: say(t, `🧾 *Your last ${washes.length === 1 ? 'wash' : `${washes.length} washes`}*\n\nTap one to see its bill.`, `🧾 *మీ చివరి ${washes.length} వాష్‌లు*\n\nబిల్లు చూడటానికి ఒకటి నొక్కండి.`),
      button: say(t, 'See bills', 'బిల్లులు చూడండి'),
      title: say(t, 'Your washes', 'మీ వాష్‌లు'),
      rows: washes.slice(0, WA_MAX_LIST_ROWS).map((w) => ({
        id: id('bill', b.id, w.id),
        title: cut(`${dayText(t, istDay(new Date(w.paidAt)))} · ${w.registrationNumber}`, WA_ROW_TITLE_MAX),
        description: cut(`${w.lines.map((l) => l.name).join(' + ')} · ${w.planWash ? say(t, 'plan wash', 'ప్లాన్ వాష్') : rupees(w.total)}`, WA_ROW_DESCRIPTION_MAX),
      })),
      footer: menuFooter(t),
    },
  ];
}

/** One bill again: what was done, the amounts, and how it was paid. */
function billReply(t: Turn, b: ChatBranch, account: ChatAccount | null | undefined, jobId: string): ChatMessage[] {
  const w = account?.washes.find((x) => x.id === jobId);
  if (!w) {
    return [
      {
        type: 'text',
        text: say(t, "That bill isn't in your last few washes any more. Send *Hi* for your latest, or ask us at the counter. 🙏", 'ఆ బిల్లు మీ ఇటీవలి వాష్‌లలో లేదు. తాజా బిల్లుల కోసం *Hi* పంపండి, లేదా కౌంటర్‌లో అడగండి. 🙏'),
      },
    ];
  }
  const branch = branchOf(t.ctx, w.branchId) ?? b;
  const split = w.cashAmount != null && w.cashAmount > 0 && w.cashAmount < w.total;
  const paid = w.planWash
    ? say(t, '✅ Paid from your wash plan', '✅ మీ వాష్ ప్లాన్ నుండి')
    : w.total === 0
      ? say(t, '✅ Free wash', '✅ ఉచిత వాష్')
      : split
        ? say(t, `✅ Paid: ${rupees(w.cashAmount!)} cash + ${rupees(w.total - w.cashAmount!)} ${methodText(t, w.method)}`, `✅ చెల్లించారు: ${rupees(w.cashAmount!)} నగదు + ${rupees(w.total - w.cashAmount!)} ${methodText(t, w.method)}`)
        : say(t, `✅ Paid by ${methodText(t, w.method)}`, `✅ ${methodText(t, w.method)} ద్వారా చెల్లించారు`);
  const text = [
    say(t, `🧾 *Bill* · ${placeName(t, branch)}`, `🧾 *బిల్లు* · ${placeName(t, branch)}`),
    `📅 ${paidText(t, w.paidAt)}`,
    `${w.registrationNumber.startsWith('WALK-IN') ? '🚘' : '🚗'} ${w.registrationNumber}`,
    '',
    ...w.lines.map((l) => `• ${l.name}${l.quantity > 1 ? ` ×${l.quantity}` : ''} — ${rupees(l.amount)}`),
    ...(w.discount > 0
      ? [say(t, `• Discount${w.discountReason ? ` (${cut(w.discountReason, 40)})` : ''} — −${rupees(w.discount)}`, `• తగ్గింపు${w.discountReason ? ` (${cut(w.discountReason, 40)})` : ''} — −${rupees(w.discount)}`)]
      : []),
    '',
    say(t, `*Total: ${rupees(w.total)}*`, `*మొత్తం: ${rupees(w.total)}*`),
    paid,
  ].join('\n');
  return [{ type: 'text', text: cut(text, WA_BUTTONS_BODY_MAX) }];
}

/** My rewards: stamp cards, free washes ready, gifts and coupons, vehicle by vehicle. */
function myRewardsReply(t: Turn, b: ChatBranch, account: ChatAccount | null | undefined): ChatMessage[] {
  const blocks = (account ? vehicleOrder(account) : [])
    .map((v) => {
      const lines = rewardLines(t, v);
      return lines.length ? [`${vehicleEmoji(v)} *${v.registrationNumber}*`, ...lines] : [];
    })
    .filter((x) => x.length);
  const text = blocks.length
    ? [say(t, '⭐ *Your rewards*', '⭐ *మీ రివార్డ్స్*'), ...blocks.flatMap((x) => ['', ...x]), ...(creditLine(t, account) ? ['', creditLine(t, account)!] : []), '', say(t, 'Free washes and gifts are given at the counter — just ask. 😊', 'ఉచిత వాష్‌లు, గిఫ్ట్‌లు కౌంటర్‌లో ఇస్తాం — అడగండి చాలు. 😊')].join('\n')
    : say(
        t,
        '⭐ No rewards on your vehicles yet.\n\nEvery paid wash adds a stamp to your card — a full card is a free wash. 🎉',
        '⭐ మీ వాహనాలకు ఇంకా రివార్డ్స్ లేవు.\n\nప్రతి చెల్లించిన వాష్‌కు ఒక స్టాంప్ — కార్డ్ నిండితే ఒక వాష్ ఉచితం. 🎉',
      );
  return [{ type: 'buttons', text: cut(text, WA_BUTTONS_BODY_MAX), buttons: mainButtons(t, b), footer: menuFooter(t) }];
}

/** Refer a friend: they give the counter this number on their first wash. */
function referReply(t: Turn, b: ChatBranch, account: ChatAccount | null | undefined): ChatMessage[] {
  if (!account?.canRefer) {
    return [
      {
        type: 'buttons',
        text: say(
          t,
          '👥 Referring friends opens after your first paid wash with us. See you soon! 😊',
          '👥 మా దగ్గర మీ మొదటి చెల్లించిన వాష్ తర్వాత స్నేహితులను పరిచయం చేయవచ్చు. త్వరలో కలుద్దాం! 😊',
        ),
        buttons: mainButtons(t, b),
      },
    ];
  }
  const number = formatPhone(account.phone);
  return [
    {
      type: 'text',
      text: [
        say(t, '👥 *Refer a friend*', '👥 *స్నేహితుడిని పరిచయం చేయండి*'),
        '',
        say(t, `1. Your friend comes for their first wash and gives your number at the counter: *${number}*`, `1. మీ స్నేహితుడు మొదటి వాష్‌కు వచ్చి కౌంటర్‌లో మీ నంబర్ చెప్పాలి: *${number}*`),
        say(t, '2. They get *5–10% off* that wash.', '2. వారికి ఆ వాష్‌పై *5–10% తగ్గింపు*.'),
        say(t, '3. Once they pay, you get a *5–10% off* coupon for your next wash, sent here. 🎉', '3. వారు చెల్లించగానే, మీ తదుపరి వాష్‌కు *5–10% తగ్గింపు* కూపన్ ఇక్కడికే వస్తుంది. 🎉'),
        '',
        say(t, 'For friends visiting us for the first time, with a new vehicle.', 'మా దగ్గరకు మొదటిసారి, కొత్త వాహనంతో వచ్చే స్నేహితులకు మాత్రమే.'),
      ].join('\n'),
    },
  ];
}

/** Open right now (India time), by the branch's hours. */
function openNow(t: Turn, h: OpeningHours): boolean {
  if (!h.opensAt || !h.closesAt) return false;
  const { day, minutes } = indiaClock(t.now);
  return !offDaysOf(h).includes(day) && minutes >= clockMinutes(h.opensAt) && minutes < clockMinutes(h.closesAt);
}

/** Is it busy now? The cars being washed and waiting, from the shop's board. */
function busyReply(t: Turn, b: ChatBranch): ChatMessage[] {
  const today = todayLine(t, b.hours);
  const buttons = [directionsButton(t, b), talkButton(t, b)];
  if (!openNow(t, b.hours)) {
    return [{ type: 'buttons', text: [say(t, "🕒 We're closed right now.", '🕒 ఇప్పుడు మూసి ఉంది.'), ...(today ? [today] : []), '', say(t, 'See you then! 😊', 'అప్పుడు కలుద్దాం! 😊')].join('\n'), buttons }];
  }
  const q = b.queue;
  if (!q) {
    return [{ type: 'buttons', text: [say(t, "🕒 We're open — come over any time.", '🕒 తెరిచే ఉంది — ఎప్పుడైనా రండి.'), ...(today ? [today] : [])].join('\n'), buttons }];
  }
  const cars = (n: number) => plural(t, n, 'vehicle', 'vehicles', 'వాహనాలు');
  const text =
    q.washing + q.waiting === 0
      ? say(t, "✅ *No queue right now* — come in and we'll start straight away. 🚿", '✅ *ఇప్పుడు క్యూ లేదు* — రండి, వెంటనే మొదలుపెడతాం. 🚿')
      : [
          say(t, '🕒 *Right now at the shop*', '🕒 *ఇప్పుడు షాప్‌లో*'),
          say(t, `🚿 Being washed: ${cars(q.washing)}`, `🚿 వాష్ అవుతున్నవి: ${cars(q.washing)}`),
          say(t, `⏳ Waiting: ${cars(q.waiting)}`, `⏳ వేచి ఉన్నవి: ${cars(q.waiting)}`),
          '',
          q.waiting === 0
            ? say(t, 'Come over — you\'ll be next. 😊', 'రండి — తర్వాత మీదే. 😊')
            : say(t, 'Call us before you leave and we\'ll tell you the wait.', 'బయలుదేరే ముందు కాల్ చేయండి, ఎంతసేపు పడుతుందో చెబుతాం.'),
        ].join('\n');
  return [{ type: 'buttons', text: [text, ...(today ? ['', today] : [])].join('\n'), buttons }];
}

/** More than one branch: which one first. */
function branchPicker(t: Turn): ChatMessage {
  return {
    type: 'list',
    text: [
      greeting(t),
      say(t, `Welcome to *${t.ctx.businessName}*.`, `*${t.ctx.businessName}* కి స్వాగతం.`),
      '',
      say(t, 'Which branch would you like?', 'ఏ బ్రాంచ్ కావాలి?'),
    ].join('\n'),
    button: say(t, 'Choose branch', 'బ్రాంచ్ ఎంచుకోండి'),
    title: say(t, 'Branches', 'బ్రాంచ్‌లు'),
    rows: t.ctx.branches.slice(0, WA_MAX_LIST_ROWS).map((b) => ({
      id: id('br', b.id),
      title: cut(b.name, WA_ROW_TITLE_MAX),
      description: cut([b.city, b.address].filter(Boolean).join(' · '), WA_ROW_DESCRIPTION_MAX) || undefined,
    })),
  };
}

function start(t: Turn): ChatMessage[] {
  return t.ctx.branches.length === 1 ? [welcome(t, t.ctx.branches[0]!)] : [branchPicker(t)];
}

// ─── Car services / Bike services ────────────────────────────────────────────

/** Car or Bike when the branch washes both, else straight to that one's sizes. */
function servicesReply(t: Turn, b: ChatBranch): ChatMessage[] {
  const cats = categoriesAt(b, t.edits);
  if (cats.length === 1) return categoryReply(t, b, cats[0]!);
  if (cats.length === 0) {
    return [
      {
        type: 'buttons',
        text: say(
          t,
          `We're updating our price list right now. 🙏 Please call us or visit ${branchLine(t, b)} for today's prices.`,
          `మా ధరల జాబితా అప్‌డేట్ అవుతోంది. 🙏 ఈరోజు ధరల కోసం మాకు కాల్ చేయండి లేదా ${branchLine(t, b)} కి రండి.`,
        ),
        buttons: [talkButton(t, b), directionsButton(t, b)],
      },
    ];
  }
  return [
    {
      type: 'buttons',
      text: say(t, 'Which prices would you like to see?', 'ఏ ధరలు చూడాలి?'),
      buttons: [categoryButton(t, b, 'car'), categoryButton(t, b, 'bike')],
    },
  ];
}

/** Car services / Bike services: the sizes with well-known models, and "Not sure?" to find a model. */
function categoryReply(t: Turn, b: ChatBranch, category: VehicleCategory): ChatMessage[] {
  const sizes = sizesAt(b, category);
  if (!sizes.length) return [findReply(t, b, category)];
  const bike = category === 'bike';
  const rows: ChatRow[] = sizes.map((s) => ({
    id: id('sz', b.id, s.key),
    title: cut(`${s.emoji} ${sizeName(t, s)}`, WA_ROW_TITLE_MAX),
    description: cut(s.examples, WA_ROW_DESCRIPTION_MAX),
  }));
  if (makesAt(b, category, t.edits).length) {
    rows.push({
      id: id('find', b.id, category),
      title: say(t, '🤔 Not sure?', '🤔 తెలియదా?'),
      description: say(t, 'Find your model: pick the company, then the model', 'మీ మోడల్ వెతకండి: కంపెనీ, తర్వాత మోడల్'),
    });
  }
  return [
    {
      type: 'list',
      text: bike
        ? say(t, 'Which type is your bike?', 'మీ బైక్ ఏ రకం?')
        : say(
            t,
            'Which size is your car?\nPrices go by size: bigger cars take more time, water and care.',
            'మీ కార్ ఏ సైజ్?\nధరలు సైజ్‌ని బట్టి ఉంటాయి: పెద్ద కార్లకు ఎక్కువ సమయం, నీళ్ళు, శ్రద్ధ కావాలి.',
          ),
      button: bike ? say(t, 'Choose type', 'రకం ఎంచుకోండి') : say(t, 'Choose your size', 'మీ సైజ్ ఎంచుకోండి'),
      title: bike ? say(t, 'Bike types', 'బైక్ రకాలు') : say(t, 'Car sizes', 'కార్ సైజ్‌లు'),
      rows,
    },
  ];
}

/** "Not sure?": the Flow when it's published, else the company list. */
function findReply(t: Turn, b: ChatBranch, category: VehicleCategory): ChatMessage {
  return t.ctx.flows ? flowOpener(t, b, category) : makeList(t, b, category, 0);
}

function makeList(t: Turn, b: ChatBranch, category: VehicleCategory, page: number): ChatMessage {
  const makes = makesAt(b, category, t.edits);
  const from = page * PAGE_ROWS;
  const shown = makes.slice(from, from + PAGE_ROWS);
  const rows: ChatRow[] = shown.map((m) => ({ id: id('mo', b.id, category, m, 0), title: cut(m, WA_ROW_TITLE_MAX) }));
  if (from + PAGE_ROWS < makes.length) {
    const left = makes.length - from - PAGE_ROWS;
    rows.push({ id: id('mk', b.id, category, page + 1), title: say(t, 'More companies ›', 'మరిన్ని కంపెనీలు ›'), description: say(t, `${left} more`, `ఇంకా ${left}`) });
  }
  const bike = category === 'bike';
  return {
    type: 'list',
    text: te(t) ? `మీ ${bike ? 'బైక్ లేదా స్కూటర్' : 'కార్'} ఏ కంపెనీది?` : `Which company makes your ${bike ? 'bike or scooter' : 'car'}?`,
    button: say(t, 'Choose company', 'కంపెనీ ఎంచుకోండి'),
    title: page === 0 ? say(t, 'Companies', 'కంపెనీలు') : `${say(t, 'Companies', 'కంపెనీలు')} (${page + 1})`,
    rows,
  };
}

function modelList(t: Turn, b: ChatBranch, category: VehicleCategory, make: string, page: number): ChatMessage {
  const models = modelsAt(b, category, t.edits).filter((r) => r.make === make);
  if (!models.length) return makeList(t, b, category, 0);
  const from = page * PAGE_ROWS;
  const shown = models.slice(from, from + PAGE_ROWS);
  const rows: ChatRow[] = shown.map((r) => ({
    id: pricesId(b, r.make, r.model),
    title: cut(r.model, WA_ROW_TITLE_MAX),
    description: modelKind(t, r.bodyKey),
  }));
  if (from + PAGE_ROWS < models.length) {
    const left = models.length - from - PAGE_ROWS;
    rows.push({ id: id('mo', b.id, category, make, page + 1), title: say(t, 'More models ›', 'మరిన్ని మోడల్స్ ›'), description: say(t, `${left} more`, `ఇంకా ${left}`) });
  }
  return {
    type: 'list',
    text: say(t, `Which *${make}* is it?`, `ఏ *${make}* మోడల్?`),
    button: say(t, 'Choose model', 'మోడల్ ఎంచుకోండి'),
    title: cut(page === 0 ? make : `${make} (${page + 1})`, WA_ROW_TITLE_MAX),
    rows,
  };
}

/** Under a model in a list: the size it's priced as ("Mid-size car"), else its body type. */
function modelKind(t: Turn, bodyKey: string): string | undefined {
  const size = priceSizeOfBody(bodyKey);
  return size ? sizeName(t, size) : bodyTypeDef(bodyKey)?.label;
}

// ─── Price lists ─────────────────────────────────────────────────────────────

/** What a price list is for: a size the customer picked, or a model they picked or typed. */
type Target =
  | { kind: 'size'; size: PriceSize; type: VehicleType }
  | { kind: 'model'; make: string; model: string; size: PriceSize | null; type: VehicleType };

const pricesId = (b: ChatBranch, make: string, model: string) => id('pr', b.id, make, model);

/** Sizes from older messages: scooters and big bikes are bikes now. */
const OLD_SIZES: Readonly<Record<string, string>> = { scooter: 'bike', bigBike: 'bike' };

function sizeTarget(b: ChatBranch, key: string | undefined): Target | null {
  const size = priceSize(OLD_SIZES[key ?? ''] ?? key);
  const type = size && sizeType(b, size);
  return size && type ? { kind: 'size', size, type } : null;
}

function modelTarget(t: Turn, b: ChatBranch, make: string, model: string): Target | null {
  const type = chatVehicleType(b, make, model, t.edits);
  return type ? { kind: 'model', make, model, type, size: priceSizeOfBody(typeKey(type)) } : null;
}

/** The id that opens a target's price list; remembered so a number picks from it. */
const targetId = (b: ChatBranch, x: Target) => (x.kind === 'size' ? id('sz', b.id, x.size.key) : pricesId(b, x.make, x.model));
/** The id that opens a target's wash plans ("pl|<branch>|sz|large"). */
const plansId = (b: ChatBranch, x: Target) => (x.kind === 'size' ? id('pl', b.id, 'sz', x.size.key) : id('pl', b.id, 'pr', x.make, x.model));

/** A target id read back, from its kind ("sz" / "pr") and what follows the branch. */
function targetOf(t: Turn, b: ChatBranch, kind: string | undefined, rest: string[]): Target | null {
  if (kind === 'sz') return sizeTarget(b, rest[0]);
  if (kind === 'pr') return modelTarget(t, b, rest[0] ?? '', rest[1] ?? '');
  return null;
}

const categoryOf = (x: Target): VehicleCategory => x.size?.category ?? x.type.category;
const emojiOf = (x: Target) => x.size?.emoji ?? (categoryOf(x) === 'bike' ? '🏍️' : '🚘');
/** "Large / 7-seater" or "Maruti Suzuki Brezza". */
const labelOf = (t: Turn, x: Target) => (x.kind === 'size' ? sizeName(t, x.size) : `${x.make} ${x.model}`);

/** "12" → 1️⃣2️⃣. */
const keycap = (n: number) => [...String(n)].map((d) => `${d}️⃣`).join('');
const star = (item: { popular: boolean }) => (item.popular ? ' ⭐' : '');

type ServiceItem = { name: string; popular: boolean; price: number; service: Service };
type CardItem = { price: number; listPrice: number; card: ChatCardOffer };
type PlanItem = { name: string; popular: boolean; price: number; listPrice: number; plan: Plan };

/**
 * What the vehicle type can have at the branch: washes (and protection), add-ons, monthly plans,
 * then longer plans. A price list numbers the washes and add-ons; plans are built on PLANS.
 */
function priceItems(b: ChatBranch, type: VehicleType) {
  const offered: ServiceItem[] = b.services.flatMap((s) => {
    const p = s.prices.find((x) => x.vehicleTypeId === type.id && x.price > 0);
    return p ? [{ name: s.name, popular: s.popular, price: p.price, service: s }] : [];
  });
  const plans: PlanItem[] = b.plans.flatMap((p) => {
    const price = p.prices.find((x) => x.vehicleTypeId === type.id && x.total > 0);
    return price ? [{ name: p.name, popular: p.popular, price: price.total, listPrice: price.listTotal, plan: p }] : [];
  });
  // Washes first, then care services (Anti-Rust, Deep Interior Cleaning), then add-ons: the order
  // they're numbered in.
  const washes = offered.filter((s) => s.service.kind !== 'addon' && s.service.kind !== 'protection');
  const care = offered.filter((s) => s.service.kind === 'protection');
  const services = [...washes, ...care];
  const addons = offered.filter((s) => s.service.kind === 'addon');
  const monthly = plans.filter((p) => p.plan.months <= 1);
  const longer = plans.filter((p) => p.plan.months > 1);
  const cardItems = (list: readonly ChatCardOffer[] | undefined): CardItem[] =>
    (list ?? []).flatMap((c) => {
      const price = c.prices.find((x) => x.vehicleTypeId === type.id && x.total > 0);
      return price ? [{ price: price.total, listPrice: price.listTotal, card: c }] : [];
    });
  const cards = cardItems(b.cards);
  const founder = cardItems(b.founder);
  const listed: ServiceItem[] = [...services, ...addons];
  return { washes, care, services, addons, monthly, longer, plans, listed, cards, founder };
}


const saveNote = (t: Turn, p: Pick<PlanItem, 'price' | 'listPrice'>) => {
  const saving = p.listPrice - p.price;
  return saving > 0 ? say(t, ` (save ${rupees(saving)})`, ` (${rupees(saving)} ఆదా)`) : '';
};

/** The top of a price list: which size (with examples) or which model and its size, and where. */
function priceHead(t: Turn, b: ChatBranch, x: Target): string[] {
  if (x.kind === 'size') {
    const examples = [x.size.examples, ...(x.size.alsoExample ? [x.size.alsoExample] : [])].join(', ');
    return [
      `${x.size.emoji} *${sizeName(t, x.size)}*`,
      say(t, `For ${examples}…`, `ఉదా: ${examples}…`),
      say(t, `Prices at ${branchLine(t, b)}`, `${branchLine(t, b)} ధరలు`),
    ];
  }
  const name = `*${x.make} ${x.model}*`;
  // One size for the whole category (bikes): no "is a …", just its prices.
  if (x.size && sizesAt(b, x.size.category).length === 1) {
    return [`${x.size.emoji} ${name}`, say(t, `${x.size.short} prices at ${branchLine(t, b)}`, `${branchLine(t, b)} లో ${x.size.te.short} ధరలు`)];
  }
  if (!x.size) return [`${emojiOf(x)} ${name} · ${x.type.name}`, say(t, `Prices at ${branchLine(t, b)}`, `${branchLine(t, b)} ధరలు`)];
  return [
    // "an SUV": said "ess-yoo-vee".
    say(t, `${x.size.emoji} ${name} is ${/^(SUV|[AEIOU])/i.test(x.size.name) ? 'an' : 'a'} *${x.size.name}*.`, `${x.size.emoji} ${name} ఒక *${x.size.te.name}*.`),
    say(t, `${x.size.name} prices at ${branchLine(t, b)}`, `${branchLine(t, b)} లో ${x.size.te.name} ధరలు`),
  ];
}

const plansButton = (t: Turn, b: ChatBranch, x: Target): ChatButton => ({ id: plansId(b, x), title: say(t, '📅 Monthly plans', '📅 నెల ప్లాన్‌లు') });
const cardsButton = (t: Turn, b: ChatBranch, x: Target): ChatButton => ({ id: plansId(b, x), title: say(t, '💳 Wash cards', '💳 వాష్ కార్డ్‌లు') });

/**
 * Another size, Get Directions, Talk to us. With only one size (bikes), the other vehicle's
 * prices instead; without sizes, another model.
 */
function afterPrices(t: Turn, b: ChatBranch, category: VehicleCategory, plans: ChatButton | null = null): ChatButton[] {
  const sizes = sizesAt(b, category).length;
  const otherCategory: VehicleCategory = category === 'bike' ? 'car' : 'bike';
  const other: ChatButton | null =
    sizes > 1
      ? { id: id('cat', b.id, category), title: say(t, '🔁 Other size', '🔁 వేరే సైజ్') }
      : sizes === 1
        ? categoriesAt(b, t.edits).includes(otherCategory)
          ? categoryButton(t, b, otherCategory)
          : null
        : { id: id('find', b.id, category), title: say(t, '🔁 Other vehicle', '🔁 వేరే వాహనం') };
  // With plans to build, their button takes Directions' place (Directions is on the welcome).
  return plans ? [plans, ...(other ? [other] : []), talkButton(t, b)] : [...(other ? [other] : []), directionsButton(t, b), talkButton(t, b)];
}

/** The washes an add-on goes with: their numbers on the list ("1, 2 or 3") and names. */
function addonWashes(t: Turn, services: ServiceItem[]): { numbers: string; names: string } | null {
  const washes = services.flatMap((s, i) => (s.service.kind === 'protection' || s.service.comingSoon ? [] : [{ n: i + 1, name: s.name }]));
  if (!washes.length) return null;
  const or = say(t, 'or', 'లేదా');
  return { numbers: joinAnd(washes.map((w) => String(w.n)), or), names: joinAnd(washes.map((w) => w.name), or) };
}

/** Back to the price list a detail came from. */
function backButton(t: Turn, b: ChatBranch, x: Target): ChatButton {
  const title = say(t, '📋 Back to prices', '📋 ధరల జాబితా');
  return { id: targetId(b, x), title: cut(title, WA_BUTTON_TITLE_MAX) };
}

/** A long list goes as a text with the buttons under it. */
function withButtons(t: Turn, text: string, buttons: ChatButton[]): ChatMessage[] {
  if (text.length <= WA_BUTTONS_BODY_MAX) return [{ type: 'buttons', text, buttons }];
  return [
    { type: 'text', text },
    { type: 'buttons', text: say(t, 'Anything else?', 'ఇంకా ఏమైనా?'), buttons },
  ];
}

/** No prices for this size or model at the branch (yet). */
function noPrices(t: Turn, b: ChatBranch, label: string, category: VehicleCategory): ChatMessage[] {
  return [
    {
      type: 'buttons',
      text: say(
        t,
        `Sorry, we don't have prices for the *${label}* at ${branchLine(t, b)} yet. 🙏 Please call us and we'll help.`,
        `క్షమించండి, ${branchLine(t, b)} లో *${label}* కి ఇంకా ధరలు లేవు. 🙏 మాకు కాల్ చేయండి, సహాయం చేస్తాం.`,
      ),
      buttons: afterPrices(t, b, category),
    },
  ];
}

/** What every wash is washed with, under the washes and in a wash's details. */
const washLine = (t: Turn) =>
  say(t, 'We use a high-lubricity, pH-neutral daily maintenance wash.', 'మేము హై-లూబ్రిసిటీ, pH-న్యూట్రల్ డైలీ మెయింటెనెన్స్ వాష్ వాడుతాం.');

/** "(🔜 Coming soon)" after a service that isn't on sale yet. */
const soonTag = (t: Turn, s: Pick<Service, 'comingSoon'>) => (s.comingSoon ? say(t, ' (🔜 Coming soon)', ' (🔜 త్వరలో)') : '');

/** "📅 Wash plans from ₹1,099 a month · Mix Express, Basic & Premium your way". */
function plansTeaser(t: Turn, monthly: PlanItem[]): string[] {
  const from = Math.min(...monthly.map((p) => p.price));
  return [
    say(t, `📅 *Monthly plans* from *${rupees(from)}* a month · save 8%`, `📅 *నెల ప్లాన్‌లు* నెలకు *${rupees(from)}* నుండి · 8% ఆదా`),
    say(t, 'Pick a plan, or build your own: tap *📅 Monthly plans*', 'ప్లాన్ ఎంచుకోండి, లేదా మీరే తయారు చేసుకోండి: *📅 నెల ప్లాన్‌లు* నొక్కండి'),
  ];
}

/** "💳 Wash cards from ₹2,099 · 6 or 12 washes". */
function cardsTeaser(t: Turn, cards: CardItem[], founder: CardItem[]): string[] {
  const from = rupees(Math.min(...cards.map((c) => c.price)));
  return [
    ...(founder.length ? [founderHead(t)] : []),
    say(t, `💳 *Wash cards* from *${from}* · pay once, each wash costs less`, `💳 *వాష్ కార్డ్‌లు* *${from}* నుండి · ఒకేసారి చెల్లించండి, ప్రతి వాష్ తక్కువ ధరకు`),
    say(t, 'One card for all the cars at home: tap *💳 Wash cards*', 'ఇంట్లోని అన్ని కార్లకు ఒకే కార్డ్: *💳 వాష్ కార్డ్‌లు* నొక్కండి'),
  ];
}

const founderHead = (t: Turn) =>
  say(t, `⭐ *Founder offer*: pay for 10, *get 16* · only ${FOUNDER_CARDS} people`, `⭐ *ఫౌండర్ ఆఫర్*: 10కి చెల్లించండి, *16 పొందండి* · ${FOUNDER_CARDS} మందికి మాత్రమే`);

/** The founder cards, while there are any: each pack, its price and what its washes cost one by one. */
const founderLines = (t: Turn, founder: CardItem[]): string[] =>
  founder.length
    ? [
        '',
        founderHead(t),
        ...founder.map((c) => `• *${c.card.colour}*: *${rupees(c.price)}*${saveNote(t, c)} · ${c.card.washes.map((w) => `${w.count} ${shortWash(w.name)}`).join(' + ')}`),
        say(
          t,
          `Valid 1 year. Renew within ${FOUNDER_RENEW_DAYS} days and get 16 again, for life, at that day's price.`,
          `1 సంవత్సరం చెల్లుతుంది. ${FOUNDER_RENEW_DAYS} రోజుల్లో రెన్యూ చేస్తే మళ్ళీ 16, జీవితాంతం, ఆ రోజు ధరకు.`,
        ),
      ]
    : [];

/** The membership cards for a car, with this size's prices. */
function cardsReply(t: Turn, b: ChatBranch, x: Target, cards: CardItem[], founder: CardItem[]): ChatMessage[] {
  const text = [
    say(t, `💳 *Wash cards* · ${emojiOf(x)} ${labelOf(t, x)}`, `💳 *వాష్ కార్డ్‌లు* · ${emojiOf(x)} ${labelOf(t, x)}`),
    ...founderLines(t, founder),
    ...cards.flatMap((c) => [
      '',
      `*${c.card.name}* (${c.card.colour}): *${rupees(c.price)}*${saveNote(t, c)}`,
      `${c.card.washes.map((w) => `${w.count} ${shortWash(w.name)}`).join(' + ')} · ${
        c.card.months === 12 ? say(t, 'valid 1 year', '1 సంవత్సరం చెల్లుతుంది') : say(t, `valid ${c.card.months} months`, `${c.card.months} నెలలు చెల్లుతుంది`)
      }`,
    ]),
    '',
    say(
      t,
      `🚗 Up to ${CARD_MAX_CARS} cars at home can use one card. The biggest car sets the price, and smaller cars earn credit for your next card.`,
      `🚗 ఇంట్లోని ${CARD_MAX_CARS} కార్ల వరకు ఒకే కార్డ్ వాడవచ్చు. పెద్ద కారును బట్టి ధర, చిన్న కార్లకు తదుపరి కార్డ్ కోసం క్రెడిట్ వస్తుంది.`,
    ),
    say(t, 'Buy it at our counter, by UPI or cash.', 'మా కౌంటర్‌లో UPI లేదా నగదుతో తీసుకోండి.'),
  ].join('\n');
  return withButtons(t, text, [backButton(t, b, x), directionsButton(t, b), talkButton(t, b)]);
}

/** The price list: washes and the add-on, numbered; plans on their button; what's coming. */
function prices(t: Turn, b: ChatBranch, x: Target): ChatMessage[] {
  const { washes, care, services, addons, monthly, cards, founder } = priceItems(b, x.type);
  const buttons = afterPrices(t, b, categoryOf(x), cards.length ? cardsButton(t, b, x) : monthly.length ? plansButton(t, b, x) : null);
  if (!services.some((s) => !s.service.comingSoon)) return noPrices(t, b, labelOf(t, x), categoryOf(x));
  let n = 0;
  const lines = [...priceHead(t, b, x), '', say(t, '🧽 *Washes*', '🧽 *వాష్‌లు*'), `_${washLine(t)}_`];
  for (const s of washes) lines.push(`${keycap(++n)} ${s.name}${star(s)}: *${rupees(s.price)}*${soonTag(t, s.service)}`);
  if (care.length) {
    lines.push('', say(t, '🛡️ *Care & protection*', '🛡️ *కేర్ & ప్రొటెక్షన్*'));
    for (const s of care) lines.push(`${keycap(++n)} ${s.name}: *${rupees(s.price)}*${soonTag(t, s.service)}`);
  }
  if (addons.length) {
    const withWash = addonWashes(t, services);
    const what = addons.length === 1 ? say(t, '✨ *Add-on*', '✨ *అదనంగా*') : say(t, '✨ *Add-ons*', '✨ *అదనంగా*');
    lines.push(
      '',
      withWash ? say(t, `${what} (with wash ${withWash.numbers})`, `${what} (${withWash.numbers} వాష్‌తో)`) : say(t, `${what} (with any wash)`, `${what} (ఏ వాష్‌తోనైనా)`),
    );
    for (const a of addons) {
      lines.push(`${keycap(++n)} ${a.name}: *+${rupees(a.price)}*${soonTag(t, a.service)}`);
      if (a.service.description) lines.push(`_${a.service.description.replace(/\.$/, '')}_`);
    }
  }
  if (cards.length) lines.push('', ...cardsTeaser(t, cards, founder));
  else if (monthly.length) lines.push('', ...plansTeaser(t, monthly));
  lines.push('', say(t, "👉 Reply a number to see what's included", '👉 ఏమేమి ఉంటాయో చూడటానికి నంబర్ పంపండి'));
  return withButtons(t, lines.join('\n'), buttons);
}

/** "That's ₹436 a wash." */
const perWash = (t: Turn, total: number, washes: number) =>
  washes > 1 ? say(t, `💡 That's *${rupees(Math.round(total / washes / 100) * 100)}* a wash.`, `💡 ఒక్కో వాష్ *${rupees(Math.round(total / washes / 100) * 100)}* మాత్రమే.`) : null;

/** "Add it to an Express Wash, Basic Wash or Premium Wash at the counter." */
function addonAsk(t: Turn, b: ChatBranch, x: Target): string {
  const withWash = addonWashes(t, priceItems(b, x.type).services);
  if (!withWash) return say(t, 'Ask for it with any wash at the counter.', 'కౌంటర్ వద్ద ఏ వాష్‌తోనైనా అడగండి.');
  const a = /^[AEIOU]/i.test(withWash.names) ? 'an' : 'a';
  return say(t, `Add it to ${a} ${withWash.names} at the counter.`, `కౌంటర్ వద్ద ${withWash.names} తో కలిపి అడగండి.`);
}

/** What's in one service or add-on. */
function itemDetails(t: Turn, b: ChatBranch, x: Target, item: ServiceItem, n: number): string {
  const head = `${keycap(n)} *${item.name}*${star(item)}`;
  const who = `${emojiOf(x)} ${labelOf(t, x)}`;
  const s = item.service;
  const addon = s.kind === 'addon';
  const checklist = s.checklist ?? [];
  return [
    head,
    `${who} · *${addon ? '+' : ''}${rupees(item.price)}*${soonTag(t, s)}`,
    ...(s.description ? ['', s.description] : []),
    ...(s.kind === 'wash' || s.kind == null ? ['', `🧴 ${washLine(t)}`] : []),
    ...(checklist.length ? ['', say(t, "✅ *What's included*", '✅ *ఇందులో ఉండేవి*'), ...checklist.map((c) => `• ${c}`)] : []),
    ...(s.durationMin
      ? [
          '',
          addon
            ? say(t, `⏱️ Adds about ${howLong(t, s.durationMin)}`, `⏱️ సుమారు ${howLong(t, s.durationMin)} ఎక్కువ`)
            : say(t, `⏱️ Takes about ${howLong(t, s.durationMin)}`, `⏱️ సుమారు ${howLong(t, s.durationMin)} పడుతుంది`),
        ]
      : []),
    ...(s.comingSoon
      ? ['', say(t, "🔜 *Coming soon.* It isn't available yet: ask us at the counter, and we'll tell you when it starts.", '🔜 *త్వరలో.* ఇది ఇంకా అందుబాటులో లేదు: కౌంటర్ వద్ద అడగండి, ప్రారంభమైనప్పుడు చెబుతాం.')]
      : addon
        ? ['', addonAsk(t, b, x)]
        : []),
  ].join('\n');
}

/** "45 minutes"; from an hour and a half, in hours: "4 hours", "3½ hours". */
function howLong(t: Turn, minutes: number): string {
  if (minutes < 90) return say(t, `${minutes} minutes`, `${minutes} నిమిషాలు`);
  const halves = Math.round(minutes / 30);
  const hours = `${Math.floor(halves / 2)}${halves % 2 ? '½' : ''}`;
  return say(t, `${hours} hours`, `${hours} గంటలు`);
}

const pickRange = (t: Turn, count: number) =>
  say(t, `Please pick a number from *1* to *${count}*. 🙏`, `దయచేసి *1* నుండి *${count}* లోపు నంబర్ పంపండి. 🙏`);

/** Item `n` of the price list. */
function details(t: Turn, b: ChatBranch, x: Target, n: number): ChatMessage[] {
  const { listed } = priceItems(b, x.type);
  const buttons = [backButton(t, b, x), directionsButton(t, b), talkButton(t, b)];
  const item = listed[n - 1];
  if (!listed.length) return prices(t, b, x);
  if (!item) return [{ type: 'buttons', text: pickRange(t, listed.length), buttons }];
  return [{ type: 'buttons', text: cut(itemDetails(t, b, x, item, n), WA_BUTTONS_BODY_MAX), buttons }];
}

// ─── Build your plan ─────────────────────────────────────────────────────────
// PLANS → the ready-made plans by name (Express Shine: 3 Express + 1 Premium) and Build your
// own → that plan's price for 1, 3 and 12 months. A plan is a pack: its washes in any order, on any days
// the customer likes (one a day). Each step's id
// carries the size or model it's for: "pm|<branch>|Express Wash|sz|large".

/** "Express Wash" → "Express", "Bike Premium Wash" → "Premium". */
const shortWash = (name: string) => name.replace(/^Bike /, '').replace(/ Wash$/, '');

/** One plan in its lengths: "Express + Premium Plan" for a month, 3 months and 12 months. */
interface PlanFamily {
  name: string;
  /** The everyday wash, and the better one every Nth wash. */
  base: string;
  upgrade: { every: number; name: string } | null;
  /** Washes in its month. */
  washes: number;
  popular: boolean;
  monthly: PlanItem | null;
  items: PlanItem[];
}

function planFamilies(b: ChatBranch, x: Target): PlanFamily[] {
  const families: PlanFamily[] = [];
  for (const p of priceItems(b, x.type).plans) {
    const name = p.name.split(' · ')[0]!.trim();
    let f = families.find((g) => g.name === name);
    if (!f) {
      f = { name, base: p.plan.serviceName ?? name, upgrade: p.plan.upgrade ?? null, washes: 4, popular: false, monthly: null, items: [] };
      families.push(f);
    }
    f.items.push(p);
    f.popular ||= p.popular;
    if (p.plan.months <= 1 && !f.monthly) {
      f.monthly = p;
      f.washes = p.plan.washes;
    }
  }
  for (const f of families) f.items.sort((a, c) => a.plan.months - c.plan.months);
  return families;
}

const planStepId = (kind: 'pm' | 'pp', b: ChatBranch, arg: string, x: Target) =>
  x.kind === 'size' ? id(kind, b.id, arg, 'sz', x.size.key) : id(kind, b.id, arg, 'pr', x.make, x.model);

/** What a month of the plan holds: "3 Express + 1 Premium", or "4 Express". */
function packLine(f: PlanFamily): string {
  const better = f.upgrade ? upgradeWashes(f.washes, f.upgrade) : 0;
  const base = `${f.washes - better} ${shortWash(f.base)}`;
  return better ? `${base} + ${better} ${shortWash(f.upgrade!.name)}` : base;
}

function noPlans(t: Turn, b: ChatBranch, x: Target): ChatMessage[] {
  return [
    {
      type: 'buttons',
      text: say(t, `We don't have wash plans for the *${labelOf(t, x)}* yet. 🙏`, `*${labelOf(t, x)}* కి ఇంకా వాష్ ప్లాన్‌లు లేవు. 🙏`),
      buttons: [backButton(t, b, x), directionsButton(t, b), talkButton(t, b)],
    },
  ];
}

/** Monthly plans: the ready-made ones by name (what's in each underneath), and Build your own. */
function planStart(t: Turn, b: ChatBranch, x: Target): ChatMessage[] {
  const { cards, founder } = priceItems(b, x.type);
  if (cards.length) return cardsReply(t, b, x, cards, founder);
  const families = planFamilies(b, x).filter((f) => f.monthly);
  // Build your own is offered alongside the ready plans, where the shop sells plans for the size.
  const canBuild = families.length > 0 && buildWashes(b, x).length > 0;
  if (!families.length) return noPlans(t, b, x);
  return [
    {
      type: 'list',
      text: [
        say(t, `📅 *Monthly plans* · ${emojiOf(x)} ${labelOf(t, x)}`, `📅 *నెల ప్లాన్‌లు* · ${emojiOf(x)} ${labelOf(t, x)}`),
        say(
          t,
          `${PLAN_WASHES_A_MONTH} washes to use within ${MONTHLY_PLAN_VALID_MONTHS} months, on any days you like. Pay once and save 8%.`,
          `${PLAN_WASHES_A_MONTH} వాష్‌లు, ${MONTHLY_PLAN_VALID_MONTHS} నెలల్లో మీకు నచ్చిన రోజుల్లో వాడుకోండి. ఒకేసారి చెల్లించండి, 8% ఆదా.`,
        ),
        '',
        say(t, 'Pick a plan, or build your own 👇', 'ప్లాన్ ఎంచుకోండి, లేదా మీరే తయారు చేసుకోండి 👇'),
      ].join('\n'),
      button: say(t, 'Choose a plan', 'ప్లాన్ ఎంచుకోండి'),
      title: say(t, 'Monthly plans', 'నెల ప్లాన్‌లు'),
      rows: [
        ...families.slice(0, WA_MAX_LIST_ROWS - (canBuild ? 1 : 0)).map((f) => ({
          id: planStepId('pp', b, f.name, x),
          title: cut(`${f.name.replace(/^Bike /, '')}${f.popular ? ' ⭐' : ''}`, WA_ROW_TITLE_MAX),
          description: cut(`${packLine(f)} · ${rupees(f.monthly!.price)}${say(t, ' a month', ' నెలకు')}`, WA_ROW_DESCRIPTION_MAX),
        })),
        ...(canBuild
          ? [
              {
                id: buildId(b, [], x),
                title: say(t, '🛠️ Build your own', '🛠️ మీరే తయారు చేసుకోండి'),
                description: say(t, `Pick any ${PLAN_WASHES_A_MONTH} washes · save 8%`, `నచ్చిన ${PLAN_WASHES_A_MONTH} వాష్‌లు ఎంచుకోండి · 8% ఆదా`),
              },
            ]
          : []),
      ],
    },
  ];
}

// ─── Build your own plan ─────────────────────────────────────────────────────
// Four taps, one wash each ("Wash 2 of 4"), then the price. The picks so far ride in the id
// ("bo|<branch>|021|sz|large": the 1st, 3rd and 2nd washes of the list), so nothing is stored.

/** The washes a plan can be built from: the size's washes on sale (no add-ons, nothing coming soon). */
function buildWashes(b: ChatBranch, x: Target): ServiceItem[] {
  return priceItems(b, x.type).services.filter((s) => (s.service.kind ?? 'wash') === 'wash' && !s.service.comingSoon).slice(0, 10);
}

const buildId = (b: ChatBranch, picks: number[], x: Target) => {
  const p = picks.length ? picks.join('') : '-';
  return x.kind === 'size' ? id('bo', b.id, p, 'sz', x.size.key) : id('bo', b.id, p, 'pr', x.make, x.model);
};

/** "2 Express + 1 Basic + 1 Premium", in the list's order. */
function pickedLine(washes: ServiceItem[], counts: Map<number, number>): string {
  return washes.flatMap((w, i) => (counts.get(i) ? [`${counts.get(i)} ${shortWash(w.name)}`] : [])).join(' + ');
}

/** The next wash to pick, or the built plan once all 4 are picked. */
function planBuilder(t: Turn, b: ChatBranch, x: Target, picked: number[]): ChatMessage[] {
  const washes = buildWashes(b, x);
  if (!washes.length || !planFamilies(b, x).some((f) => f.monthly)) return noPlans(t, b, x);
  // A pick from an older list that no longer fits: start again.
  const picks = picked.every((i) => washes[i]) ? picked.slice(0, PLAN_WASHES_A_MONTH) : [];
  if (picks.length === PLAN_WASHES_A_MONTH) return builtPlan(t, b, x, washes, picks);
  const n = picks.length + 1;
  const text = [
    ...(picks.length
      ? [`✅ ${picks.map((i) => shortWash(washes[i]!.name)).join(', ')}`]
      : [
          say(t, `🛠️ *Build your plan* · ${emojiOf(x)} ${labelOf(t, x)}`, `🛠️ *మీ ప్లాన్* · ${emojiOf(x)} ${labelOf(t, x)}`),
          say(t, `Pick ${PLAN_WASHES_A_MONTH} washes for your month. Use them on any days you like.`, `మీ నెలకు ${PLAN_WASHES_A_MONTH} వాష్‌లు ఎంచుకోండి. నచ్చిన రోజుల్లో వాడుకోండి.`),
        ]),
    '',
    say(t, `*Wash ${n} of ${PLAN_WASHES_A_MONTH}:*`, `*వాష్ ${n} / ${PLAN_WASHES_A_MONTH}:*`),
  ].join('\n');
  const options = washes.map((w, i) => ({ id: buildId(b, [...picks, i], x), title: `${shortWash(w.name)} · ${rupees(w.price)}` }));
  if (options.length <= WA_MAX_BUTTONS) return [{ type: 'buttons', text, buttons: options.map((o) => ({ ...o, title: cut(o.title, WA_BUTTON_TITLE_MAX) })) }];
  return [
    {
      type: 'list',
      text,
      button: say(t, 'Choose a wash', 'వాష్ ఎంచుకోండి'),
      title: say(t, 'Washes', 'వాష్‌లు'),
      rows: options.map((o) => ({ id: o.id, title: cut(o.title, WA_ROW_TITLE_MAX) })),
    },
  ];
}

/** All 4 picked: the plan and its price for each length (the same rule as the counter's). */
function builtPlan(t: Turn, b: ChatBranch, x: Target, washes: ServiceItem[], picks: number[]): ChatMessage[] {
  const counts = new Map<number, number>();
  for (const i of picks) counts.set(i, (counts.get(i) ?? 0) + 1);
  const chosen = picks.map((i) => ({ id: washes[i]!.service.id, price: washes[i]!.price }));
  const month = buildPlan(chosen, 1);
  const lengths = PLAN_LENGTHS.map((len) => {
    const p = buildPlan(chosen, len);
    const span = len === 1 ? say(t, '1 month', '1 నెల') : say(t, `${len} months`, `${len} నెలలు`);
    const saving = p.listPrice - p.price;
    const save = saving > 0 ? say(t, ` (save ${rupees(saving)})`, ` (${rupees(saving)} ఆదా)`) : '';
    const extra =
      len === 1
        ? ''
        : len === 12
          ? say(t, ' · 13 months for 12', ' · 12 ధరకు 13 నెలలు')
          : say(t, ` · ${p.washesTotal} washes, 1 free ⭐ *Best value*`, ` · ${p.washesTotal} వాష్‌లు, 1 ఉచితం ⭐ *మంచి ఆఫర్*`);
    return `• ${span}: *${rupees(p.price)}*${save}${extra}`;
  });
  const lines = [
    say(t, `✨ *Your plan* · ${emojiOf(x)} ${labelOf(t, x)}`, `✨ *మీ ప్లాన్* · ${emojiOf(x)} ${labelOf(t, x)}`),
    say(t, `*${pickedLine(washes, counts)}* a month, in any order`, `నెలకు *${pickedLine(washes, counts)}*, ఏ క్రమంలోనైనా`),
    '',
    ...lengths,
    '',
    perWash(t, month.price, PLAN_WASHES_A_MONTH) ?? '',
    say(t, '⬆️ Want a better wash on the day? Pay just the difference.', '⬆️ ఆ రోజు ఇంకా మంచి వాష్ కావాలా? తేడా మాత్రమే చెల్లించండి.'),
    say(
      t,
      `🗓️ ${PLAN_GRACE_DAYS} extra days to use any wash left, and 1 unused wash carries over when you renew.`,
      `🗓️ మిగిలిన వాష్‌లకు ఇంకా ${PLAN_GRACE_DAYS} రోజులు, రీన్యూ చేస్తే 1 వాడని వాష్ కొత్త ప్లాన్‌లోకి వస్తుంది.`,
    ),
    '',
    say(t, 'Show this message at the counter to buy it.', 'కొనడానికి ఈ మెసేజ్‌ను కౌంటర్ వద్ద చూపించండి.'),
  ];
  return [
    {
      type: 'buttons',
      text: cut(lines.join('\n'), WA_BUTTONS_BODY_MAX),
      buttons: [{ id: buildId(b, [], x), title: say(t, '🔁 Start again', '🔁 మళ్ళీ మొదలు') }, backButton(t, b, x), talkButton(t, b)],
    },
  ];
}

/** An older "everyday wash" button (from a message sent before): the list of every plan. */
const planMixes = (t: Turn, b: ChatBranch, x: Target) => planStart(t, b, x);

/** One plan: what's in it, any order, and its price for each length. */
function planOffer(t: Turn, b: ChatBranch, x: Target, name: string): ChatMessage[] {
  const f = planFamilies(b, x).find((g) => g.name === name);
  if (!f) return planStart(t, b, x);
  const best = f.items.find((p) => p.plan.months > 1 && p.plan.months < 12);
  const lines = [
    `✨ *${f.name.replace(/^Bike /, '')}*${f.popular ? ' ⭐' : ''} · ${emojiOf(x)} ${labelOf(t, x)}`,
    say(t, `*${packLine(f)}* a month, in any order, on any days you like.`, `నెలకు *${packLine(f)}*, ఏ క్రమంలోనైనా, నచ్చిన రోజుల్లో.`),
    '',
    ...f.items.map((p) => {
      const span = p.plan.months <= 1 ? say(t, '1 month', '1 నెల') : p.plan.months >= 12 ? say(t, '12 months', '12 నెలలు') : say(t, `${p.plan.months} months`, `${p.plan.months} నెలలు`);
      const extra =
        p.plan.months <= 1
          ? ''
          : p.plan.months >= 12
            ? say(t, ' · 13 months for 12', ' · 12 ధరకు 13 నెలలు')
            : say(t, ` · ${p.plan.washes} washes, 1 free`, ` · ${p.plan.washes} వాష్‌లు, 1 ఉచితం`);
      const tag = p === best && f.items.length > 2 ? say(t, ' ⭐ *Best value*', ' ⭐ *మంచి ఆఫర్*') : '';
      return `• ${span}: *${rupees(p.price)}*${saveNote(t, p)}${extra}${tag}`;
    }),
    ...(f.monthly ? ['', perWash(t, f.monthly.price, f.monthly.plan.washes)].filter((l): l is string => l != null) : ['']),
    say(t, '⬆️ Want a better wash on the day? Pay just the difference.', '⬆️ ఆ రోజు ఇంకా మంచి వాష్ కావాలా? తేడా మాత్రమే చెల్లించండి.'),
    say(
      t,
      `🗓️ ${PLAN_GRACE_DAYS} extra days to use any wash left, and 1 unused wash carries over when you renew.`,
      `🗓️ మిగిలిన వాష్‌లకు ఇంకా ${PLAN_GRACE_DAYS} రోజులు, రీన్యూ చేస్తే 1 వాడని వాష్ కొత్త ప్లాన్‌లోకి వస్తుంది.`,
    ),
    '',
    say(t, `Ask for *${f.name}* at the counter on your next visit.`, `మీ తదుపరి విజిట్‌లో కౌంటర్ వద్ద *${f.name}* అడగండి.`),
  ];
  return [
    {
      type: 'buttons',
      text: cut(lines.join('\n'), WA_BUTTONS_BODY_MAX),
      buttons: [{ id: plansId(b, x), title: say(t, '🔁 Other plans', '🔁 వేరే ప్లాన్‌లు') }, backButton(t, b, x), talkButton(t, b)],
    },
  ];
}

// ─── Location, talk, rate ───────────────────────────────────────────

function mapsLink(t: Turn, b: ChatBranch): string {
  if (b.location) return `https://www.google.com/maps/dir/?api=1&destination=${b.location.latitude},${b.location.longitude}`;
  const query = [placeName(t, b), b.address ?? b.city].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** The pin (when the branch has one) and a button that opens directions in Google Maps. */
function directionsReply(t: Turn, b: ChatBranch): ChatMessage[] {
  const name = placeName(t, b);
  const today = todayLine(t, b.hours);
  const out: ChatMessage[] = [];
  if (b.location) {
    out.push({ type: 'location', latitude: b.location.latitude, longitude: b.location.longitude, name, address: b.address ?? b.city ?? '' });
  }
  out.push({
    type: 'link',
    text: [
      `📍 ${branchLine(t, b)}`,
      ...(b.address ? [b.address] : []),
      ...(today ? ['', today] : []),
      ...(b.phone ? [`📞 ${formatPhone(b.phone)}`] : []),
    ].join('\n'),
    button: say(t, 'Open in Google Maps', 'Maps లో తెరవండి'),
    url: mapsLink(t, b),
    footer: menuFooter(t),
  });
  return out;
}

function talkReply(t: Turn, b: ChatBranch): ChatMessage[] {
  const today = todayLine(t, b.hours);
  const address = b.address ?? b.city;
  if (!b.phone) {
    return [
      {
        type: 'text',
        text: say(
          t,
          `Please visit us at ${branchLine(t, b)}${b.address ? `, ${b.address}` : ''}. We'd love to help! 😊`,
          `దయచేసి ${branchLine(t, b)}${b.address ? `, ${b.address}` : ''} కి రండి. మీకు సహాయం చేయడం మాకు సంతోషం! 😊`,
        ),
      },
    ];
  }
  return [
    {
      type: 'text',
      text: [
        say(t, `📞 *Call us:* ${formatPhone(b.phone)}`, `📞 *మాకు కాల్ చేయండి:* ${formatPhone(b.phone)}`),
        ...(today ? [today] : []),
        ...(address ? ['', say(t, `📍 Or visit us: ${address}`, `📍 లేదా నేరుగా రండి: ${address}`)] : []),
      ].join('\n'),
    },
  ];
}

function rateReply(t: Turn, b: ChatBranch): ChatMessage[] {
  const thanks = say(t, `Thank you for choosing ${branchLine(t, b)}! 🙏`, `${branchLine(t, b)} ని ఎంచుకున్నందుకు ధన్యవాదాలు! 🙏`);
  if (!b.reviewUrl) return [{ type: 'text', text: `${thanks} ${say(t, 'See you next time! 🚿', 'మళ్ళీ కలుద్దాం! 🚿')}` }];
  return [
    {
      type: 'link',
      text: `${thanks}\n${say(t, 'A quick Google review helps a local business like ours a lot.', 'మీ Google రివ్యూ మా లాంటి స్థానిక వ్యాపారానికి చాలా సహాయం చేస్తుంది.')}`,
      button: say(t, '⭐ Write a review', '⭐ రివ్యూ రాయండి'),
      url: b.reviewUrl,
    },
  ];
}

/** A coming-soon service asked about by name: what it is, and that it isn't here yet. */
/**
 * How a customer may name a coming-soon service: in full, or without a last word that only says
 * what kind it is ("deep interior" for Deep Interior Cleaning, "anti rust" for Anti-Rust Protection).
 * "Premium Care" is only ever its full name, so "premium" alone still means the Premium Wash.
 */
function soonNames(name: string): string[] {
  const full = alnum(name);
  const short = alnum(name.replace(/\s+(cleaning|protection|coating|treatment)$/i, ''));
  return [full, ...(short !== full && short.length >= 6 ? [short] : [])].filter((n) => n.length >= 4);
}

function soonReply(t: Turn, b: ChatBranch, c: Service): ChatMessage[] {
  return [
    {
      type: 'buttons',
      text: [
        say(t, `🔜 *${c.name}* is coming soon at ${branchLine(t, b)}.`, `🔜 *${c.name}* ${branchLine(t, b)} లో త్వరలో వస్తోంది.`),
        ...(c.description ? ['', c.description] : []),
        '',
        say(t, "It isn't available yet. Ask us at the counter, and we'll tell you when it starts.", 'ఇది ఇంకా అందుబాటులో లేదు. కౌంటర్ వద్ద అడగండి, ప్రారంభమైనప్పుడు చెబుతాం.'),
      ].join('\n'),
      buttons: mainButtons(t, b),
    },
  ];
}

/** "Thanks, our team will reply here", with the main buttons for meanwhile. */
function teamAck(t: Turn, b: ChatBranch): ChatMessage[] {
  return [
    {
      type: 'buttons',
      text: say(
        t,
        'Thanks for your message! 🙏 Our team will reply here shortly.\n\nMeanwhile, tap below for prices or directions.',
        'మీ సందేశానికి ధన్యవాదాలు! 🙏 మా టీమ్ త్వరలో ఇక్కడే జవాబు ఇస్తుంది.\n\nఈలోగా ధరలు లేదా దారి కోసం కింద నొక్కండి.',
      ),
      buttons: mainButtons(t, b),
    },
  ];
}

// ─── Typed model names ───────────────────────────────────────────────────────

/** Listed models the text names, best first: "swift", "maruti swift", "my car is a creta". */
export function findModels(text: string, rows: readonly VehicleGuideRow[]): VehicleGuideRow[] {
  const q = alnum(text);
  if (q.length < 2) return [];
  const exact = rows.filter((r) => alnum(r.model) === q || alnum(`${r.make}${r.model}`) === q);
  if (exact.length) return exact;
  // The text contains a model's whole name: keep the longest (so "swift dzire" beats "swift").
  const inText = rows.filter((r) => alnum(r.model).length >= 3 && q.includes(alnum(r.model)));
  if (inText.length) {
    const longest = Math.max(...inText.map((r) => alnum(r.model).length));
    return inText.filter((r) => alnum(r.model).length === longest);
  }
  if (q.length < 3) return [];
  return rows.filter((r) => alnum(r.model).includes(q) || alnum(`${r.make}${r.model}`).includes(q));
}

function typedModel(t: Turn, b: ChatBranch, text: string): { messages: ChatMessage[]; context?: string } | null {
  const washed = [...modelsAt(b, 'car', t.edits), ...modelsAt(b, 'bike', t.edits)];
  const found = findModels(text, washed);
  if (found.length === 1) {
    const x = modelTarget(t, b, found[0]!.make, found[0]!.model);
    if (x) return { messages: prices(t, b, x), context: targetId(b, x) };
  }
  if (found.length > 1 && found.length <= WA_MAX_LIST_ROWS) {
    return {
      messages: [
        {
          type: 'list',
          text: say(t, 'Which one is yours?', 'మీది ఏది?'),
          button: say(t, 'Choose model', 'మోడల్ ఎంచుకోండి'),
          title: say(t, 'Models', 'మోడల్స్'),
          rows: found.map((r) => ({
            id: pricesId(b, r.make, r.model),
            title: cut(r.model, WA_ROW_TITLE_MAX),
            description: cut([r.make, modelKind(t, r.bodyKey)].filter(Boolean).join(' · '), WA_ROW_DESCRIPTION_MAX),
          })),
        },
      ],
    };
  }
  if (found.length > WA_MAX_LIST_ROWS) {
    return {
      messages: [
        {
          type: 'text',
          text: say(
            t,
            `There are a lot of models matching “${cut(text.trim(), 30)}”. Pick from the list instead:`,
            `“${cut(text.trim(), 30)}” కి చాలా మోడల్స్ ఉన్నాయి. జాబితా నుండి ఎంచుకోండి:`,
          ),
        },
        ...servicesReply(t, b),
      ],
    };
  }
  return null;
}

// ─── The Services & Prices Flow ──────────────────────────────────────────────

/** Which branch, vehicle and language a Flow was opened for. */
export const chatFlowToken = (branchId: string, category: VehicleCategory, lang: ChatLang) => id('flow', branchId, category, lang);

function parseFlowToken(token: string | undefined) {
  const [kind, branchId, category, lang] = (token ?? '').split('|');
  if (kind !== 'flow' || !branchId) return null;
  return { branchId, category: (category === 'bike' ? 'bike' : 'car') as VehicleCategory, lang: (lang === 'te' ? 'te' : 'en') as ChatLang };
}

function flowOpener(t: Turn, b: ChatBranch, category: VehicleCategory): ChatMessage {
  const bike = category === 'bike';
  return {
    type: 'flow',
    text: te(t)
      ? `మీ ${bike ? 'బైక్ లేదా స్కూటర్' : 'కార్'} కంపెనీ, మోడల్ ఎంచుకోండి. అది ఏ సైజ్‌లోకి వస్తుందో, దాని ధరలు చూపిస్తాం. 👇`
      : `Pick your ${bike ? 'bike or scooter' : 'car'}'s company and model, and we'll show which size it is and its prices. 👇`,
    button: te(t) ? (bike ? 'బైక్ ఎంచుకోండి' : 'కార్ ఎంచుకోండి') : bike ? 'Choose your bike' : 'Choose your car',
    token: chatFlowToken(b.id, category, t.lang),
  };
}

/** WhatsApp's RichText markdown for a model's price list (bold is **…**), numbered like the chat's. */
function flowPrices(t: Turn, b: ChatBranch, make: string, model: string): string {
  const x = modelTarget(t, b, make, model);
  const found = x && priceItems(b, x.type);
  if (!x || !found?.services.some((s) => !s.service.comingSoon)) {
    return say(t, `# ${make} ${model}\nSorry, we don't have prices for this one at ${placeName(t, b)} yet.`, `# ${make} ${model}\nక్షమించండి, దీనికి ఇంకా ధరలు లేవు.`);
  }
  const { washes, care, services, addons, monthly, cards, founder } = found;
  const where = `${placeName(t, b)}${b.city ? `, ${b.city}` : ''}`;
  let n = 0;
  const lines = [
    `# ${emojiOf(x)} ${make} ${model}`,
    x.size ? say(t, `${x.size.name} · ${where}`, `${x.size.te.name} · ${where}`) : `${x.type.name} · ${where}`,
    '',
    say(t, '## 🧽 Washes', '## 🧽 వాష్‌లు'),
    ...washes.map((s) => `${++n}. **${s.name}**${star(s)} — ${rupees(s.price)}${soonTag(t, s.service)}`),
  ];
  if (care.length) {
    lines.push('', say(t, '## 🛡️ Care & protection', '## 🛡️ కేర్ & ప్రొటెక్షన్'));
    for (const s of care) lines.push(`${++n}. **${s.name}** — ${rupees(s.price)}${soonTag(t, s.service)}`);
  }
  if (addons.length) {
    const withWash = addonWashes(t, services);
    lines.push('', withWash ? say(t, `## ✨ Add-on (with wash ${withWash.numbers})`, `## ✨ అదనంగా (${withWash.numbers} వాష్‌తో)`) : say(t, '## ✨ Add-on (with any wash)', '## ✨ అదనంగా (ఏ వాష్‌తోనైనా)'));
    for (const a of addons) lines.push(`${++n}. **${a.name}** — +${rupees(a.price)}${soonTag(t, a.service)}${a.service.description ? ` · ${a.service.description.replace(/\.$/, '')}` : ''}`);
  }
  const teaser = cards.length ? cardsTeaser(t, cards, founder) : monthly.length ? plansTeaser(t, monthly) : [];
  if (teaser.length) lines.push('', ...teaser.map((l) => l.replace(/\*/g, '**')));
  lines.push('', say(t, "Tap below to get this in chat, then reply with a number to see what's included.", 'దీన్ని చాట్‌లో పొందండి, తర్వాత వివరాల కోసం నంబర్ పంపండి.'));
  return lines.join('\n');
}

/** A decrypted request from the Flow, as WhatsApp sends it to our endpoint. */
export interface ChatFlowRequest {
  action: string;
  screen?: string;
  data?: Record<string, unknown>;
  flow_token?: string;
}

/**
 * The next screen for a Flow request: the companies (with `logos`, base64 PNGs by company) when
 * it opens, that company's models, then the model's prices. `{ data }` alone answers a health
 * check or an error report.
 */
export function chatFlowReply(
  req: ChatFlowRequest,
  ctx: ChatContext,
  logos: Readonly<Record<string, string>> = {},
): { screen?: string; data: Record<string, unknown> } {
  if (req.action === 'ping') return { data: { status: 'active' } };
  if (req.data && 'error' in req.data) return { data: { acknowledged: true } };
  const token = parseFlowToken(req.flow_token);
  const b = (token && branchOf(ctx, token.branchId)) ?? ctx.branches[0];
  const lang = token?.lang ?? 'en';
  const category = token?.category ?? 'car';
  const t: Turn = { ctx, lang, now: ctx.now ?? new Date(), edits: ctx.edits ?? [] };
  if (!b) return { screen: 'PRICES', data: { company: '', model: '', prices: say(t, 'Prices are coming soon. 🙏', 'ధరలు త్వరలో. 🙏'), done: say(t, 'Close', 'మూసివేయి') } };
  const bike = category === 'bike';
  const companies = () => ({
    screen: 'COMPANY',
    data: {
      heading: te(t) ? `మీ ${bike ? 'బైక్' : 'కార్'} ఏ కంపెనీది?` : `Which company makes your ${bike ? 'bike or scooter' : 'car'}?`,
      label: say(t, 'Company', 'కంపెనీ'),
      next: say(t, 'Next', 'తదుపరి'),
      companies: makesAt(b, category, t.edits)
        .slice(0, 100)
        .map((m) => ({ id: m, title: cut(m, 30), ...(logos[m] ? { image: logos[m], 'alt-text': `${m} logo` } : {}) })),
    },
  });
  const step = typeof req.data?.step === 'string' ? req.data.step : null;
  const company = typeof req.data?.company === 'string' ? req.data.company : '';
  const model = typeof req.data?.model === 'string' ? req.data.model : '';
  if (req.action === 'INIT' || !step || !company) return companies();
  if (step === 'company') {
    const models = modelsAt(b, category, t.edits).filter((r) => r.make === company);
    if (!models.length) return companies();
    return {
      screen: 'MODEL',
      data: {
        heading: say(t, `Which ${company} is it?`, `ఏ ${company} మోడల్?`),
        label: say(t, 'Model', 'మోడల్'),
        next: say(t, 'See prices', 'ధరలు చూడండి'),
        company,
        models: models.slice(0, 200).map((r) => ({ id: r.model, title: cut(r.model, 30), description: modelKind(t, r.bodyKey) ?? '' })),
      },
    };
  }
  return {
    screen: 'PRICES',
    data: { company, model, prices: flowPrices(t, b, company, model), done: say(t, 'Get this in chat', 'చాట్‌లో పొందండి') },
  };
}

/** The finished Flow (its reply in the chat): the choice that sends that model's price list. */
export function chatFlowChoice(responseJson: string): string | null {
  try {
    const r = JSON.parse(responseJson) as { company?: unknown; model?: unknown; flow_token?: unknown };
    const token = parseFlowToken(typeof r.flow_token === 'string' ? r.flow_token : undefined);
    if (!token || typeof r.company !== 'string' || typeof r.model !== 'string' || !r.company || !r.model) return null;
    return id('pr', token.branchId, r.company, r.model);
  } catch {
    return null;
  }
}

// ─── The reply ───────────────────────────────────────────────────────────────

function branchOf(ctx: ChatContext, branchId: string | undefined): ChatBranch | null {
  return ctx.branches.find((b) => b.id === branchId) ?? null;
}

/** What to send back for one message from a customer. */
export function chatReply(input: ChatInput, ctx: ChatContext): ChatResult {
  const known = ctx.person?.lang ?? null;
  let lang: ChatLang = known ?? 'en';
  let switched: ChatLang | undefined;
  const switchTo = (l: ChatLang) => {
    lang = l;
    if (l !== known) switched = l;
  };
  if (input.kind === 'text') {
    const word = input.text.trim().toLowerCase();
    if (TELUGU_WORDS.has(word)) switchTo('te');
    else if (ENGLISH_WORDS.has(word)) switchTo('en');
    else if (chatLanguageOf(input.text)) switchTo('te');
  } else if (input.kind === 'choice' && input.id.startsWith('lang|')) {
    switchTo(input.id.endsWith('|te') ? 'te' : 'en');
  }
  const t: Turn = { ctx, lang, now: ctx.now ?? new Date(), edits: ctx.edits ?? [] };
  const done = (messages: ChatMessage[], marketing?: ChatResult['marketing'], context?: string): ChatResult => ({
    messages,
    ...(marketing ? { marketing } : {}),
    ...(switched ? { lang: switched } : {}),
    ...(context ? { context } : {}),
  });
  /** A price list, remembered so a number picks from it. */
  const priceList = (b: ChatBranch, x: Target) => done(prices(t, b, x), undefined, targetId(b, x));


  if (ctx.branches.length === 0) {
    return done([
      {
        type: 'text',
        text: say(t, `Thank you for contacting *${ctx.businessName}*. We'll be open for bookings soon! 🙏`, `*${ctx.businessName}* ని సంప్రదించినందుకు ధన్యవాదాలు. త్వరలో ప్రారంభిస్తాం! 🙏`),
      },
    ]);
  }
  const only = ctx.branches.length === 1 ? ctx.branches[0]! : null;

  // A teammate is talking with them: their typed messages and photos go to the inbox in silence.
  if (input.kind !== 'choice' && ctx.person?.paused) return { messages: [], forTeam: true, ...(switched ? { lang: switched } : {}) };
  if (input.kind === 'media') return { ...done(teamAck(t, only ?? ctx.branches[0]!)), forTeam: true };
  // The Stop offers / Start offers buttons on our offer messages.
  if (input.kind === 'choice' && /^(stop|start)$/i.test(input.id)) return chatReply({ kind: 'text', text: input.id }, ctx);

  if (input.kind === 'text') {
    const text = input.text.trim();
    const lower = text.toLowerCase().replace(/[.!]+$/, '');
    if (STOP_WORDS.has(lower)) {
      return done(
        [
          {
            type: 'text',
            text: say(
              t,
              "Done ✅ You won't get offers or reminders from us any more. Bills for your washes will still come here. Send *START* to turn offers back on.",
              'సరే ✅ ఇకపై మా నుండి ఆఫర్లు, రిమైండర్లు రావు. మీ వాష్ బిల్లులు మాత్రం ఇక్కడే వస్తాయి. మళ్ళీ కావాలంటే *START* పంపండి.',
            ),
          },
        ],
        'stop',
      );
    }
    if (START_WORDS.has(lower)) {
      return done(
        [
          {
            type: 'text',
            text: say(
              t,
              "You're back on our list ✅ We'll send you offers and wash reminders now and then. Send *STOP* any time.",
              'మళ్ళీ మా జాబితాలో చేరారు ✅ అప్పుడప్పుడు ఆఫర్లు, వాష్ రిమైండర్లు పంపుతాం. ఎప్పుడైనా *STOP* పంపండి.',
            ),
          },
          ...start(t),
        ],
        'start',
      );
    }
    // "తెలుగు" / "English" on its own: the welcome in that language.
    if (TELUGU_WORDS.has(lower) || ENGLISH_WORDS.has(lower)) return done(start(t));
    // The price list they saw last: a number or PLANS reads from it. (An older plans list,
    // "pl|…", reads as the price list it came from.)
    const seen = ctx.person?.context?.split('|') ?? [];
    const seenBranch = branchOf(ctx, seen[1]) ?? only;
    const seenTarget = seenBranch ? (seen[0] === 'pl' ? targetOf(t, seenBranch, seen[2], seen.slice(3)) : targetOf(t, seenBranch, seen[0], seen.slice(2))) : null;
    const pick = /^\d{1,2}$/.test(text) ? Number(text) : null;
    if (pick && seenBranch && seenTarget) return done(details(t, seenBranch, seenTarget, pick));
    // Their own details: plan balance, bills, rewards; and how busy the shop is.
    const asked = lower.replace(/[^\p{L}\p{M}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
    const account = ctx.person?.account ?? null;
    const home = only ?? ctx.branches[0]!;
    const hasPlan = !!account?.vehicles.some((v) => v.plans.length);
    if (MY_PLAN_WORDS.has(asked) || (PLAN_WORDS.has(lower) && hasPlan)) return done(myPlanReply(t, home, account));
    if (BILL_WORDS.has(asked)) return done(myWashesReply(t, home, account));
    if (REWARD_WORDS.has(asked)) return done(myRewardsReply(t, home, account));
    if (BUSY_WORDS.has(asked)) return done(busyReply(t, home));
    if (REFER_WORDS.has(asked)) return done(referReply(t, home, account));
    if (PLAN_WORDS.has(lower)) {
      if (seenBranch && seenTarget) return done(planStart(t, seenBranch, seenTarget));
      const b = only ?? ctx.branches[0]!;
      return done([
        { type: 'text', text: say(t, "Pick your vehicle first and we'll show its plans. 👇", 'ముందు మీ వాహనం ఎంచుకోండి, దాని ప్లాన్‌లు చూపిస్తాం. 👇') },
        ...servicesReply(t, b),
      ]);
    }
    // Asking about something that's coming soon ("premium care?"): say so, and when.
    const soonAsked = (only ?? ctx.branches[0]!).services.find((c) => c.comingSoon && soonNames(c.name).some((n) => alnum(text).includes(n)));
    if (soonAsked) return done(soonReply(t, only ?? ctx.branches[0]!, soonAsked));
    if (THANKS.test(text)) {
      return done([{ type: 'text', text: say(t, "You're welcome! 😊 Send *Hi* any time for our prices.", 'సంతోషం! 😊 మా ధరల కోసం ఎప్పుడైనా *Hi* పంపండి.') }]);
    }
    if (only && text && !switched) {
      const found = typedModel(t, only, text);
      if (found) return done(found.messages, undefined, found.context);
    }
    const plain = lower.replace(/[^\p{L}\p{M}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
    if (!plain || plain.length <= 2 || GREETING.test(plain)) return done(start(t));
    // A real question ("do you wash tractors?"): a person answers it from the inbox.
    return { ...done(teamAck(t, only ?? ctx.branches[0]!)), forTeam: true };
  }

  const [kind, branchId, ...rest] = input.id.split('|');
  const b = branchOf(ctx, branchId) ?? only;
  if (!b) return done(start(t));
  const category: VehicleCategory = rest[0] === 'bike' ? 'bike' : 'car';
  switch (kind) {
    case 'br':
    case 'lang':
      return done([welcome(t, b)]);
    case 'svc':
    case 'home':
      return done(servicesReply(t, b));
    case 'cat': {
      // One price for every bike: straight to it.
      const sizes = sizesAt(b, category);
      const single = sizes.length === 1 ? sizeTarget(b, sizes[0]!.key) : null;
      return single ? priceList(b, single) : done(categoryReply(t, b, category));
    }
    case 'find':
      return done([findReply(t, b, category)]);
    case 'mk':
      return done([makeList(t, b, category, Number(rest[1]) || 0)]);
    case 'mo':
      return done([modelList(t, b, category, rest[1] ?? '', Number(rest[2]) || 0)]);
    case 'sz':
    case 'pr': {
      const x = targetOf(t, b, kind, rest);
      if (x) return priceList(b, x);
      // A model this branch has no vehicle type for (or a size it no longer prices).
      const listed = kind === 'pr' ? vehicleGuideRows(t.edits).find((r) => r.make === rest[0] && r.model === rest[1]) : null;
      return done(listed ? noPrices(t, b, `${listed.make} ${listed.model}`, listed.category) : servicesReply(t, b));
    }
    // Build your plan: start, the mixes of one everyday wash, then one plan.
    case 'pl': {
      const x = targetOf(t, b, rest[0], rest.slice(1));
      return done(x ? planStart(t, b, x) : servicesReply(t, b));
    }
    // Build your own: the picks so far, then the size or model.
    case 'bo': {
      const x = targetOf(t, b, rest[1], rest.slice(2));
      const picks = rest[0] && rest[0] !== '-' ? [...rest[0]].map(Number).filter((n) => Number.isInteger(n)) : [];
      return done(x ? planBuilder(t, b, x, picks) : servicesReply(t, b));
    }
    case 'pm':
    case 'pp': {
      const x = targetOf(t, b, rest[1], rest.slice(2));
      if (!x) return done(servicesReply(t, b));
      return done(kind === 'pm' ? planMixes(t, b, x) : planOffer(t, b, x, rest[0] ?? ''));
    }
    case 'loc':
      return done(directionsReply(t, b));
    case 'talk':
      return done(talkReply(t, b));
    case 'rate':
      return done(rateReply(t, b));
    // A customer's own details (the menu we show customers we know).
    case 'me': {
      const account = ctx.person?.account ?? null;
      if (rest[0] === 'plan') return done(myPlanReply(t, b, account));
      if (rest[0] === 'washes') return done(myWashesReply(t, b, account));
      if (rest[0] === 'rewards') return done(myRewardsReply(t, b, account));
      if (rest[0] === 'refer') return done(referReply(t, b, account));
      return done(start(t));
    }
    case 'bill':
      return done(billReply(t, b, ctx.person?.account ?? null, rest.join('|')));
    case 'busy':
      return done(busyReply(t, b));
    default:
      return done(start(t));
  }
}
