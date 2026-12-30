import { Hono, type Context } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { CARD_FEE_SALE, customerRepo, jobRepo, memberCardRepo } from '@mana/db';
import {
  CARD_MAX_CARS,
  CARD_REPLACEMENT_FEE,
  MIN_REASON_LENGTH,
  FOUNDER_TIERS,
  VEHICLE_MAKE_MAX,
  isCardCode,
  normalizePhone,
  parseCardRef,
  type FounderTier,
  type JobStatus,
  type PaymentMethod,
} from '@mana/domain';
import { occurredAt } from '../lib/clientTime';
import { reportQuerySchema, resolveReportWindow, windowMeta } from '../lib/reportWindow';
import { coverOpenWash } from '../lib/planCover';
import { checkSplit } from '../lib/splitPayment';
import { executionCtx, queueCardWelcome, queuePlanWashMessage, queueWashMessage } from '../lib/washMessages';
import { requireAuth, requireRole } from '../middleware/auth';
import type { Env } from '../types';

const clientId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, 'Invalid id');
const rowId = z.string().min(1).max(100);
const idParam = z.object({ id: rowId });
const carParam = z.object({ id: rowId, vehicleId: rowId });
const paymentMethod = z.enum(['cash', 'upi', 'other']);
const money = z.number().int().min(0).max(100_000_00);
const reason = z.string().trim().min(MIN_REASON_LENGTH, `Reason must be at least ${MIN_REASON_LENGTH} characters`).max(200);
const when = z.string().datetime({ offset: true }).optional();
const phone = z
  .string()
  .transform(normalizePhone)
  .refine((p) => /^[6-9]\d{9}$/.test(p), 'Enter a valid 10-digit mobile number');
const person = z.object({ phone, name: z.string().trim().min(1, 'Customer name is required').max(80) });
const car = z.object({
  registrationNumber: z
    .string()
    .transform((r) => r.trim().toUpperCase().replace(/\s+/g, ''))
    .refine((r) => r.length >= 4 && r.length <= 15, 'Enter a valid registration number'),
  vehicleTypeId: z.string().min(1).max(64),
  make: z.string().trim().min(1).max(VEHICLE_MAKE_MAX).optional(),
  model: z.string().trim().min(1).max(VEHICLE_MAKE_MAX).optional(),
  /** The saved size is wrong: this is the right one. */
  fixSize: z.boolean().optional(),
  /** Saved under someone else, and the buyer's own now. */
  bought: z.boolean().optional(),
});
const cars = z
  .array(car)
  .min(1)
  .max(CARD_MAX_CARS, `A card can have ${CARD_MAX_CARS} cars at most`)
  .refine((list) => new Set(list.map((c) => c.registrationNumber)).size === list.length, 'The same car is there twice');
/** The plan picked for a founder card; every other card's is printed on it. */
const founderPlan = z.enum(FOUNDER_TIERS as [FounderTier, ...FounderTier[]]).optional();
/** A scanned QR code or a typed number. */
const cardRef = z.string().trim().min(1).max(200);

const NOT_OURS = 'This isn’t one of our cards. Check the number on the card.';
type Ctx = Context<{ Bindings: Env }>;
const refused = (c: Ctx, message: string) => c.json({ error: 'card_refused' as const, message }, 409);
const notFound = (c: Ctx, message = 'Card not found.') => c.json({ error: 'card_not_found' as const, message }, 404);

/** The paid bill for money taken on a card, once: a retry finds the same bill. */
async function payBill(
  c: Ctx,
  bill: { id: string; customerId: string; vehicleId: string; subtotal: number; discount: number; discountReason?: string; planSaleId: string; method: PaymentMethod; cashAmount?: number | null; now: Date },
) {
  const db = c.get('db');
  const { sub, shopId } = c.get('session');
  let job = await jobRepo.findBoardRow(db, bill.id);
  if (!job) {
    const serviceId = await memberCardRepo.ensureBillLine(db, shopId);
    await jobRepo.create(db, {
      id: bill.id,
      customerId: bill.customerId,
      vehicleId: bill.vehicleId,
      createdByUserId: sub,
      subtotal: bill.subtotal,
      discount: bill.discount,
      discountReason: bill.discountReason,
      total: bill.subtotal - bill.discount,
      createdAt: bill.now,
      lineItems: [{ serviceId, priceAtTime: bill.subtotal, commissionAtTime: 0, quantity: 1 }],
      sellerIds: [],
      deliveryMode: 'hub',
      planSaleId: bill.planSaleId,
    });
    job = await jobRepo.findBoardRow(db, bill.id);
  }
  if (job && job.status !== 'paid' && job.status !== 'void') {
    const paid = await jobRepo.markPaid(db, bill.id, { from: job.status as JobStatus, paymentMethod: bill.method, cashAmount: bill.cashAmount, userId: sub, at: bill.now });
    if (paid) await queueWashMessage(executionCtx(c), c.env, shopId, bill.id, 'bill', bill.now);
    job = paid ?? job;
  }
  return job;
}

