import type { DbClient } from '../client';
import { NO_NAME } from '@mana/domain';
import { MAX_IN_LIST } from '../chunk';
import { isUniqueClash } from '../retryOnClash';
import { couponRepo } from './couponRepo';
import { directoryRepo } from './directoryRepo';
import { deletedForGood, hasLivePlan, vehicleRepo } from './vehicleRepo';

/**
 * What to do when a known plate arrives with a phone number that isn't its owner's:
 * - `new_owner` (default): the vehicle moves to that phone's customer (car sold, family member).
 * - `same_person`: the owner changed numbers — update their phone and keep their history whole.
 */
export type VehicleOwnership = 'new_owner' | 'same_person';

export const customerRepo = {
  async findByPhone(db: DbClient, phone: string) {
    return db.customer.findFirst({ where: { phone } });
  },

  async findById(db: DbClient, id: string) {
    return db.customer.findUnique({ where: { id } });
  },

  async create(db: DbClient, data: { phone: string; name: string | null; source?: string }) {
    return db.customer.create({ data });
  },

  /** The profile's Edit: a new name and/or number. 'phone_taken' when another customer has it. */
  async updateDetails(db: DbClient, id: string, data: { name?: string; phone?: string | null }) {
    const existing = await db.customer.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return 'not_found' as const;
    try {
      const customer = await db.customer.update({ where: { id }, data });
      await directoryRepo.touchCustomer(db, id);
      return customer;
    } catch (e) {
      if (isUniqueClash(e)) return 'phone_taken' as const;
      throw e;
    }
  },

  /** A new customer with their first vehicle, added by hand. Says who has the number or the plate when taken. */
  async addWithVehicle(
    db: DbClient,
    data: { name: string; phone: string | null; vehicle: { registrationNumber: string; vehicleTypeId: string; make?: string | null; model?: string | null } },
  ) {
    const [phoneOf, plate, type] = await Promise.all([
      data.phone ? db.customer.findFirst({ where: { phone: data.phone }, select: { id: true, name: true } }) : null,
      vehicleRepo.findByRegistration(db, data.vehicle.registrationNumber),
      db.vehicleType.findUnique({ where: { id: data.vehicle.vehicleTypeId }, select: { id: true } }),
    ]);
    // All asked before anything is written, so a refusal leaves no half-made customer.
    if (!type) return 'bad_type' as const;
    if (phoneOf) return { phoneOf };
    if (plate) return { takenBy: { id: plate.customer.id, name: plate.customer.name } };
    const customer = await db.customer.create({ data: { name: data.name, phone: data.phone } });
    const added = await vehicleRepo.addToCustomer(db, customer.id, data.vehicle);
    if (typeof added === 'string') return 'bad_type' as const;
    if ('takenBy' in added) return { takenBy: added.takenBy ?? null };
    return { customer, vehicle: added.vehicle };
  },

  /**
   * Deletes a customer from their profile: their vehicles go (see vehicleRepo.remove) and so does
   * their number, so no message can reach them. With washes on record the row stays, for the old
   * bills. 'open_wash' or 'live_plan' when something is still running for them.
   */
  async remove(db: DbClient, id: string, now: Date) {
    const existing = await db.customer.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return 'not_found' as const;
    const vehicles = await db.vehicle.findMany({ where: { customerId: id, removedAt: null }, select: { id: true } });
    const [open, plan, member] = await Promise.all([
      db.job.count({ where: { customerId: id, status: { in: ['waiting', 'washing', 'ready'] } } }),
      hasLivePlan(db, { customerId: id }, now),
      db.placeMember.count({ where: { customerId: id, status: { in: ['pending', 'active'] } } }),
    ]);
    if (open > 0) return 'open_wash' as const;
    if (plan || member > 0) return 'live_plan' as const;
    // All of them are checked before the first one goes.
    for (const v of vehicles) {
      const problem = await vehicleRepo.removeProblem(db, v.id, now);
      if (problem) return problem;
    }
    for (const v of vehicles) await vehicleRepo.drop(db, v.id, now);
    if (await deletedForGood(() => db.customer.delete({ where: { id } }))) return { kept: false };
    await db.customer.update({ where: { id }, data: { phone: null, marketingConsent: false } });
    return { kept: true };
  },

  async updateName(db: DbClient, id: string, name: string) {
    const customer = await db.customer.update({ where: { id }, data: { name } });
    await directoryRepo.touchCustomer(db, id);
    return customer;
  },

  /**
   * New Wash's find-or-create: the phone identifies the customer, the plate identifies the
   * vehicle. A known plate brought in under a different phone moves to that phone's customer
   * (past jobs stay with whoever brought the car at the time) — unless the operator confirmed
   * it's the same person with a new number, in which case the owner's phone is updated instead.
   * The vehicle's size is updated to what the operator just picked, since that's what the
   * job is priced on. With no number (the customer didn't give one) the plate alone decides: a
   * known vehicle stays with its customer, a new one gets a new customer without a number.
   */
  async ensureWithVehicle(
    db: DbClient,
    data: {
      phone: string | null;
      name: string;
      registrationNumber: string;
      vehicleTypeId: string;
      source?: string;
      ownership?: VehicleOwnership;
      /** Picked from the size guide's list; left as saved when not sent. */
      make?: string;
      model?: string;
      /**
       * A new vehicle for this saved customer (one with no number has nothing else to match on).
       * Used only when the plate is new and no phone is given.
       */
      customerId?: string;
    },
  ) {
    const existing = await db.vehicle.findFirst({
      where: { registrationNumber: data.registrationNumber },
    });
    const phone = data.phone;
    // A vehicle deleted from its profile has no owner any more: it goes to whoever brings it.
    const owned = existing && !existing.removedAt ? existing : null;

    if (!phone) {
      let customer = owned
        ? await db.customer.findUnique({ where: { id: owned.customerId } })
        : data.customerId
          ? await db.customer.findFirst({ where: { id: data.customerId, phone: null } })
          : null;
      if (!customer) {
        customer = await db.customer.create({ data: { phone: null, name: data.name, source: data.source } });
      } else if (customer.name !== data.name && !(data.name === NO_NAME && customer.name)) {
        customer = await db.customer.update({ where: { id: customer.id }, data: { name: data.name } });
        await directoryRepo.touchCustomer(db, customer.id);
      }
      return { customer, vehicle: await this.keepVehicle(db, existing, customer.id, data) };
    }

    if (owned && data.ownership === 'same_person') {
      const owner = await db.customer.findUnique({ where: { id: owned.customerId } });
      if (owner && owner.phone !== phone) {
        const holder = await db.customer.findFirst({ where: { phone } });
        if (holder) return { error: 'phone_taken' as const, holderName: holder.name };
        await db.customer.update({ where: { id: owner.id }, data: { phone } });
        await directoryRepo.touchCustomer(db, owner.id);
      }
    }

    const customer = await this.ensureByPhone(db, { phone, name: data.name, source: data.source });
    return { customer, vehicle: await this.keepVehicle(db, existing, customer.id, data) };
  },

  /** The customer with this number, added if new; the name just given is kept. */
  async ensureByPhone(db: DbClient, data: { phone: string; name: string; source?: string }) {
    const customer = await db.customer.findFirst({ where: { phone: data.phone } });
    if (!customer) return db.customer.create({ data: { phone: data.phone, name: data.name, source: data.source } });
    if (customer.name === data.name || (data.name === NO_NAME && customer.name)) return customer;
    const renamed = await db.customer.update({ where: { id: customer.id }, data: { name: data.name } });
    await directoryRepo.touchCustomer(db, customer.id);
    return renamed;
  },

  /**
   * Who a card is being sold to, read only: the customer picked (`customerId`), else whoever has the
   * number, else nobody yet. A picked customer without a number may be given this one.
   */
  async findBuyer(db: DbClient, input: { customerId?: string | null; phone?: string | null }) {
    const [picked, holder] = await Promise.all([
      input.customerId ? db.customer.findUnique({ where: { id: input.customerId } }) : null,
      input.phone ? db.customer.findFirst({ where: { phone: input.phone } }) : null,
    ]);
    if (!input.customerId) return { ok: true as const, customer: holder };
    if (!picked) return { ok: false as const, message: 'This customer isn’t here any more. Pick them again.' };
    if (input.phone && holder && holder.id !== picked.id) {
      return { ok: false as const, message: `${input.phone} is already saved for ${holder.name && holder.name !== NO_NAME ? holder.name : 'another customer'}. Pick that customer, or use another number.` };
    }
    if (input.phone && picked.phone && picked.phone !== input.phone) {
      return { ok: false as const, message: 'This customer’s number just changed. Pick them again.' };
    }
    return { ok: true as const, customer: picked };
  },

  /** Saves the buyer `findBuyer` found, or a new one. A saved name changes only when asked (`rename`). */
  async saveBuyer(db: DbClient, found: { id: string; name: string | null; phone: string | null } | null, data: { phone: string; name: string; rename?: boolean }) {
    if (!found) return db.customer.create({ data: { phone: data.phone, name: data.name } });
    const nameless = !found.name?.trim() || found.name === NO_NAME;
    const change = {
      ...(found.phone ? {} : { phone: data.phone }),
      ...((data.rename || nameless) && data.name !== NO_NAME && data.name !== found.name ? { name: data.name } : {}),
    };
    if (!Object.keys(change).length) return found;
    const saved = await db.customer.update({ where: { id: found.id }, data: change });
    await directoryRepo.touchCustomer(db, found.id);
    return saved;
  },

  /** A car for a customer's membership card: added under them when new, else left with whoever has it (a family member). */
  async ensureFamilyCar(db: DbClient, customerId: string, data: { registrationNumber: string; vehicleTypeId: string; make?: string; model?: string; bought?: boolean }) {
    const existing = await db.vehicle.findFirst({ where: { registrationNumber: data.registrationNumber } });
    // Bought from whoever had it: it's this customer's now, and off the last owner's card.
    if (existing && data.bought && existing.customerId !== customerId) return this.keepVehicle(db, existing, customerId, { ...data, ownership: 'new_owner' });
    return this.keepVehicle(db, existing, existing && !existing.removedAt ? existing.customerId : customerId, data);
  },

  /**
   * The vehicle for New Wash's find-or-create: created for the customer when the plate is new,
   * otherwise moved to them and given the size (and company and model) just picked.
   */
  async keepVehicle(
    db: DbClient,
    existing: Awaited<ReturnType<DbClient['vehicle']['findFirst']>>,
    customerId: string,
    data: { registrationNumber: string; vehicleTypeId: string; make?: string; model?: string; ownership?: VehicleOwnership },
  ) {
    const makeModel = data.make && data.model ? { make: data.make, model: data.model } : {};
    let vehicle;
    if (!existing) {
      vehicle = await db.vehicle.create({
        data: {
          customerId,
          registrationNumber: data.registrationNumber,
          vehicleTypeId: data.vehicleTypeId,
          ...makeModel,
        },
      });
    } else if (
      existing.removedAt != null ||
      existing.customerId !== customerId ||
      existing.vehicleTypeId !== data.vehicleTypeId ||
      (makeModel.make != null && (existing.make !== makeModel.make || existing.model !== makeModel.model))
    ) {
      vehicle = await db.vehicle.update({
        where: { id: existing.id },
        data: { customerId, vehicleTypeId: data.vehicleTypeId, removedAt: null, ...makeModel },
      });
      if (existing.customerId !== customerId) {
        // Sold on: the car can't keep using the last owner's membership card.
        if (data.ownership === 'new_owner') {
          await db.cardVehicle.updateMany({ where: { vehicleId: existing.id, removedAt: null }, data: { removedAt: new Date(), removedReason: 'new_owner' } });
        }
        await couponRepo.cancelActiveForVehicle(db, existing.id, 'owner_changed', new Date());
      }
    } else {
      vehicle = existing;
    }

    return vehicle;
  },

  /** One page of a customer's jobs for their profile, newest first, before `before` if given. */
  async getHistory(db: DbClient, customerId: string, opts: { before?: Date; limit: number }) {
    // Two rounds instead of one per nested include; the page is small enough for an `IN` list.
    const [jobs, vehicles, types, services] = await Promise.all([
      db.job.findMany({
        where: { customerId, ...(opts.before ? { createdAt: { lt: opts.before } } : {}) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: Math.min(opts.limit, MAX_IN_LIST),
      }),
      db.vehicle.findMany({ where: { jobs: { some: { customerId } } } }),
      db.vehicleType.findMany(),
      db.service.findMany(),
    ]);
    const lines = jobs.length
      ? await db.jobService.findMany({
          where: { jobId: { in: jobs.map((j) => j.id) } },
          orderBy: [{ jobId: 'asc' }, { serviceId: 'asc' }],
        })
      : [];
    const typeById = new Map(types.map((t) => [t.id, t]));
    const serviceById = new Map(services.map((s) => [s.id, s]));
    const vehicleById = new Map(vehicles.map((v) => [v.id, { ...v, vehicleType: typeById.get(v.vehicleTypeId)! }]));
    const linesByJob = new Map<string, (typeof lines)[number][]>();
    for (const line of lines) {
      const list = linesByJob.get(line.jobId) ?? [];
      list.push(line);
      linesByJob.set(line.jobId, list);
    }
    return jobs.map((job) => ({
      ...job,
      jobServices: (linesByJob.get(job.id) ?? []).map((line) => ({
        ...line,
        service: serviceById.get(line.serviceId)!,
      })),
      vehicle: vehicleById.get(job.vehicleId)!,
    }));
  },

  /**
   * Visit count (every wash, like New Wash shows, not the bill a card was sold on), last visit, and lifetime spend (paid jobs
   * only), worked out in the database rather than by loading the whole history.
   */
  async visitSummary(db: DbClient, customerId: string) {
    const [all, paid] = await Promise.all([
      db.job.aggregate({ where: { customerId }, _count: { _all: true, planSaleId: true }, _max: { createdAt: true } }),
      db.job.aggregate({ where: { customerId, status: 'paid' }, _sum: { total: true }, _count: { _all: true, planSaleId: true } }),
    ]);
    return {
      visitCount: all._count._all - all._count.planSaleId,
      lastVisit: all._max.createdAt ?? null,
      lifetimeSpend: paid._sum.total ?? 0,
      paidCount: paid._count._all - paid._count.planSaleId,
    };
  },
};
