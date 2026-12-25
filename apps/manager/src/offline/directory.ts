import { api, apiErrorMessage } from '../api/client';
import { CacheKeys, readCache, readChunkedCache, removeCache, writeChunkedCache } from './cache';
import type { RewardCard } from './types';

/** One vehicle + its owner, as New Wash suggests them. Mirrors the API's DirectoryEntry. */
export interface DirectoryEntry {
  vehicleId: string;
  registrationNumber: string;
  vehicleTypeId: string;
  /** Company and model, when known. Missing in older saved copies. */
  make?: string | null;
  model?: string | null;
  customerId: string;
  customerName: string;
  /** Null when the customer didn't give a number. */
  customerPhone: string | null;
  visitCount: number;
  lastVisit: string | null;
  lastServices: { serviceId: string; quantity: number }[];
  /** Stamp cards with stamps or a free wash on them. Missing in older saved copies. */
  rewardCards?: RewardCard[];
  /** Welcome-gift items still owed to this vehicle. */
  giftsOwed?: number;
  updatedAt: string;
  /** Written on this phone by a wash that hasn't been confirmed by a server sync yet. */
  local?: boolean;
}

export interface DirectorySnapshot {
  /** Keyed by registration number — the one thing that never changes for a vehicle. */
  entries: Record<string, DirectoryEntry>;
  cursor: string | null;
  lastSyncAt: number | null;
  lastFullSyncAt: number | null;
}

export const EMPTY_DIRECTORY: DirectorySnapshot = {
  entries: {},
  cursor: null,
  lastSyncAt: null,
  lastFullSyncAt: null,
};

const PAGE_SIZE = 80;
/** Safety stop so a server bug can never page forever (200 × 250 = 50k vehicles). */
const MAX_PAGES = 250;
/**
 * Each incremental pull re-reads a short window before the cursor. A write stamped just
 * before a page was read but committed just after would otherwise be skipped for good.
 */
const CURSOR_OVERLAP_MS = 2 * 60_000;
/** A full re-download catches anything incremental sync can't see (e.g. a database reset). */
export const FULL_SYNC_EVERY_MS = 24 * 60 * 60_000;

interface DirectoryPage {
  entries: DirectoryEntry[];
  nextCursor: string | null;
  hasMore: boolean;
  /** Vehicles on the server's list; missing from an older server. */
  total?: number;
}

type DirectoryMeta = Omit<DirectorySnapshot, 'entries'>;

export async function loadDirectory(): Promise<DirectorySnapshot> {
  const chunked = await readChunkedCache<DirectoryMeta, DirectoryEntry>(CacheKeys.directory);
  if (chunked) {
    const entries: Record<string, DirectoryEntry> = {};
    for (const e of chunked.list) entries[e.registrationNumber] = e;
    return {
      entries,
      cursor: chunked.meta.cursor,
      lastSyncAt: chunked.meta.lastSyncAt,
      lastFullSyncAt: chunked.meta.lastFullSyncAt,
    };
  }
  // A copy saved by an older build in one value: move it over.
  const legacy = await readCache<DirectorySnapshot>(CacheKeys.directoryV1);
  if (legacy) {
    await saveDirectory(legacy);
    await removeCache(CacheKeys.directoryV1);
    return legacy;
  }
  return EMPTY_DIRECTORY;
}

export async function saveDirectory(snapshot: DirectorySnapshot): Promise<void> {
  const { entries, ...meta } = snapshot;
  await writeChunkedCache<DirectoryMeta, DirectoryEntry>(CacheKeys.directory, meta, Object.values(entries));
}

function rewind(cursor: string): string {
  const [iso] = cursor.split('|');
  const t = new Date(iso ?? '').getTime();
  return Number.isNaN(t) ? '' : `${new Date(t - CURSOR_OVERLAP_MS).toISOString()}|`;
}

async function fetchPage(cursor: string | null): Promise<DirectoryPage> {
  const res = await api.customers.directory.$get({
    query: { limit: String(PAGE_SIZE), ...(cursor ? { cursor } : {}) },
  });
  if (!res.ok) throw new Error(await apiErrorMessage(res));
  return (await res.json()) as DirectoryPage;
}

/**
 * Brings the snapshot up to date with the server. Full download when there's no cursor or the
 * last full one is a day old; otherwise only rows changed since the cursor. Throws on network
 * failure so the caller can keep the snapshot it had.
 */
