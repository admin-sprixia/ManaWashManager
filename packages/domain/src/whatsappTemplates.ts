import type { ChatLang } from './whatsappChat';
import type { PaymentMethod } from './types';

/**
 * The WhatsApp templates the business number sends on its own: "ready for pickup" when a wash
 * moves to Ready, and the bill with a thank-you when it's paid. Meta approves each template (per
 * language) before it can be sent; `WA_TEMPLATES` is exactly what gets submitted, and the
 * functions below fill in the blanks for one wash. Parameters can't hold line breaks, so lists
 * are joined on one line.
 */

/** ready: pickup; bill: the thank-you and bill as text; invoice: the same with the PDF bill attached. */
export type WashTemplateKind = 'ready' | 'bill' | 'invoice';

export interface WaTemplateDefinition {
  name: string;
  language: ChatLang;
  /** UTILITY: about a wash they had or a plan they hold. MARKETING: reminders and offers (STOP-able). */
  category: 'UTILITY' | 'MARKETING';
  /** A document (the PDF bill) on top, chosen per message. */
  header?: 'DOCUMENT';
  body: string;
  /** One example per {{n}}, for Meta's review. */
  example: string[];
  /** Quick-reply buttons (plain text: Meta refuses emojis or formatting); what each sends back is set per message. */
  buttons: string[];
}

export const WA_TEMPLATE_NAMES: Record<WashTemplateKind, string> = { ready: 'wash_ready', bill: 'wash_bill', invoice: 'wash_invoice' };

