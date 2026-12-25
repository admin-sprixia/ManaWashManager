import { jobRepo, serviceRepo, shopPlanRepo, type DbClient } from '@mana/db';
import { parseServiceKind, type PlanWashKind } from '@mana/domain';
import type { Env } from '../types';

type RunningPlan = Awaited<ReturnType<typeof shopPlanRepo.forVehicle>>[number];
interface Line {
  serviceId: string;
  priceAtTime: number;
}
export interface PlanCover {
  discount: number;
  reason: string;
  serviceId: string;
  /** The wash of the pack it takes. */
  wash: string;
}

/**
 * How a counter plan or a membership card pays for a wash: its own wash in full, or that wash's
 * price towards a better one. A car bigger than the card pays the difference; a smaller one's
 * credit is noted on the bill. `message`: why it can't.
 */
export async function planCover(
  db: DbClient,
  plan: RunningPlan,
  bill: { lineItems: readonly Line[]; vehicleTypeId: string; wash?: string; kind?: PlanWashKind; bestValue?: boolean },
): Promise<PlanCover | { message: string }> {
  const lineFor = (serviceId: string | undefined) => bill.lineItems.find((l) => l.serviceId === serviceId);
  const usable = plan.options.filter((o) => o.left > 0 && o.service);
  const ownPrices = new Map((await serviceRepo.listPrices(db, bill.vehicleTypeId)).filter((p) => p.mode === 'hub').map((p) => [p.serviceId, p.price]));
  const priceOf = (o: (typeof usable)[number]) => {
    const own = ownPrices.get(o.service!.id);
    return own != null && o.cover != null ? Math.min(own, o.cover) : own;
  };
  const washIds = new Set(
    (await db.service.findMany({ where: { id: { in: bill.lineItems.map((l) => l.serviceId) } }, select: { id: true, kind: true } }))
      .filter((s) => parseServiceKind(s.kind) === 'wash')
      .map((s) => s.id),
  );
  const dearest = [...bill.lineItems].filter((l) => washIds.has(l.serviceId)).sort((a, b) => b.priceAtTime - a.priceAtTime)[0];
  const option = bill.wash
    ? plan.options.find((o) => o.key === bill.wash)
    : bill.kind
      ? plan.options.find((o) => o.kind === bill.kind)
      : // Not said: the plan's wash that's on the bill (the better one first), else its first; or,
        // for a wash already going on, the one that takes the most off a better wash.
        (usable.filter((o) => lineFor(o.service?.id)).at(-1) ??
        (bill.bestValue
          ? usable.filter((o) => (priceOf(o) ?? Infinity) < (dearest?.priceAtTime ?? 0)).sort((a, b) => priceOf(b)! - priceOf(a)!)[0]
          : undefined) ??
        usable[0]);
  if (!option) return { message: bill.wash ? 'This plan doesn’t cover that wash.' : 'This plan has no better wash.' };
  if (option.left === 0) return { message: `No ${option.name} left on this plan.` };
  if (!option.service) return { message: `${option.name} isn’t on this branch’s menu.` };
  if (option.cover === 0) return { message: `${option.name} has no price for this card’s size. Check the price list.` };

  const left = plan.washesTotal - plan.washesUsed - 1;
  const what = plan.card ? `Card wash · ${plan.card.label}` : `Plan wash · ${plan.title}`;
  const saved = option.credit ? ` · ₹${option.credit / 100} credit saved` : '';
  const reason = (towards: string) => `${what} · ${option.name}${towards} · ${left} left${saved}`.slice(0, 200);

  const direct = lineFor(option.service.id);
  if (direct) {
    const pays = option.cover == null ? direct.priceAtTime : Math.min(option.cover, direct.priceAtTime);
    return { discount: pays, reason: reason(pays < direct.priceAtTime ? ' towards a bigger car' : ''), serviceId: direct.serviceId, wash: option.key };
  }
  // Pay the difference: the plan's wash at today's price, towards the dearest wash on the bill.
  const covered = priceOf(option);
  if (covered == null || !dearest || dearest.priceAtTime <= covered) {
    return { message: `Add ${option.service.name} (or a better wash) to the bill to use the plan.` };
  }
  return { discount: covered, reason: reason(' towards a better wash'), serviceId: dearest.serviceId, wash: option.key };
}

/**
 * A card pays for a wash that's already on the board and not paid yet: the customer bought the card
 * while their car was here, or the counter forgot to use it. Safe to repeat.
 */
export async function coverOpenWash(
  d1: Env['DB'],
  shopId: string,
  db: DbClient,
  input: { orderId: string; jobId: string; userId: string; now: Date },
): Promise<{ ok: true; total: number; fresh: boolean } | { ok: false; message: string }> {
  const job = await db.job.findUnique({
    where: { id: input.jobId },
    include: { vehicle: { select: { registrationNumber: true, vehicleTypeId: true } }, jobServices: { select: { serviceId: true, priceAtTime: true } } },
  });
  if (!job) return { ok: false, message: 'This wash isn’t here any more.' };
  if (job.planServiceId) return { ok: true, total: job.total, fresh: false };
  if (job.status === 'paid') return { ok: false, message: 'This wash is already paid. The card starts from the next visit.' };
  if (job.status === 'void') return { ok: false, message: 'This wash was cancelled.' };
  if (job.planSaleId || job.deliveryMode !== 'hub') return { ok: false, message: 'A card can’t pay for this bill.' };
  if (job.discount > 0) return { ok: false, message: 'This wash already has a discount, so the card can’t pay for it.' };

  const plan = (await shopPlanRepo.forVehicle(d1, shopId, job.vehicle.registrationNumber, input.now)).find((p) => p.orderId === input.orderId);
  if (!plan) return { ok: false, message: 'This car isn’t on this card.' };
  // A use left by a try that stopped half way is this same wash's: carry on to its bill.
  const started = await db.shopPlanUse.findFirst({ where: { jobId: job.id }, select: { catalogServiceId: true } });
  if (plan.problem && !started) return { ok: false, message: plan.problem };
  const cover = await planCover(db, plan, { lineItems: job.jobServices, vehicleTypeId: job.vehicle.vehicleTypeId, wash: started?.catalogServiceId ?? undefined, bestValue: true });
  if ('message' in cover) {
    if (started) await shopPlanRepo.release(d1, shopId, job.id);
    return { ok: false, message: cover.message };
  }
  const used = await shopPlanRepo.use(d1, shopId, { orderId: input.orderId, jobId: job.id, registrationNumber: job.vehicle.registrationNumber, wash: cover.wash, now: input.now });
  if (!used.ok) return used;
  const paid = await jobRepo.payWithPlan(db, job.id, {
    fromTotal: job.total,
    discount: cover.discount,
    discountReason: cover.reason,
    planServiceId: cover.serviceId,
    userId: input.userId,
    at: input.now,
  });
  if (paid) return { ok: true, total: paid.total, fresh: true };
  // Another phone did the same thing first (then the wash is the card's), or the bill changed.
  const now = await db.job.findUnique({ where: { id: job.id }, select: { planServiceId: true, total: true } });
  if (now?.planServiceId) return { ok: true, total: now.total, fresh: false };
  await shopPlanRepo.release(d1, shopId, job.id);
  return { ok: false, message: 'This wash just changed. Check it and try again.' };
}