/** One wash on the board paid by the card, and the holder told what's left. */
async function cover(c: Ctx, orderId: string, jobId: string, now: Date) {
  const { shopId, sub } = c.get('session');
  const done = await coverOpenWash(c.env.DB, shopId, c.get('db'), { orderId, jobId, userId: sub, now });
  if (done.ok && done.fresh) await queuePlanWashMessage(executionCtx(c), c.env, shopId, jobId, now);
  return { jobId, ok: done.ok, total: done.ok ? done.total : null, message: done.ok ? null : done.message };
}

/**
 * Membership cards at the counter: find one (scan or type its number), sell it, register the
 * family's cars, and look after lost ones. Anyone on the team can find and sell; changing cars and
 * lost cards is for the owner and manager; giving a card away, more days and the report, the owner.
 */
export const memberCardRoutes = new Hono<{ Bindings: Env }>()
  .use('*', requireAuth)
  .get('/offers', async (c) => c.json(await memberCardRepo.offers(c.env.DB, c.get('session').shopId)))
  .get('/search', zValidator('query', z.object({ q: z.string().max(80).default('') })), async (c) =>
    c.json({ cards: await memberCardRepo.search(c.env.DB, c.get('session').shopId, c.req.valid('query').q, new Date()) }),
  )
  .get('/find', zValidator('query', z.object({ ref: cardRef })), async (c) => {
    const ref = parseCardRef(c.req.valid('query').ref);
    const card = ref ? await memberCardRepo.find(c.env.DB, c.get('session').shopId, ref) : null;
    return card ? c.json({ cardId: card.id }, 200) : notFound(c, NOT_OURS);
  })
  .get('/report', requireRole('owner'), zValidator('query', reportQuerySchema), async (c) => {
    const query = c.req.valid('query');
    const window = resolveReportWindow(query);
    if ('error' in window) return c.json({ error: window.error, message: 'Choose another period.' }, 400);
    const report = await memberCardRepo.report(c.env.DB, c.get('session').shopId, window.from, window.to, new Date());
    return c.json({ ...windowMeta(query, window), ...report }, 200);
  })
  /** The shop was shut: every running card gets the same extra days. */
  .post('/extend-all', requireRole('owner'), zValidator('json', z.object({ days: z.number().int().min(1).max(90), reason })), async (c) => {
    const { shopId, sub } = c.get('session');
    const done = await memberCardRepo.extend(c.env.DB, shopId, { ...c.req.valid('json'), userId: sub, now: new Date() });
    return done.ok ? c.json(done.value, 200) : refused(c, done.message);
  })
  /** Who a card is for: the customer's cars, what they still have running, and their credit. */
  .get('/buyer', zValidator('query', z.object({ phone: phone.optional(), customerId: rowId.optional() }).refine((q) => q.phone || q.customerId, 'Pick a customer')), async (c) => {
    const found = await memberCardRepo.buyer(c.env.DB, c.get('session').shopId, { ...c.req.valid('query'), now: new Date() });
    return found.ok ? c.json({ buyer: found.value }, 200) : refused(c, found.message);
  })
  .get('/:id', zValidator('param', idParam), async (c) => {
    const card = await memberCardRepo.view(c.env.DB, c.get('session').shopId, c.req.valid('param').id, new Date());
    return card ? c.json({ card }, 200) : notFound(c);
  })
  .post('/:id/quote', zValidator('param', idParam), zValidator('json', z.object({ phone: phone.optional(), customerId: rowId.optional(), cars, plan: founderPlan })), async (c) => {
    const body = c.req.valid('json');
    const { shopId, role } = c.get('session');
    const quote = await memberCardRepo.quote(c.env.DB, shopId, {
      cardId: c.req.valid('param').id, customerId: body.customerId, phone: body.phone ?? null, cars: body.cars, plan: body.plan, canShrink: role !== 'staff', now: new Date(),
    });
    return quote.ok ? c.json(quote.value, 200) : refused(c, quote.message);
  })
  .post(
    '/:id/sell',
    zValidator('param', idParam),
    zValidator(
      'json',
      z.object({
        id: clientId,
        occurredAt: when,
        /** `id`: the customer picked. `rename`: change the name we have saved to this one. */
        customer: person.extend({ id: rowId.optional(), rename: z.boolean().optional() }),
        cars,
        plan: founderPlan,
        expectPay: money,
        /** The washes the customer was told; sells nothing if they've changed. */
        expectWashes: z.number().int().min(1).max(100).optional(),
        paymentMethod,
        /** Part cash, the rest by `paymentMethod`. */
        cashAmount: money.nullish(),
        /** Washes on the board that this card pays for now. */
        coverJobIds: z.array(rowId).max(CARD_MAX_CARS).optional(),
      }),
    ),
    async (c) => {
      const body = c.req.valid('json');
      const cardId = c.req.valid('param').id;
      const db = c.get('db');
      const { shopId, sub, role } = c.get('session');
      const now = occurredAt(c, body.occurredAt);
      const split = checkSplit(body.expectPay, body);
      if ('message' in split) return refused(c, split.message);

      // Everything is checked before anything is written: a sale that can't happen leaves no
      // half-made customer, renamed customer or moved car behind. A retry of one that did, goes on.
      const canShrink = role !== 'staff';
      const already = await memberCardRepo.saleOf(db, body.id);
      let customerId = already?.customerId;
      const registered: { vehicleId: string; vehicleTypeId: string }[] = [];
      if (!customerId) {
        const buyer = { customerId: body.customer.id, phone: body.customer.phone };
        const quote = await memberCardRepo.quote(c.env.DB, shopId, { cardId, ...buyer, cars: body.cars, plan: body.plan, canShrink, now });
        if (!quote.ok) return refused(c, quote.message);
        const problem = quote.value.cars.find((x) => x.problem)?.problem;
        if (problem) return refused(c, problem);
        if (quote.value.pay !== body.expectPay) return c.json({ error: 'price_changed' as const, message: 'The price just changed. Check it and take the money again.' }, 409);
        if (body.expectWashes != null && quote.value.washesTotal !== body.expectWashes) return refused(c, `This card now gets ${quote.value.washesTotal} washes. Check it and sell again.`);
        const [found, sized] = await Promise.all([customerRepo.findBuyer(db, buyer), memberCardRepo.saleCars(c.env.DB, shopId, body.cars, canShrink)]);
        if (!found.ok) return refused(c, found.message);
        const customer = await customerRepo.saveBuyer(db, found.customer, body.customer);
        customerId = customer.id;
        for (const one of sized) {
          const v = await customerRepo.ensureFamilyCar(db, customer.id, one);
          registered.push({ vehicleId: v.id, vehicleTypeId: v.vehicleTypeId });
        }
      }
      const sold = await memberCardRepo.sell(c.env.DB, shopId, {
        saleId: body.id, cardId, customerId, cars: registered, plan: body.plan, expectWashes: body.expectWashes, expectPay: body.expectPay, paymentMethod: body.paymentMethod, userId: sub, now,
      });
      if (!sold.ok) return refused(c, sold.message);
      const job = await payBill(c, {
        id: body.id,
        customerId,
        vehicleId: sold.value.vehicleId,
        subtotal: sold.value.price,
        discount: sold.value.credit,
        ...(sold.value.credit ? { discountReason: 'Card credit from smaller-car washes' } : {}),
        planSaleId: sold.value.orderId,
        method: body.paymentMethod,
        cashAmount: split.cashAmount,
        now,
      });
      await queueCardWelcome(executionCtx(c), c.env, shopId, sold.value.orderId, now);
      // The card is sold whatever happens here: a wash it couldn't pay for is told, not undone.
      const covered: { jobId: string; ok: boolean; total: number | null; message: string | null }[] = [];
      for (const jobId of new Set(body.coverJobIds ?? [])) covered.push(await cover(c, sold.value.orderId, jobId, now));
      return c.json({ job, card: await memberCardRepo.view(c.env.DB, shopId, cardId, now), covered }, 201);
    },
  )
  /** The card pays for a wash already on the board (bought while the car was here, or forgotten at the start). */
  .post('/:id/cover', zValidator('param', idParam), zValidator('json', z.object({ jobId: rowId })), async (c) => {
    const { shopId } = c.get('session');
    const cardId = c.req.valid('param').id;
    const now = new Date();
    const card = await memberCardRepo.view(c.env.DB, shopId, cardId, now);
    if (!card) return notFound(c);
    if (card.state !== 'running' || !card.plan) return refused(c, card.state === 'blocked' ? 'This card is blocked.' : 'This card has no washes to use.');
    const done = await cover(c, card.plan.orderId, c.req.valid('json').jobId, now);
    if (!done.ok) return refused(c, done.message ?? 'The card couldn’t pay for this wash.');
    return c.json({ card: await memberCardRepo.view(c.env.DB, shopId, cardId, now), total: done.total }, 200);
  })
  /** Before a car goes on a card: free, credit it will save, or what a bigger one costs. */
  .post('/:id/cars/quote', requireRole('owner', 'manager'), zValidator('param', idParam), zValidator('json', car), async (c) => {
    const body = c.req.valid('json');
    const { shopId } = c.get('session');
    const [one] = await memberCardRepo.saleCars(c.env.DB, shopId, [body], true);
    const quote = await memberCardRepo.carQuote(c.env.DB, shopId, { cardId: c.req.valid('param').id, ...body, vehicleTypeId: one!.vehicleTypeId, now: new Date() });
    return quote.ok ? c.json(quote.value, 200) : refused(c, quote.message);
  })
  /** `upgrade`: a bigger car moves the card up now, paid here; left out, it pays each visit. */
  .post(
    '/:id/cars',
    requireRole('owner', 'manager'),
    zValidator('param', idParam),
    zValidator('json', z.object({ car, upgrade: z.object({ id: clientId, expectPay: money, paymentMethod }).optional() })),
    async (c) => {
      const body = c.req.valid('json');
      const cardId = c.req.valid('param').id;
      const db = c.get('db');
      const { shopId, sub } = c.get('session');
      const now = new Date();
      const card = await memberCardRepo.view(c.env.DB, shopId, cardId, now);
      if (!card?.plan) return notFound(c, card ? 'This card isn’t sold yet.' : undefined);
      const [one] = await memberCardRepo.saleCars(c.env.DB, shopId, [body.car], true);
      const checked = await memberCardRepo.carQuote(c.env.DB, shopId, { cardId, ...body.car, vehicleTypeId: one!.vehicleTypeId, now });
      if (!checked.ok && !(body.upgrade && (await jobRepo.findById(db, body.upgrade.id)))) return refused(c, checked.message);
      const vehicle = await customerRepo.ensureFamilyCar(db, card.plan.customer.id, one!);
      const input = { cardId, vehicleId: vehicle.id, registrationNumber: vehicle.registrationNumber, vehicleTypeId: vehicle.vehicleTypeId, userId: sub, now };
      if (body.upgrade) {
        const up = await memberCardRepo.upgrade(c.env.DB, shopId, { ...input, feeId: body.upgrade.id, expectPay: body.upgrade.expectPay });
        if (!up.ok) return refused(c, up.message);
        await payBill(c, {
          id: body.upgrade.id, customerId: up.value.customerId, vehicleId: vehicle.id, subtotal: up.value.amount, discount: 0,
          planSaleId: `${CARD_FEE_SALE}${up.value.orderId}`, method: body.upgrade.paymentMethod, now,
        });
      } else {
        const added = await memberCardRepo.addCar(c.env.DB, shopId, input);
        if (!added.ok) return refused(c, added.message);
      }
      return c.json({ card: await memberCardRepo.view(c.env.DB, shopId, cardId, now) }, 200);
    },
  )
  .delete('/:id/cars/:vehicleId', requireRole('owner', 'manager'), zValidator('param', carParam), async (c) => {
    const { id, vehicleId } = c.req.valid('param');
    const { shopId, sub, role } = c.get('session');
    const now = new Date();
    const done = await memberCardRepo.removeCar(c.env.DB, shopId, { cardId: id, vehicleId, userId: sub, isOwner: role === 'owner', now });
    return done.ok ? c.json({ card: await memberCardRepo.view(c.env.DB, shopId, id, now) }, 200) : refused(c, done.message);
  })
  .post('/:id/block', requireRole('owner', 'manager'), zValidator('param', idParam), zValidator('json', z.object({ reason })), async (c) => {
    const { shopId, sub } = c.get('session');
    const cardId = c.req.valid('param').id;
    const now = new Date();
    const done = await memberCardRepo.block(c.env.DB, shopId, { cardId, reason: c.req.valid('json').reason, userId: sub, now });
    return done.ok ? c.json({ card: await memberCardRepo.view(c.env.DB, shopId, cardId, now) }, 200) : refused(c, done.message);
  })
  .post('/:id/unblock', requireRole('owner', 'manager'), zValidator('param', idParam), async (c) => {
    const { shopId, sub } = c.get('session');
    const cardId = c.req.valid('param').id;
    const now = new Date();
    const done = await memberCardRepo.unblock(c.env.DB, shopId, { cardId, userId: sub, now });
    return done.ok ? c.json({ card: await memberCardRepo.view(c.env.DB, shopId, cardId, now) }, 200) : refused(c, done.message);
  })
  /** A lost card → a new one of the same colour. `charge` left out: no fee this time. */
  .post(
    '/:id/replace',
    requireRole('owner', 'manager'),
    zValidator('param', idParam),
    zValidator('json', z.object({ newCard: cardRef, charge: z.object({ id: clientId, paymentMethod }).optional() })),
    async (c) => {
      const body = c.req.valid('json');
      const { shopId, sub } = c.get('session');
      const now = new Date();
      const ref = parseCardRef(body.newCard);
      if (!ref) return notFound(c, NOT_OURS);
      const done = await memberCardRepo.replace(c.env.DB, shopId, { cardId: c.req.valid('param').id, newCard: ref, feeId: body.charge?.id ?? null, userId: sub, now });
      if (!done.ok) return refused(c, done.message);
      if (body.charge) {
        await payBill(c, {
          id: body.charge.id, customerId: done.value.customerId, vehicleId: done.value.vehicleId, subtotal: CARD_REPLACEMENT_FEE, discount: 0,
          planSaleId: `${CARD_FEE_SALE}${done.value.orderId}`, method: body.charge.paymentMethod, now,
        });
      }
      return c.json({ card: await memberCardRepo.view(c.env.DB, shopId, done.value.cardId, now) }, 200);
    },
  )
  .post('/:id/transfer', requireRole('owner'), zValidator('param', idParam), zValidator('json', person), async (c) => {
    const { shopId, sub } = c.get('session');
    const cardId = c.req.valid('param').id;
    const now = new Date();
    const customer = await customerRepo.ensureByPhone(c.get('db'), c.req.valid('json'));
    const done = await memberCardRepo.transfer(c.env.DB, shopId, { cardId, customerId: customer.id, customerName: customer.name ?? '', userId: sub, now });
    return done.ok ? c.json({ card: await memberCardRepo.view(c.env.DB, shopId, cardId, now) }, 200) : refused(c, done.message);
  })
  .post('/:id/extend', requireRole('owner'), zValidator('param', idParam), zValidator('json', z.object({ days: z.number().int().min(1).max(365), reason })), async (c) => {
    const { shopId, sub } = c.get('session');
    const cardId = c.req.valid('param').id;
    const now = new Date();
    const done = await memberCardRepo.extend(c.env.DB, shopId, { cardId, ...c.req.valid('json'), userId: sub, now });
    return done.ok ? c.json({ card: await memberCardRepo.view(c.env.DB, shopId, cardId, now) }, 200) : refused(c, done.message);
  });

/** What the page behind a card's QR code shows, to whoever holds the card. No sign-in, no names. */
export const cardPageRoutes = new Hono<{ Bindings: Env }>().get('/:code', async (c) => {
  const code = c.req.param('code').toUpperCase();
  const card = isCardCode(code) ? await memberCardRepo.publicView(c.env.DB, code, new Date()) : null;
  c.header('Cache-Control', 'no-store');
  return card ? c.json(card, 200) : c.json({ error: 'card_not_found' as const, message: 'We don’t know this card.' }, 404);
});