const BASE_TEMPLATES: WaTemplateDefinition[] = [
  {
    name: 'wash_ready',
    language: 'en',
    category: 'UTILITY',
    body: [
      'Hi {{1}}, your {{2}} is washed and ready for pickup at {{3}}. ✨',
      '',
      'Amount due: *{{4}}*',
      '',
      'See you soon!',
    ].join('\n'),
    example: ['Ravi', 'Maruti Suzuki Swift (AP39AB1234)', 'Sri Mana Wash, Kovur', '₹499'],
    buttons: ['Get Directions'],
  },
  {
    name: 'wash_ready',
    language: 'te',
    category: 'UTILITY',
    body: [
      'నమస్కారం {{1}}, మీ {{2}} వాష్ పూర్తయింది. {{3}} లో తీసుకెళ్లడానికి సిద్ధంగా ఉంది. ✨',
      '',
      'చెల్లించవలసిన మొత్తం: *{{4}}*',
      '',
      'త్వరలో కలుద్దాం!',
    ].join('\n'),
    example: ['Ravi గారు', 'Maruti Suzuki Swift (AP39AB1234)', 'Sri Mana Wash, Kovur', '₹499'],
    buttons: ['దారి చూపించు'],
  },
  {
    name: 'wash_bill',
    language: 'en',
    category: 'UTILITY',
    body: [
      'Hi {{1}}, thank you for choosing {{2}}! 🙏',
      '',
      '🧾 *Your bill*',
      'Vehicle: {{3}}',
      'Services: {{4}}',
      'Paid: *{{5}}* by {{6}}',
      'Date: {{7}}',
      '',
      'We hope you love the shine. See you again soon!',
    ].join('\n'),
    example: ['Ravi', 'Sri Mana Wash, Kovur', 'Maruti Suzuki Swift (AP39AB1234)', 'Basic Wash, Interior Clean', '₹699 (you saved ₹50)', 'UPI', '28 Oct 2026, 6:30 pm'],
    buttons: ['Rate us'],
  },
  {
    name: 'wash_bill',
    language: 'te',
    category: 'UTILITY',
    body: [
      'నమస్కారం {{1}}, {{2}} ని ఎంచుకున్నందుకు ధన్యవాదాలు! 🙏',
      '',
      '🧾 *మీ బిల్లు*',
      'వాహనం: {{3}}',
      'సేవలు: {{4}}',
      'చెల్లించింది: *{{5}}* ({{6}})',
      'తేదీ: {{7}}',
      '',
      'మీకు మెరుపు నచ్చుతుందని ఆశిస్తున్నాం. మళ్ళీ కలుద్దాం!',
    ].join('\n'),
    example: ['Ravi గారు', 'Sri Mana Wash, Kovur', 'Maruti Suzuki Swift (AP39AB1234)', 'Basic Wash, Interior Clean', '₹699 (₹50 ఆదా)', 'UPI', '28 Oct 2026, 6:30 pm'],
    buttons: ['రేట్ చేయండి'],
  },
  {
    name: 'wash_invoice',
    language: 'en',
    category: 'UTILITY',
    header: 'DOCUMENT',
    body: [
      'Hi {{1}}, thank you for choosing {{2}}! 🙏',
      '',
      '🧾 *Your bill is attached*',
      'Vehicle: {{3}}',
      'Services: {{4}}',
      'Paid: *{{5}}* by {{6}}',
      'Date: {{7}}',
      '',
      'We hope you love the shine. See you again soon!',
    ].join('\n'),
    example: ['Ravi', 'Sri Mana Wash, Kovur', 'Maruti Suzuki Swift (AP39AB1234)', 'Basic Wash, Interior Clean', '₹699 (you saved ₹50)', 'UPI', '28 Oct 2026, 6:30 pm'],
    buttons: ['Rate us'],
  },
  {
    name: 'wash_invoice',
    language: 'te',
    category: 'UTILITY',
    header: 'DOCUMENT',
    body: [
      'నమస్కారం {{1}}, {{2}} ని ఎంచుకున్నందుకు ధన్యవాదాలు! 🙏',
      '',
      '🧾 *మీ బిల్లు జతచేయబడింది*',
      'వాహనం: {{3}}',
      'సేవలు: {{4}}',
      'చెల్లించింది: *{{5}}* ({{6}})',
      'తేదీ: {{7}}',
      '',
      'మీకు మెరుపు నచ్చుతుందని ఆశిస్తున్నాం. మళ్ళీ కలుద్దాం!',
    ].join('\n'),
    example: ['Ravi గారు', 'Sri Mana Wash, Kovur', 'Maruti Suzuki Swift (AP39AB1234)', 'Basic Wash, Interior Clean', '₹699 (₹50 ఆదా)', 'UPI', '28 Oct 2026, 6:30 pm'],
    buttons: ['రేట్ చేయండి'],
  },
  // ─── Follow-ups (sent each morning, never on the branch's day off) ───
  {
    name: 'wash_reminder',
    language: 'en',
    category: 'MARKETING',
    body: [
      "Hi {{1}}, it's been {{2}} days since your {{3}} was washed at {{4}}. ✨",
      '',
      "Time for a fresh shine? Just drive in, or tap below for today's prices.",
    ].join('\n'),
    example: ['Ravi', '12', 'Maruti Suzuki Swift (AP39AB1234)', 'Sri Mana Wash, Kovur'],
    buttons: ['See prices', 'Stop offers'],
  },
  {
    name: 'wash_reminder',
    language: 'te',
    category: 'MARKETING',
    body: [
      'నమస్కారం {{1}}, {{2}} రోజుల క్రితం మీ {{3}} ని {{4}} లో వాష్ చేశాం. ✨',
      '',
      'మళ్ళీ మెరిసిపోవాలా? నేరుగా రండి, లేదా ఈరోజు ధరల కోసం కింద నొక్కండి.',
    ].join('\n'),
    example: ['Ravi గారు', '12', 'Maruti Suzuki Swift (AP39AB1234)', 'Sri Mana Wash, Kovur'],
    buttons: ['ధరలు చూడండి', 'ఆఫర్లు ఆపండి'],
  },
  {
    name: 'comeback_offer',
    language: 'en',
    category: 'MARKETING',
    body: [
      'Hi {{1}}, we miss your {{2}} at {{3}}! 🎁',
      '',
      "Here's *{{4}}% off* your next wash.",
      'Code: *{{5}}*',
      'Valid till {{6}}',
      '',
      'Show this message at the counter. Valid once, for vehicles registered with us.',
    ].join('\n'),
    example: ['Ravi', 'Maruti Suzuki Swift (AP39AB1234)', 'Sri Mana Wash, Kovur', '8', 'MANA-1234-ABCDEF', '19 Nov 2026'],
    buttons: ['See prices', 'Stop offers'],
  },
  {
    name: 'comeback_offer',
    language: 'te',
    category: 'MARKETING',
    body: [
      'నమస్కారం {{1}}, మీ {{2}} ని {{3}} లో మిస్ అవుతున్నాం! 🎁',
      '',
      'మీ తదుపరి వాష్‌పై *{{4}}% తగ్గింపు*.',
      'కోడ్: *{{5}}*',
      '{{6}} వరకు చెల్లుతుంది',
      '',
      'ఈ మెసేజ్‌ను కౌంటర్ వద్ద చూపించండి. ఒక్కసారి మాత్రమే, మా దగ్గర నమోదైన వాహనాలకు.',
    ].join('\n'),
    example: ['Ravi గారు', 'Maruti Suzuki Swift (AP39AB1234)', 'Sri Mana Wash, Kovur', '8', 'MANA-1234-ABCDEF', '19 Nov 2026'],
    buttons: ['ధరలు చూడండి', 'ఆఫర్లు ఆపండి'],
  },
  {
    name: 'referral_reward',
    language: 'en',
    category: 'MARKETING',
    body: [
      'Hi {{1}}, thank you for sending {{2}} to {{3}}! 🙌',
      '',
      "Here's *{{4}}% off* your next wash.",
      'Code: *{{5}}*',
      'Valid till {{6}}',
      '',
      'Show this message at the counter.',
    ].join('\n'),
    example: ['Ravi', 'Suresh', 'Sri Mana Wash, Kovur', '10', 'MANA-1234-ABCDEF', '19 Nov 2026'],
    buttons: ['See prices', 'Stop offers'],
  },
  {
    name: 'referral_reward',
    language: 'te',
    category: 'MARKETING',
    body: [
      'నమస్కారం {{1}}, {{2}} ని {{3}} కి పంపినందుకు ధన్యవాదాలు! 🙌',
      '',
      'మీ తదుపరి వాష్‌పై *{{4}}% తగ్గింపు*.',
      'కోడ్: *{{5}}*',
      '{{6}} వరకు చెల్లుతుంది',
      '',
      'ఈ మెసేజ్‌ను కౌంటర్ వద్ద చూపించండి.',
    ].join('\n'),
    example: ['Ravi గారు', 'Suresh', 'Sri Mana Wash, Kovur', '10', 'MANA-1234-ABCDEF', '19 Nov 2026'],
    buttons: ['ధరలు చూడండి', 'ఆఫర్లు ఆపండి'],
  },
  {
    name: 'plan_ending',
    language: 'en',
    // Meta files plan reminders as marketing.
    category: 'MARKETING',
    body: [
      'Hi {{1}}, your {{2}} for {{3}} ends on {{4}}, and {{5}} washes are still left. 🚿',
      '',
      "Come in before then so you don't miss them. We're open {{6}}.",
      '',
      'See you soon!',
    ].join('\n'),
    example: ['Ravi', 'Basic Plan', 'Maruti Suzuki Swift (AP39AB1234)', '8 Nov 2026', '2', '8 am – 7 pm, every day'],
    buttons: ['Get Directions'],
  },
  {
    name: 'plan_ending',
    language: 'te',
    category: 'MARKETING',
    body: [
      'నమస్కారం {{1}}, మీ {{2}} ({{3}}) {{4}} న ముగుస్తుంది, ఇంకా {{5}} వాష్‌లు మిగిలి ఉన్నాయి. 🚿',
      '',
      'అవి వృథా కాకుండా ఆలోపు రండి. మేము {{6}} తెరిచి ఉంటాం.',
    ].join('\n'),
    example: ['Ravi గారు', 'Basic Plan', 'Maruti Suzuki Swift (AP39AB1234)', '8 Nov 2026', '2', '8 am – 7 pm, every day'],
    buttons: ['దారి చూపించు'],
  },
  {
    name: 'plan_wash',
    language: 'en',
    // About a plan they hold, sent as a wash on it is used: what's left.
    category: 'UTILITY',
    body: [
      'Hi {{1}}, your plan wash for {{2}} is done: {{3}}. 🚿',
      '',
      'Left on your {{4}}: {{5}}, to use any time till {{6}}.',
      '',
      'Thank you for choosing {{7}}. See you soon!',
    ].join('\n'),
    example: ['Ravi', 'Hyundai Creta (AP39AB1234)', 'Express Wash', 'Express + Premium Plan', '2 Express, 1 Premium', '28 Nov 2026', 'Sri Mana Wash, Kovur'],
    buttons: ['Get Directions'],
  },
  {
    name: 'plan_wash',
    language: 'te',
    category: 'UTILITY',
    body: [
      'నమస్కారం {{1}}, {{2}} కి మీ ప్లాన్ వాష్ పూర్తయింది: {{3}}. 🚿',
      '',
      'మీ {{4}} లో మిగిలినవి: {{5}}, {{6}} వరకు ఎప్పుడైనా వాడుకోండి.',
      '',
      '{{7}} ని ఎంచుకున్నందుకు ధన్యవాదాలు. మళ్ళీ కలుద్దాం!',
    ].join('\n'),
    example: ['Ravi గారు', 'Hyundai Creta (AP39AB1234)', 'Express Wash', 'Express + Premium Plan', '2 Express, 1 Premium', '28 Nov 2026', 'Sri Mana Wash, Kovur'],
    buttons: ['దారి చూపించు'],
  },
  // ─── Membership cards ───
  {
    name: 'card_welcome',
    language: 'en',
    category: 'UTILITY',
    body: [
      'Hi {{1}}, your {{2}} card is ready at {{3}}. 💳',
      '',
      'Card number: *{{4}}*',
      'Washes: *{{5}}*',
      'Cars: {{6}}',
      'Use before: *{{7}}*',
      '',
      'See your washes left any time: {{8}}',
      '',
      'Show the card, or just tell us your number, at every visit.',
    ].join('\n'),
    example: ['Ravi', 'Smart 12', 'Sri Mana Wash, Kovur', 'MW 2001', '6 Express, 6 Basic', 'AP39AB1234, AP39CD5678', '22 Dec 2027', 'https://manawashmanager.com/c/ABC234'],
    buttons: ['Get Directions'],
  },
  {
    name: 'card_welcome',
    language: 'te',
    category: 'UTILITY',
    body: [
      'నమస్కారం {{1}}, మీ {{2}} కార్డ్ సిద్ధంగా ఉంది. {{3}} ని ఎంచుకున్నందుకు ధన్యవాదాలు. 💳',
      '',
      'కార్డ్ నంబర్: *{{4}}*',
      'వాష్‌లు: *{{5}}*',
      'కార్లు: {{6}}',
      '*{{7}}* లోపు వాడుకోండి',
      '',
      'ఎన్ని వాష్‌లు మిగిలాయో ఎప్పుడైనా చూడండి: {{8}}',
      '',
      'ప్రతిసారి కార్డ్ చూపించండి, లేదా మీ నంబర్ చెప్పండి.',
    ].join('\n'),
    example: ['Ravi గారు', 'Smart 12', 'Sri Mana Wash, Kovur', 'MW 2001', '6 Express, 6 Basic', 'AP39AB1234, AP39CD5678', '22 Dec 2027', 'https://manawashmanager.com/c/ABC234'],
    buttons: ['దారి చూపించు'],
  },
  {
    name: 'card_wash_credit',
    language: 'en',
    category: 'UTILITY',
    body: [
      'Hi {{1}}, your card wash for {{2}} is done: {{3}}. 🚿',
      '',
      'Left on card {{4}}: {{5}}, to use before {{6}}.',
      '',
      '💰 This was a smaller car, so you saved *{{7}}* credit. Your credit is now *{{8}}*. It comes off your next card.',
    ].join('\n'),
    example: ['Ravi', 'Maruti Suzuki Swift (AP39AB1234)', 'Basic Wash', 'MW 2001', '6 Express, 5 Basic', '22 Dec 2027', '₹260', '₹360'],
    buttons: ['Get Directions'],
  },
  {
    name: 'card_wash_credit',
    language: 'te',
    category: 'UTILITY',
    body: [
      'నమస్కారం {{1}}, {{2}} కి మీ కార్డ్ వాష్ పూర్తయింది: {{3}}. 🚿',
      '',
      'కార్డ్ {{4}} లో మిగిలినవి: {{5}}, {{6}} లోపు వాడుకోండి.',
      '',
      '💰 ఇది చిన్న కారు కాబట్టి మీకు *{{7}}* క్రెడిట్ వచ్చింది. ఇప్పుడు మీ క్రెడిట్ *{{8}}*. ఇది మీ తదుపరి కార్డ్ ధరలో తగ్గుతుంది.',
    ].join('\n'),
    example: ['Ravi గారు', 'Maruti Suzuki Swift (AP39AB1234)', 'Basic Wash', 'MW 2001', '6 Express, 5 Basic', '22 Dec 2027', '₹260', '₹360'],
    buttons: ['దారి చూపించు'],
  },
  {
    name: 'card_credit_ending',
    language: 'en',
    category: 'MARKETING',
    body: [
      'Hi {{1}}, you have *{{2}}* card credit at {{3}}, and it ends on *{{4}}*. 💰',
      '',
      'Take your next card before then and we take it off the price.',
    ].join('\n'),
    example: ['Ravi', '₹360', 'Sri Mana Wash, Kovur', '22 Mar 2028'],
    buttons: ['Get Directions', 'Stop offers'],
  },
  {
    name: 'card_credit_ending',
    language: 'te',
    category: 'MARKETING',
    body: [
      'నమస్కారం {{1}}, మీకు *{{2}}* కార్డ్ క్రెడిట్ ఉంది ({{3}}). అది *{{4}}* న ముగుస్తుంది. 💰',
      '',
      'ఆలోపు తదుపరి కార్డ్ తీసుకోండి, ధరలో ఆ మొత్తం తగ్గిస్తాం.',
    ].join('\n'),
    example: ['Ravi గారు', '₹360', 'Sri Mana Wash, Kovur', '22 Mar 2028'],
    buttons: ['దారి చూపించు', 'ఆఫర్లు ఆపండి'],
  },
];

