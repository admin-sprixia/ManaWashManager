import { BODY_TYPES, NO_NAME, priceSize, type JobStatus } from '@mana/domain';
import { vehicleSizeKey } from '@mana/ui';
import type { BoardJob } from '../offline/types';

export const STATUS_LABEL: Record<JobStatus, string> = {
  waiting: 'Waiting',
  washing: 'Washing',
  ready: 'Ready',
  paid: 'Paid',
  void: 'Void',
};

export const NEXT_STATUS: Partial<Record<JobStatus, 'washing' | 'ready'>> = {
  waiting: 'washing',
  washing: 'ready',
};

export const VOID_REASONS = [
  'Entered by mistake',
  'Duplicate entry',
  'Customer left before the wash',
  'Wrong vehicle or services',
];

/** Why a wash is cancelled to be entered again. */
export const REDO_REASONS = ['Entered wrong', 'Wrong vehicle number', 'Wrong customer', 'Wrong vehicle size'];

type JobVehicle = BoardJob['vehicle'];

export function vehicleBodyKey(vt: JobVehicle['vehicleType']): string | null {
  if (vt.bodyKey) return vt.bodyKey;
  return vt.bodyTypeId ? (BODY_TYPES.find((b) => vt.bodyTypeId!.endsWith(`_${b.key}`))?.key ?? null) : null;
}

/** "Hatchback", "SUV / 7-seater": the size the vehicle is priced as, else its own type's name. */
export function vehicleSizeName(vt: { name: string; bodyKey?: string | null; category?: string | null }): string {
  return priceSize(vehicleSizeKey(vt))?.name ?? vt.name;
}

export function isWalkIn(vehicle: JobVehicle): boolean {
  return vehicle.registrationNumber.startsWith('WALK-IN');
}

/** The membership card or plan that paid for this wash, as the counter says it: "Card MW 2001". */
export function paidByCard(job: { discountReason?: string | null }): string | null {
  const m = /^(Card|Plan) wash · ([^·]+?) ·/.exec(job.discountReason ?? '');
  return m ? `${m[1]} ${m[2]}` : null;
}

/** This wash took the last one on its membership card: the card's number ("MW 2001"), ready to renew. */
export function lastWashOf(job: { discountReason?: string | null }): string | null {
  return /^Card wash · ([^·]+?) ·.*· 0 left\b/.exec(job.discountReason ?? '')?.[1] ?? null;
}

/** "AP39AB1234" → "AP 39 AB 1234", the way it's painted on the plate. */
export function spacedPlate(reg: string): string {
  const m = /^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/.exec(reg);
  return m ? [m[1], m[2], m[3], m[4]].filter(Boolean).join(' ') : reg;
}

/** "Foam Wash + Wax", "Foam Wash + 2 more" — what's being done, short enough for a row. */
export function servicesLine(job: Pick<BoardJob, 'jobServices'>, max = 2): string {
  const names = job.jobServices.map((l) => l.service.name).filter((n) => n !== 'Visit charge');
  if (names.length === 0) return 'No services';
  if (names.length <= max) return names.join(' + ');
  return `${names.slice(0, max - 1).join(' + ')} + ${names.length - max + 1} more`;
}

/** The number on the plate, or null for a walk-in (stored as `WALK-IN-<timestamp>`: never show that). */
export function plateOf(job: Pick<BoardJob, 'vehicle'>): string | null {
  return isWalkIn(job.vehicle) ? null : job.vehicle.registrationNumber;
}

/** The plate as words, for the top of a sheet. */
export const plateLine = (job: Pick<BoardJob, 'vehicle'>): string => plateOf(job) ?? 'Walk-in';

/** Their name, or their number when no name was given. */
export function customerLine(job: Pick<BoardJob, 'customer'>): string {
  const name = job.customer.name?.trim();
  return (name && name !== NO_NAME ? name : job.customer.phone) || 'Customer';
}

export function firstName(name: string | null | undefined): string {
  return name?.trim().split(/\s+/)[0] ?? '';
}

/** "Ravi", "Ravi + Anil", "Ravi + 2" — who's washing, short enough for a board row. */
export function washerNames(job: Pick<BoardJob, 'washers'>): string | null {
  const names = (job.washers ?? []).map((w) => firstName(w.user.name));
  if (names.length === 0) return null;
  if (names.length <= 2) return names.join(' + ');
  return `${names[0]} + ${names.length - 1}`;
}

export function formatTime(input: string | Date): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  return date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

/** IST midnight (same clock as the API board / reports), not the phone's local timezone. */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function startOfIstDay(reference = new Date()): Date {
  const ist = new Date(reference.getTime() + IST_OFFSET_MS);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - IST_OFFSET_MS);
}

/** True when `input` falls on today's IST calendar day. */
export function isToday(input: string | Date): boolean {
  const date = typeof input === 'string' ? new Date(input) : input;
  return date.getTime() >= startOfIstDay().getTime();
}

/** Day a paid job counts on the board / reports: payment time, else open time. */
export function activityAt(job: Pick<BoardJob, 'createdAt' | 'completedAt' | 'status'>): string {
  if (job.status === 'paid' && job.completedAt) return job.completedAt;
  return job.createdAt;
}

export function actionLabel(status: JobStatus): string | null {
  if (status === 'waiting') return 'Start wash';
  if (status === 'washing') return 'Mark ready';
  if (status === 'ready') return 'Mark paid';
  return null;
}
