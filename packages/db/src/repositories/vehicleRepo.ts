import type { DbClient } from '../client';
import { planUseBy } from '@mana/domain';
import { isUniqueClash } from '../retryOnClash';
import { couponRepo } from './couponRepo';
import { directoryRepo } from './directoryRepo';

/** Runs a delete; false when the database refuses it because something still points at the row. */
export async function deletedForGood(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (e) {
    const { code, message } = (e ?? {}) as { code?: unknown; message?: unknown };
    if (code === 'P2003' || code === 'P2014' || /FOREIGN KEY constraint failed/i.test(String(message ?? ''))) return false;
    throw e;
  }
}

/** Whether a wash plan or membership card with washes left is still running. */
export async function hasLivePlan(
  db: DbClient,
  of: { customerId: string } | { vehicleId: string } | { ids: string[] },
  now: Date,
): Promise<boolean> {
  const today = new Date(now.getTime() + (5 * 60 + 30) * 60_000).toISOString().slice(0, 10);
  const orders = await db.shopPlanOrder.findMany({
    where: { ...('ids' in of ? { id: { in: of.ids } } : of), status: 'active' },
    select: { endsOn: true, washesUsed: true, washesTotal: true },
  });
  return orders.some((o) => o.washesUsed < o.washesTotal && planUseBy(o.endsOn) >= today);
}

/** What a vehicle's profile can change. A company goes with its model: both, or null for neither. */
export interface VehicleChanges {
  registrationNumber?: string;
  vehicleTypeId?: string;
  make?: string | null;
  model?: string | null;
}

