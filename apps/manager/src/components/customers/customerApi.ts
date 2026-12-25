import { api } from '../../api/client';
import { NetworkError } from '../../api/network';

export type Sent<T> = { ok: true; body: T } | { ok: false; message: string; customerId?: string };

/** Sends one change: its answer, or the words to show (and whose the number or plate already is). */
export async function send<T>(
  request: () => Promise<{ ok: boolean; json(): Promise<unknown> }>,
  fallback: string,
): Promise<Sent<T>> {
  try {
    const res = await request();
    const body = await res.json().catch(() => null);
    if (res.ok) return { ok: true, body: body as T };
    const said = body as { message?: unknown; customerId?: unknown } | null;
    return {
      ok: false,
      message: typeof said?.message === 'string' ? said.message : fallback,
      ...(typeof said?.customerId === 'string' ? { customerId: said.customerId } : {}),
    };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof NetworkError ? 'This needs internet. Check it and try again.' : fallback,
    };
  }
}

export interface CustomerVehicle {
  id: string;
  registrationNumber: string;
  vehicleTypeId?: string;
  vehicleType: { name: string; category?: string; bodyTypeId?: string | null };
  make?: string | null;
  model?: string | null;
}

export interface CustomerFile {
  customer: { id: string; name: string | null; phone: string | null };
  vehicles: CustomerVehicle[];
}

export const loadCustomer = (id: string) =>
  send<CustomerFile | null>(
    () => api.customers[':id'].$get({ param: { id }, query: {} }),
    'Couldn’t load the customer.',
  );

/** The 10 digits, without +91. */
export const tenDigits = (phone: string | null | undefined) => (phone ?? '').replace(/\D/g, '').slice(-10);

/** A walk-in's made-up number is never shown or edited. */
export const isWalkInPlate = (reg: string) => reg.startsWith('WALK-IN');