/**
 * The bill with the car's stamp card under it ("Stamp card: 🟢🟢🟢⚪… 3 of 10"): the same words
 * plus one line. Sent when the car has a card; until Meta approves these, the bill goes without.
 */
export const STAMPS_SUFFIX = '_stamps';
const STAMP_LINE: Record<ChatLang, string> = { en: '⭐ *Stamp card:* {{8}}', te: '⭐ *స్టాంప్ కార్డ్:* {{8}}' };
const STAMP_EXAMPLE: Record<ChatLang, string> = {
  en: '🟢🟢🟢⚪⚪⚪⚪⚪⚪⚪ 3 of 10 (2 welcome stamps included). 7 more for a free Basic Wash!',
  te: '🟢🟢🟢⚪⚪⚪⚪⚪⚪⚪ 10 లో 3 (2 స్వాగత స్టాంపులతో). ఇంకా 7 స్టాంపులతో Basic Wash ఉచితం!',
};
const isBill = (t: WaTemplateDefinition) => t.name === WA_TEMPLATE_NAMES.bill || t.name === WA_TEMPLATE_NAMES.invoice;
const STAMP_BILLS = BASE_TEMPLATES.filter(isBill).map((t): WaTemplateDefinition => {
  const lines = t.body.split('\n');
  // Under the date, before the closing line.
  const closing = lines.length - 1;
  return {
    ...t,
    name: `${t.name}${STAMPS_SUFFIX}`,
    body: [...lines.slice(0, closing), STAMP_LINE[t.language], '', ...lines.slice(closing)].join('\n'),
    example: [...t.example, STAMP_EXAMPLE[t.language]],
  };
});