export const vehicleRepo = {
  /**
   * A vehicle fixed from the profile: its number, size, company and model. 'taken' when another
   * vehicle has that number, 'deleted_number' when that one was deleted earlier.
   */
  async update(db: DbClient, id: string, customerId: string, changes: VehicleChanges) {
    const [existing, type] = await Promise.all([
      db.vehicle.findFirst({ where: { id, customerId, removedAt: null }, select: { id: true } }),
      changes.vehicleTypeId ? db.vehicleType.findUnique({ where: { id: changes.vehicleTypeId }, select: { id: true } }) : true,
    ]);
    if (!existing) return 'not_found' as const;
    if (!type) return 'bad_type' as const;
    try {
      // updatedAt moves with it, so every phone's offline customer list picks the change up.
      return await db.vehicle.update({ where: { id }, data: changes, include: { vehicleType: true } });
    } catch (e) {
      if (!isUniqueClash(e)) throw e;
      const holder = await db.vehicle.findFirst({
        where: { registrationNumber: changes.registrationNumber },
        select: { removedAt: true },
      });
      return holder?.removedAt ? ('deleted_number' as const) : ('taken' as const);
    }
  },

  /**
   * Another vehicle for a customer, without a wash. One deleted earlier comes back as theirs;
   * one on someone's profile stays there, and its owner's name is returned.
   */
  async addToCustomer(
    db: DbClient,
    customerId: string,
    data: { registrationNumber: string; vehicleTypeId: string; make?: string | null; model?: string | null },
  ) {
    const [customer, type, existing] = await Promise.all([
      db.customer.findUnique({ where: { id: customerId }, select: { id: true } }),
      db.vehicleType.findUnique({ where: { id: data.vehicleTypeId }, select: { id: true } }),
      db.vehicle.findFirst({ where: { registrationNumber: data.registrationNumber }, include: { customer: { select: { id: true, name: true } } } }),
    ]);
    if (!customer) return 'not_found' as const;
    if (!type) return 'bad_type' as const;
    if (existing && !existing.removedAt) return { takenBy: existing.customer };
    const saved = { customerId, vehicleTypeId: data.vehicleTypeId, make: data.make ?? null, model: data.model ?? null };
    try {
      const vehicle = existing
        ? await db.vehicle.update({ where: { id: existing.id }, data: { ...saved, removedAt: null }, include: { vehicleType: true } })
        : await db.vehicle.create({ data: { ...saved, registrationNumber: data.registrationNumber }, include: { vehicleType: true } });
      return { vehicle };
    } catch (e) {
      // Added on two phones at once.
      if (isUniqueClash(e)) return { takenBy: null };
      throw e;
    }
  },

  /** Why a vehicle can't be deleted yet: a wash still on the board, or a plan or card it uses. */
  async removeProblem(db: DbClient, id: string, now: Date): Promise<'open_wash' | 'live_plan' | null> {
    const [open, plan, cards, community] = await Promise.all([
      db.job.count({ where: { vehicleId: id, status: { in: ['waiting', 'washing', 'ready'] } } }),
      hasLivePlan(db, { vehicleId: id }, now),
      db.cardVehicle.findMany({ where: { vehicleId: id, removedAt: null }, select: { orderId: true } }),
      db.placeOrder.count({ where: { memberVehicle: { vehicleId: id }, status: { in: ['waitlist', 'awaiting_payment', 'active'] } } }),
    ]);
    if (open > 0) return 'open_wash';
    if (plan || community > 0) return 'live_plan';
    if (cards.length > 0 && (await hasLivePlan(db, { ids: cards.map((c) => c.orderId) }, now))) return 'live_plan';
    return null;
  },

  /** Takes a vehicle off its profile (checked with `removeProblem` first). True when its row stays, for old washes. */
  async drop(db: DbClient, id: string, now: Date): Promise<boolean> {
    // Asked first: one with washes is never even tried.
    if ((await db.job.count({ where: { vehicleId: id } })) === 0) {
      if (await deletedForGood(() => db.vehicle.delete({ where: { id } }))) return false;
    }
    await db.vehicle.update({ where: { id }, data: { removedAt: now } });
    await couponRepo.cancelActiveForVehicle(db, id, 'vehicle_removed', now);
    await db.rewardGift.updateMany({ where: { vehicleId: id, status: 'owed' }, data: { status: 'cancelled', cancelledAt: now } });
    return true;
  },

  /** The profile's delete, for one vehicle. */
  async remove(db: DbClient, id: string, customerId: string, now: Date) {
    const existing = await db.vehicle.findFirst({ where: { id, customerId, removedAt: null }, select: { id: true } });
    if (!existing) return 'not_found' as const;
    const problem = await this.removeProblem(db, id, now);
    if (problem) return problem;
    return { kept: await this.drop(db, id, now) };
  },

  /**
   * The owner's fix for a vehicle saved under the wrong customer (or a duplicate profile): the
   * vehicle and its washes move to `toCustomerId`, so its history and stamps follow it.
   */
  async moveToCustomer(db: DbClient, id: string, fromCustomerId: string, toCustomerId: string) {
    if (fromCustomerId === toCustomerId) return 'same' as const;
    const [vehicle, target] = await Promise.all([
      db.vehicle.findFirst({ where: { id, customerId: fromCustomerId, removedAt: null }, select: { id: true } }),
      db.customer.findUnique({ where: { id: toCustomerId }, select: { id: true } }),
    ]);
    if (!vehicle || !target) return 'not_found' as const;
    await db.vehicle.update({ where: { id }, data: { customerId: toCustomerId } });
    const moved = await db.job.updateMany({ where: { vehicleId: id, customerId: fromCustomerId }, data: { customerId: toCustomerId } });
    await directoryRepo.touchCustomer(db, fromCustomerId);
    await directoryRepo.touchCustomer(db, toCustomerId);
    return { washes: moved.count };
  },

  /** Vehicles on someone's profile only: one deleted earlier is unknown, so it can start afresh. */
  async findByRegistration(db: DbClient, registrationNumber: string) {
    return db.vehicle.findFirst({
      where: { registrationNumber, removedAt: null },
      include: { vehicleType: true, customer: true },
    });
  },

  async findById(db: DbClient, id: string) {
    return db.vehicle.findUnique({ where: { id }, include: { vehicleType: true } });
  },

  async listForCustomer(db: DbClient, customerId: string) {
    return db.vehicle.findMany({ where: { customerId, removedAt: null }, include: { vehicleType: true } });
  },
};
