import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { customerRepo, jobRepo, memberCardRepo, shopPlanRepo } from '@mana/db';
import { PLAN_WASHES_A_MONTH, VEHICLE_MAKE_MAX, normalizePhone, type JobStatus } from '@mana/domain';
import { occurredAt } from '../lib/clientTime';
import { requireAuth } from '../middleware/auth';
import { executionCtx, queueWashMessage } from '../lib/washMessages';
import type { Env } from '../types';

const registrationSchema = z
  .string()
  .transform((r) => r.trim().toUpperCase().replace(/\s+/g, ''))
  .refine((r) => r.length >= 4 && r.length <= 15, 'Enter a valid registration number');

const sellSchema = z.object({
  /** The client's id for the sale: also the id of its bill, so a retry sells it once. */
  id: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, 'Invalid id'),
  occurredAt: z.string().datetime({ offset: true }).optional(),
  customer: z.object({
    phone: z
      .string()
      .transform(normalizePhone)
      .refine((p) => /^[6-9]\d{9}$/.test(p), 'Enter a valid 10-digit mobile number'),
    name: z.string().trim().min(1, 'Customer name is required').max(80),
  }),
  registrationNumber: registrationSchema,
  vehicleTypeId: z.string().min(1).max(64),
  ownership: z.enum(['new_owner', 'same_person']).optional(),
  /** A vehicle added while selling: its company and model, kept on it. */
  make: z.string().trim().min(1).max(VEHICLE_MAKE_MAX).optional(),
  model: z.string().trim().min(1).max(VEHICLE_MAKE_MAX).optional(),
  /** One of the branch's plans… */
  planId: z.string().min(1).max(64).optional(),
  /** …or one the customer built: 4 of the branch's washes (one may repeat) and a length. */
  custom: z
    .object({
      serviceIds: z.array(z.string().min(1).max(64)).length(PLAN_WASHES_A_MONTH),
      length: z.union([z.literal(1), z.literal(3), z.literal(12)]),
    })
    .optional(),
  paymentMethod: z.enum(['cash', 'upi', 'other']),
}).refine((b) => !!b.planId !== !!b.custom, 'Choose a plan, or build one');

/**
 * Wash plans at the counter: what the branch sells for a vehicle, a vehicle's running plans, and
 * selling one (paid in full, on a bill of its own).
 */
export const shopPlanRoutes = new Hono<{ Bindings: Env }>()
  .use('*', requireAuth)
  /** Every plan sold at the counter, priced for each vehicle type: the hub menu's plans. */
  .get('/menu', async (c) => {
    const plans = await shopPlanRepo.menu(c.env.DB, c.get('session').shopId);
    return c.json({ plans });
  })
  /**
   * The plans for a vehicle type. With the customer's phone (and the vehicle's number), a second
   * car in the same home is priced 10% off. `washes`: what a customer can build a plan from.
   */
  .get(
    '/for-sale',
    zValidator(
      'query',
      z.object({
        vehicleTypeId: z.string().min(1).max(64),
        phone: z.string().max(20).optional(),
        registrationNumber: z.string().max(20).optional(),
      }),
    ),
    async (c) => {
      const { vehicleTypeId, phone, registrationNumber } = c.req.valid('query');
      const shopId = c.get('session').shopId;
      const normalized = phone ? normalizePhone(phone) : null;
      const secondCar = normalized ? await shopPlanRepo.isSecondCar(c.env.DB, shopId, normalized, registrationNumber ?? null) : false;
      const [plans, washes] = await Promise.all([
        shopPlanRepo.forSale(c.env.DB, shopId, vehicleTypeId, secondCar),
        shopPlanRepo.buildable(c.env.DB, shopId, vehicleTypeId),
      ]);
      return c.json({ plans, washes, secondCar });
    },
  )
  /** A vehicle's running shop plans here, and whether each can pay for a wash today. */
  .get('/vehicle', zValidator('query', z.object({ registrationNumber: registrationSchema })), async (c) => {
    const { registrationNumber } = c.req.valid('query');
    const { shopId } = c.get('session');
    const now = new Date();
    const [plans, renew] = await Promise.all([
      shopPlanRepo.forVehicle(c.env.DB, shopId, registrationNumber, now),
      memberCardRepo.toRenew(c.env.DB, shopId, { registrationNumber }, now),
    ]);
    // One line for a card: its time is up, so it's there to renew, not to use.
    return c.json({ plans: plans.filter((p) => !p.card || !renew.some((r) => r.id === p.card!.id)), renew });
  })
  /** Sells a plan for a vehicle: the customer and vehicle are found or added, and the bill is paid. */
  .post('/sell', zValidator('json', sellSchema), async (c) => {
    const body = c.req.valid('json');
    const db = c.get('db');
    const session = c.get('session');
    const now = occurredAt(c, body.occurredAt);

    const done = await jobRepo.findBoardRow(db, body.id);
    if (done?.planSaleId) return c.json({ job: done }, 200);

    const ensured = await customerRepo.ensureWithVehicle(db, {
      phone: body.customer.phone,
      name: body.customer.name,
      registrationNumber: body.registrationNumber,
      vehicleTypeId: body.vehicleTypeId,
      ownership: body.ownership,
      make: body.make,
      model: body.model,
    });
    if ('error' in ensured) {
      return c.json(
        { error: ensured.error, message: `${body.customer.phone} already belongs to ${ensured.holderName || 'another customer'}. Choose “New owner” instead.` },
        409,
      );
    }
    const { customer, vehicle } = ensured;

    const sold = await shopPlanRepo.sell(c.env.DB, session.shopId, {
      saleId: body.id,
      planId: body.planId,
      custom: body.custom,
      customerId: customer.id,
      vehicleId: vehicle.id,
      vehicleTypeId: vehicle.vehicleTypeId,
      paymentMethod: body.paymentMethod,
      byUserId: session.sub,
      now,
    });
    if (!sold.ok) return c.json({ error: 'plan_not_sold' as const, message: sold.message }, 400);

    let job = await jobRepo.findBoardRow(db, body.id);
    if (!job) {
      await jobRepo.create(db, {
        id: body.id,
        customerId: customer.id,
        vehicleId: vehicle.id,
        createdByUserId: session.sub,
        subtotal: sold.value.fullTotal,
        discount: sold.value.fullTotal - sold.value.total,
        ...(sold.value.fullTotal > sold.value.total ? { discountReason: 'Second car in the same home: 10% off the plan' } : {}),
        total: sold.value.total,
        createdAt: now,
        lineItems: [{ serviceId: shopPlanRepo.saleServiceId(session.shopId), priceAtTime: sold.value.total, commissionAtTime: 0, quantity: 1 }],
        sellerIds: [],
        deliveryMode: 'hub',
        planSaleId: sold.value.orderId,
      });
      job = await jobRepo.findBoardRow(db, body.id);
    }
    if (job && job.status !== 'paid') {
      const paid = await jobRepo.markPaid(db, body.id, { from: job.status as JobStatus, paymentMethod: body.paymentMethod, userId: session.sub, at: now });
      // The plan's bill goes to the customer on WhatsApp.
      if (paid) await queueWashMessage(executionCtx(c), c.env, session.shopId, body.id, 'bill', now);
      job = paid ?? job;
    }
    return c.json({ job, plan: { id: sold.value.orderId, endsOn: sold.value.endsOn } }, 201);
  });