/** The bill without its "Rate us" button: sent while the branch has no Google review link yet. */
export const PLAIN_SUFFIX = '_plain';
const PLAIN_BILLS = [...BASE_TEMPLATES.filter(isBill), ...STAMP_BILLS].map(
  (t): WaTemplateDefinition => ({ ...t, name: `${t.name}${PLAIN_SUFFIX}`, buttons: [] }),
);

export const WA_TEMPLATES: WaTemplateDefinition[] = [...BASE_TEMPLATES, ...STAMP_BILLS, ...PLAIN_BILLS];

/** A car's stamp card as the bill shows it, right after this wash. */
export interface BillStampCard {
  /** The free wash the card gives: "Basic Wash". */
  serviceName: string;
  every: number;
  stamps: number;
  free: number;
  /** Welcome stamps, when this wash was the card's first (else 0). */
  welcome: number;
}

/** Dots for a card that fits on one line; longer cards are written as "3 of 20". */
const DOTS_MAX = 12;

/**
 * The stamp line on the bill: "🟢🟢🟢⚪⚪⚪⚪⚪⚪⚪ 3 of 10 (2 welcome stamps included). 7 more for
 * a free Basic Wash!", or, once a free wash is waiting, "🎁 1 free Basic Wash is ready…".
 */
export function stampCardLine(card: BillStampCard, lang: ChatLang): string {
  const every = Math.max(1, card.every);
  const stamps = Math.min(Math.max(0, card.stamps), every - 1);
  const left = every - stamps;
  const dots = every <= DOTS_MAX ? `${'🟢'.repeat(stamps)}${'⚪'.repeat(every - stamps)} ` : '';
  const welcome =
    card.welcome > 0
      ? lang === 'te'
        ? ` (${card.welcome} స్వాగత స్టాంపులతో)`
        : ` (${card.welcome} welcome stamp${card.welcome === 1 ? '' : 's'} included)`
      : '';
  if (card.free > 0) {
    const n = card.free;
    const ready =
      lang === 'te'
        ? `🎁 మీకు ${n} ${card.serviceName} ఉచితం! తదుపరి సారి వాడుకోండి.`
        : `🎁 ${n} free ${card.serviceName}${n === 1 ? ' is' : 'es are'} ready for your next visit!`;
    if (stamps === 0) return ready;
    return lang === 'te'
      ? `${ready} తదుపరి కార్డ్: ${dots}${every} లో ${stamps}.`
      : `${ready} Next card: ${dots}${stamps} of ${every}.`;
  }
  return lang === 'te'
    ? `${dots}${every} లో ${stamps}${welcome}. ఇంకా ${left} స్టాంపులతో ${card.serviceName} ఉచితం!`
    : `${dots}${stamps} of ${every}${welcome}. ${left} more for a free ${card.serviceName}!`;
}