export async function syncDirectory(
  current: DirectorySnapshot,
  now = Date.now(),
): Promise<DirectorySnapshot> {
  const full =
    !current.cursor || !current.lastFullSyncAt || now - current.lastFullSyncAt > FULL_SYNC_EVERY_MS;

  const fresh: Record<string, DirectoryEntry> = full ? {} : { ...current.entries };
  let cursor: string | null = full ? null : rewind(current.cursor!) || null;
  let lastCursor = current.cursor;
  let total: number | undefined;
  // Which number each saved vehicle is under, so one whose number was corrected leaves its old one.
  const plateOf = new Map(Object.values(fresh).map((e) => [e.vehicleId, e.registrationNumber]));

  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await fetchPage(cursor);
    total = body.total;
    for (const entry of body.entries) {
      const before = plateOf.get(entry.vehicleId);
      if (before && before !== entry.registrationNumber && fresh[before]?.vehicleId === entry.vehicleId) delete fresh[before];
      plateOf.set(entry.vehicleId, entry.registrationNumber);
      fresh[entry.registrationNumber] = entry;
    }
    if (body.nextCursor) lastCursor = body.nextCursor;
    if (!body.hasMore || !body.nextCursor) break;
    cursor = body.nextCursor;
  }

  // A vehicle deleted on the server can't show up as "changed": the counts differ instead, and the
  // list is downloaded afresh.
  if (!full && total != null && Object.values(fresh).filter((e) => !e.local).length > total) {
    return syncDirectory({ ...current, entries: fresh, cursor: null }, now);
  }

  // A wash saved offline isn't on the server yet — keep its row until the server's copy arrives.
  if (full) {
    for (const entry of Object.values(current.entries)) {
      if (entry.local && !fresh[entry.registrationNumber]) fresh[entry.registrationNumber] = entry;
    }
  }

  return {
    entries: fresh,
    cursor: lastCursor,
    lastSyncAt: now,
    lastFullSyncAt: full ? now : current.lastFullSyncAt,
  };
}

export interface LocalVisit {
  registrationNumber: string;
  vehicleTypeId: string;
  make?: string;
  model?: string;
  customerName: string;
  /** Null when the customer didn't give a number. */
  customerPhone: string | null;
  services: { serviceId: string; quantity: number }[];
  /** Set when the operator said a known vehicle's owner simply changed numbers. */
  samePersonAs?: DirectoryEntry | null;
  at: string;
}

/**
 * Applies a just-started wash to the snapshot, the same way the server will, so the customer
 * is recognised on this phone straight away — even while the wash is still queued offline.
 */
export function applyLocalVisit(snapshot: DirectorySnapshot, visit: LocalVisit): DirectorySnapshot {
  const entries = { ...snapshot.entries };
  const all = Object.values(entries);

  if (visit.samePersonAs) {
    const ownerId = visit.samePersonAs.customerId;
    for (const e of all) {
      if (e.customerId === ownerId)
        entries[e.registrationNumber] = { ...e, customerPhone: visit.customerPhone };
    }
  }

  // The same customer: by number, or with no number (as on the server) the plate's own customer.
  const sibling = visit.customerPhone
    ? Object.values(entries).find((e) => e.customerPhone === visit.customerPhone)
    : entries[visit.registrationNumber];
  const customerId = sibling?.customerId ?? `local:${visit.customerPhone ?? visit.registrationNumber}`;
  const visitCount = (sibling?.visitCount ?? 0) + 1;

  for (const e of Object.values(entries)) {
    if (e.customerId === customerId) {
      entries[e.registrationNumber] = {
        ...e,
        customerName: visit.customerName,
        visitCount,
        lastVisit: visit.at,
      };
    }
  }

  const existing = entries[visit.registrationNumber];
  entries[visit.registrationNumber] = {
    vehicleId: existing?.vehicleId ?? `local:${visit.registrationNumber}`,
    registrationNumber: visit.registrationNumber,
    vehicleTypeId: visit.vehicleTypeId,
    make: visit.make ?? existing?.make ?? null,
    model: visit.make ? (visit.model ?? null) : (existing?.model ?? null),
    customerId,
    customerName: visit.customerName,
    // No number given keeps the one a known vehicle's customer already has (the server does too).
    customerPhone: visit.customerPhone ?? existing?.customerPhone ?? null,
    visitCount,
    lastVisit: visit.at,
    lastServices: visit.services,
    // Stamps land when the wash is paid; the server's copy brings the new card.
    rewardCards: existing?.rewardCards,
    giftsOwed: existing?.giftsOwed,
    updatedAt: visit.at,
    local: true,
  };

  return { ...snapshot, entries };
}