/** What one wash's message needs. Amounts in paise. */
export interface WashMessageInput {
  customerName: string | null;
  /** "Maruti Suzuki Swift", or the vehicle type when the model isn't known. */
  vehicle: string;
  registrationNumber: string;
  /** "Sri Mana Wash, Kovur". */
  place: string;
  services: { name: string; quantity: number }[];
  total: number;
  discount: number;
  paymentMethod: PaymentMethod | null;
  /** A split bill's cash part (the rest by paymentMethod). */
  cashAmount?: number | null;
  /** When it was paid. */
  at: Date;
  /** The quick-reply button's payload: directions for Ready, the review link for the bill. */
  buttonPayload: string;
  /** The car's stamp card after this wash, for the bill's stamp line (null: no card). */
  stampCard?: BillStampCard | null;
}

/** A filled-in template, ready for the Cloud API's `template` object. */
export interface WashTemplateMessage {
  name: string;
  language: ChatLang;
  params: string[];
  buttonPayload: string;
  /** False for the plain bill, which has no button to fill. */
  hasButton: boolean;
  /** A plain-text copy for the message log. */
  preview: string;
}

/** Parameters can't be empty or hold line breaks, tabs or long runs of spaces. */
const clean = (s: string) => s.replace(/[\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 300) || '-';
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;

function name(input: WashMessageInput, lang: ChatLang): string {
  const first = input.customerName?.trim().split(/\s+/)[0];
  if (lang === 'te') return first ? `${first} గారు` : 'మిత్రమా';
  return first || 'there';
}

/** "Maruti Suzuki Swift (AP39AB1234)"; a walk-in's stand-in plate (WALK-IN-…) is never shown. */
const vehicleLine = (input: WashMessageInput) =>
  !input.registrationNumber || input.registrationNumber.startsWith('WALK-IN') ? input.vehicle : `${input.vehicle} (${input.registrationNumber})`;

const PAYMENT_LABEL: Record<PaymentMethod, Record<ChatLang, string>> = {
  cash: { en: 'cash', te: 'నగదు' },
  upi: { en: 'UPI', te: 'UPI' },
  other: { en: 'card or other', te: 'కార్డ్ / ఇతర' },
};

/** "28 Oct 2026, 6:30 pm" in India time. */
export function washMessageDate(at: Date): string {
  const d = new Date(at.getTime() + (5 * 60 + 30) * 60_000);
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  const h24 = d.getUTCHours();
  const m = d.getUTCMinutes();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${d.getUTCDate()} ${month} ${d.getUTCFullYear()}, ${h12}:${String(m).padStart(2, '0')} ${h24 < 12 ? 'am' : 'pm'}`;
}

function fill(def: WaTemplateDefinition, params: string[]): string {
  return def.body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => params[Number(n) - 1] ?? '');
}

/** The message for one wash, in the customer's language. */
export function washTemplateMessage(
  kind: WashTemplateKind,
  input: WashMessageInput,
  lang: ChatLang,
  opts: { plain?: boolean; stamps?: boolean } = {},
): WashTemplateMessage {
  const plain = Boolean(opts.plain) && kind !== 'ready';
  // The stamp line only when asked for and there's a card to show.
  const stamps = Boolean(opts.stamps) && kind !== 'ready' && input.stampCard != null;
  const templateName = `${WA_TEMPLATE_NAMES[kind]}${stamps ? STAMPS_SUFFIX : ''}${plain ? PLAIN_SUFFIX : ''}`;
  const def = WA_TEMPLATES.find((t) => t.name === templateName && t.language === lang)!;
  let params: string[];
  // The invoice is the bill with the PDF on top: the same words.
  if (kind === 'ready') {
    const due = input.total > 0 ? rupees(input.total) : lang === 'te' ? 'ఏమీ లేదు' : 'Nothing';
    params = [name(input, lang), vehicleLine(input), input.place, due];
  } else {
    const services = input.services.map((s) => (s.quantity > 1 ? `${s.name} × ${s.quantity}` : s.name)).join(', ');
    const saved = input.discount > 0 ? (lang === 'te' ? ` (${rupees(input.discount)} ఆదా)` : ` (you saved ${rupees(input.discount)})`) : '';
    const single = input.paymentMethod ? PAYMENT_LABEL[input.paymentMethod][lang] : lang === 'te' ? 'చెల్లించారు' : 'paid';
    const method =
      input.paymentMethod && input.paymentMethod !== 'cash' && (input.cashAmount ?? 0) > 0
        ? `${single} + ${PAYMENT_LABEL.cash[lang]}`
        : single;
    params = [name(input, lang), input.place, vehicleLine(input), services || 'Wash', `${rupees(input.total)}${saved}`, method, washMessageDate(input.at)];
    if (stamps) params.push(stampCardLine(input.stampCard!, lang));
  }
  params = params.map(clean);
  return { name: templateName, language: lang, params, buttonPayload: input.buttonPayload, hasButton: def.buttons.length > 0, preview: fill(def, params) };
}

export type FollowUpKind = 'reminder' | 'comeback' | 'referral' | 'plan_ending' | 'credit_ending';

export const FOLLOW_UP_TEMPLATE: Record<FollowUpKind, string> = {
  reminder: 'wash_reminder',
  comeback: 'comeback_offer',
  referral: 'referral_reward',
  plan_ending: 'plan_ending',
  credit_ending: 'card_credit_ending',
};

/** What one follow-up needs; the dates are already written out ("19 Nov 2026"). */
export type FollowUpInput = { customerName: string | null; place: string; branchId: string } & (
  | { kind: 'reminder'; vehicle: string; registrationNumber: string; days: number }
  | { kind: 'comeback'; vehicle: string; registrationNumber: string; percent: number; code: string; validTill: string }
  | { kind: 'referral'; friend: string | null; percent: number; code: string; validTill: string }
  | { kind: 'plan_ending'; plan: string; vehicle: string; registrationNumber: string; endsOn: string; washesLeft: number; hours: string }
  /** Membership card credit (paise) running out. */
  | { kind: 'credit_ending'; credit: number; endsOn: string }
);

/** A follow-up template filled in, with what each quick-reply button sends back. */
export interface FollowUpMessage {
  name: string;
  language: ChatLang;
  params: string[];
  /** One payload per button, in order: prices and STOP on offers, directions on plan endings. */
  buttonPayloads: string[];
  preview: string;
}

export function followUpMessage(input: FollowUpInput, lang: ChatLang): FollowUpMessage {
  const templateName = FOLLOW_UP_TEMPLATE[input.kind];
  const def = WA_TEMPLATES.find((t) => t.name === templateName && t.language === lang)!;
  const who = name({ customerName: input.customerName } as WashMessageInput, lang);
  const car = (vehicle: string, reg: string) => vehicleLine({ vehicle, registrationNumber: reg } as WashMessageInput);
  let params: string[];
  switch (input.kind) {
    case 'reminder':
      params = [who, String(input.days), car(input.vehicle, input.registrationNumber), input.place];
      break;
    case 'comeback':
      params = [who, car(input.vehicle, input.registrationNumber), input.place, String(input.percent), input.code, input.validTill];
      break;
    case 'referral':
      params = [who, input.friend?.trim().split(/\s+/)[0] || (lang === 'te' ? 'మీ స్నేహితుడు' : 'a friend'), input.place, String(input.percent), input.code, input.validTill];
      break;
    case 'plan_ending':
      params = [who, input.plan, car(input.vehicle, input.registrationNumber), input.endsOn, String(input.washesLeft), input.hours];
      break;
    case 'credit_ending':
      params = [who, rupees(input.credit), input.place, input.endsOn];
      break;
  }
  params = params.map(clean);
  const buttonPayloads =
    input.kind === 'plan_ending' ? [`loc|${input.branchId}`] : input.kind === 'credit_ending' ? [`loc|${input.branchId}`, 'STOP'] : [`svc|${input.branchId}`, 'STOP'];
  return { name: templateName, language: lang, params, buttonPayloads, preview: fill(def, params) };
}

/** What the "plan wash used" message needs; `useBy` is written out ("28 Nov 2026"). */
export interface PlanWashInput {
  customerName: string | null;
  vehicle: string;
  registrationNumber: string;
  /** The wash just done ("Premium Wash"). */
  wash: string;
  plan: string;
  /** What's left of the pack, by wash ("Express Wash": 2). */
  left: { wash: string; count: number }[];
  useBy: string;
  place: string;
  branchId: string;
}

/** "Express Wash" → "Express", "Bike Premium Wash" → "Premium". */
const shortWash = (wash: string) => wash.replace(/^Bike /, '').replace(/ Wash$/, '');

/** After a plan wash: what was done and what's left of the pack, with Get Directions. */
export function planWashMessage(input: PlanWashInput, lang: ChatLang): FollowUpMessage {
  const def = WA_TEMPLATES.find((t) => t.name === 'plan_wash' && t.language === lang)!;
  const who = name({ customerName: input.customerName } as WashMessageInput, lang);
  const remaining = input.left.filter((l) => l.count > 0);
  const left = remaining.length
    ? remaining.map((l) => `${l.count} ${shortWash(l.wash)}`).join(', ')
    : lang === 'te'
      ? 'వాష్‌లు ఏమీ లేవు (కౌంటర్ వద్ద రీన్యూ చేసుకోండి)'
      : 'no washes (renew at the counter)';
  const params = [who, vehicleLine({ vehicle: input.vehicle, registrationNumber: input.registrationNumber } as WashMessageInput), input.wash, input.plan, left, input.useBy, input.place].map(clean);
  return { name: 'plan_wash', language: lang, params, buttonPayloads: [`loc|${input.branchId}`], preview: fill(def, params) };
}

/** "6 Express, 5 Basic". */
const packLine = (washes: readonly { wash: string; count: number }[]) => washes.map((l) => `${l.count} ${shortWash(l.wash)}`).join(', ');

/** A membership card just sold; `useBy` is written out ("22 Dec 2027"), `link` its balance page. */
export interface CardWelcomeInput {
  customerName: string | null;
  card: string;
  number: string;
  washes: { wash: string; count: number }[];
  cars: string[];
  useBy: string;
  link: string;
  place: string;
  branchId: string;
}

export function cardWelcomeMessage(input: CardWelcomeInput, lang: ChatLang): FollowUpMessage {
  const def = WA_TEMPLATES.find((t) => t.name === 'card_welcome' && t.language === lang)!;
  const params = [
    name({ customerName: input.customerName } as WashMessageInput, lang),
    input.card, input.place, input.number, packLine(input.washes), input.cars.join(', '), input.useBy, input.link,
  ].map(clean);
  return { name: def.name, language: lang, params, buttonPayloads: [`loc|${input.branchId}`], preview: fill(def, params) };
}

/** After a smaller car's card wash: what's left, and the credit it saved (paise). */
export function cardWashCreditMessage(input: PlanWashInput & { credit: number; creditTotal: number }, lang: ChatLang): FollowUpMessage {
  const def = WA_TEMPLATES.find((t) => t.name === 'card_wash_credit' && t.language === lang)!;
  const params = [
    name({ customerName: input.customerName } as WashMessageInput, lang),
    vehicleLine({ vehicle: input.vehicle, registrationNumber: input.registrationNumber } as WashMessageInput),
    input.wash, input.plan, packLine(input.left.filter((l) => l.count > 0)) || (lang === 'te' ? 'వాష్‌లు ఏమీ లేవు' : 'no washes'),
    input.useBy, rupees(input.credit), rupees(input.creditTotal),
  ].map(clean);
  return { name: def.name, language: lang, params, buttonPayloads: [`loc|${input.branchId}`], preview: fill(def, params) };
}
