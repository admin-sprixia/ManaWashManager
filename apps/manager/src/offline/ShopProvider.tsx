import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import {
  roundStock,
  stockLevel,
  toStockQuantity,
  type StockLevel,
  type StockUnit,
  type UserRole,
} from '@mana/domain';
import { useAuth } from '../api/auth';
import { api } from '../api/client';
import { setShopName } from '../config/shop';
import { flushErrors } from '../utils/errorReporter';
import { useSync } from './SyncProvider';
import { CacheKeys, readCache, writeCache } from './cache';
import type { OutboxItem } from './types';

export interface RosterMember {
  id: string;
  name: string;
  role: string;
}

export interface ShopInfo {
  name: string;
  city: string | null;
  /** The branch's 6-digit ID, shown in its details so HQ and support can name it. */
  code: string;
  /** Paused by Mana Wash HQ: no new washes; today's open ones can still be finished and paid. */
  status?: 'active' | 'paused';
  statusReason?: string | null;
}

/** One of the branches this person works at (owners, managers and staff alike). */
export interface MyShop {
  shopId: string;
  name: string;
  city: string | null;
  code: string;
  role?: UserRole;
  status?: 'active' | 'paused';
  current: boolean;
}

interface ShopSnapshot {
  info: ShopInfo | null;
  googleReviewUrl: string | null;
  /** Shown as a QR code when a customer pays by UPI; cached so it works offline. */
  upiId?: string | null;
  roster: RosterMember[];
  myShops: MyShop[];
}

const EMPTY: ShopSnapshot = {
  info: null,
  googleReviewUrl: null,
  upiId: null,
  roster: [],
  myShops: [],
};

export interface StockItemView {
  id: string;
  name: string;
  unit: StockUnit;
  balance: number;
  lowAt: number | null;
  level: StockLevel;
  usedWeek: number;
  /** Customers waiting for this item as a welcome gift, and how much they need in all. */
  giftsOwed: number;
  giftsOwedQuantity: number;
  /** Sold at the counter; prices in paise (null = not set). costPrice is sent to the owner only. */
  forSale: boolean;
  salePrice: number | null;
  costPrice: number | null;
  /** Add-ons that take this item when their wash is paid, and how much one wash takes (item's unit). */
  addonUses: { serviceId: string; name: string; quantity: number }[];
  /** Set on the phone when a use / count on this item hasn't synced yet. */
  pending?: boolean;
}

export interface RewardRuleView {
  serviceId: string;
  serviceName: string;
  every: number;
  /** Set: this service fills that service's card, `stamps` a wash. Null/absent: a card of its own. */
  cardServiceId?: string | null;
  stamps?: number;
  /** On a card: welcome stamps on a car's first wash, and when it started counting. */
  bonusStamps?: number;
  startsAt?: string | null;
}

export interface GiftItemView {
  stockItemId: string;
  name: string;
  unit: StockUnit;
  quantity: number;
  balance: number;
}

/** The shop's stamp cards and welcome gift, cached so New Wash knows them offline. */
export interface RewardSettings {
  rules: RewardRuleView[];
  gift: GiftItemView[];
  giftsOwed: number;
}

/** Server balances with this phone's unsynced stock entries applied on top. */
function withPendingMoves(items: StockItemView[], outbox: OutboxItem[]): StockItemView[] {
  const moves = outbox.flatMap((i) =>
    i.op.kind === 'stock.move' && i.state === 'pending' ? [i.op.payload] : [],
  );
  // Pieces sold on this phone that haven't synced: off the shelf already.
  const sold = new Map<string, number>();
  for (const i of outbox) {
    if (i.op.kind !== 'product.sale' || i.state !== 'pending') continue;
    for (const l of i.op.payload.lines) sold.set(l.itemId, (sold.get(l.itemId) ?? 0) + l.quantity);
  }
  if (moves.length === 0 && sold.size === 0) return items;
  return items.map((item) => {
    const mine = moves.filter((m) => m.itemId === item.id);
    const soldHere = sold.get(item.id) ?? 0;
    if (mine.length === 0 && soldHere === 0) return item;
    let balance = item.balance;
    let usedWeek = item.usedWeek;
    if (soldHere > 0) {
      balance = Math.max(0, balance - soldHere);
      usedWeek += soldHere;
    }
    for (const m of mine) {
      const q = toStockQuantity(m.quantity, m.unit, item.unit);
      if (q == null) continue;
      if (m.kind === 'use') {
        // Same as the server: use never takes the books below zero.
        balance = Math.max(0, balance - q);
        usedWeek += q;
      } else if (m.kind === 'in') balance += q;
      else balance = q;
    }
    balance = roundStock(balance);
    return {
      ...item,
      balance,
      usedWeek: roundStock(usedWeek),
      level: stockLevel(balance, item.lowAt),
      pending: true,
    };
  });
}

interface ShopContextValue extends ShopSnapshot {
  refresh: () => Promise<void>;
  /** Applies a saved change immediately instead of waiting for the next pull. */
  setGoogleReviewUrl: (url: string | null) => void;
  setUpiId: (upiId: string | null) => void;
  /** Owner only: errors logged since the error log was last opened. */
  unseenErrors: number;
  markErrorsSeen: () => void;
  /** Inventory, cached for offline, with unsynced entries from this phone applied. */
  stock: StockItemView[];
  /** The branch's add-ons, for linking them to stock (read with the stock, online only). */
  stockAddons: { id: string; name: string }[];
  /** Items at or under their alert level, or out. */
  lowStock: number;
  refreshStock: () => Promise<void>;
  /** Stamp cards and welcome gift; null until first read. */
  rewards: RewardSettings | null;
  /** True when a stamp card or welcome gift is set up. */
  rewardsOn: boolean;
  refreshRewards: () => Promise<void>;
  /** Applies a saved change immediately instead of waiting for the next pull. */
  setRewards: (next: RewardSettings) => void;
}

const ShopContext = createContext<ShopContextValue | null>(null);

/**
 * Small, rarely-changing shop data every phone needs offline: the shop's name and ID, the review
 * link that goes in thank-you messages, and who's on the team (for picking washers). For the
 * owner, also the new-error count, re-read on reconnect and whenever the app comes to the
 * foreground.
 */
export function ShopProvider({ children }: { children: React.ReactNode }) {
  const { user, isOwner, hqOnly } = useAuth();
  const { online, shopItems: outbox, version } = useSync();
  const [snapshot, setSnapshot] = useState<ShopSnapshot>(EMPTY);
  const [unseenErrors, setUnseenErrors] = useState(0);
  const [serverStock, setServerStock] = useState<StockItemView[]>([]);
  const [stockAddons, setStockAddons] = useState<{ id: string; name: string }[]>([]);
  const [rewards, setRewardsState] = useState<RewardSettings | null>(null);
  const userId = user?.id ?? null;

  useEffect(() => {
    void readCache<Partial<ShopSnapshot>>(CacheKeys.shop).then((saved) => {
      setSnapshot(saved ? { ...EMPTY, ...saved } : EMPTY);
    });
    void readCache<StockItemView[]>(CacheKeys.stock).then((saved) =>
      setServerStock(
        (saved ?? []).map((s) => ({
          ...s,
          giftsOwed: s.giftsOwed ?? 0,
          giftsOwedQuantity: s.giftsOwedQuantity ?? 0,
          addonUses: s.addonUses ?? [],
          // Cached by builds before products were sold.
          forSale: s.forSale ?? false,
          salePrice: s.salePrice ?? null,
          costPrice: s.costPrice ?? null,
        })),
      ),
    );
    void readCache<RewardSettings>(CacheKeys.rewards).then((saved) => setRewardsState(saved));
  }, [userId]);

  const setRewards = useCallback((next: RewardSettings | null) => {
    setRewardsState(next);
    void writeCache(CacheKeys.rewards, next);
  }, []);

  const refreshRewards = useCallback(async () => {
    if (!userId || hqOnly) return;
    try {
      const res = await api.rewards.settings.$get();
      if (!res.ok) return;
      const body = await res.json();
      setRewards({
        rules: body.rules.map((r) => ({ serviceId: r.serviceId, serviceName: r.serviceName, every: r.every })),
        gift: body.gift.map((g) => ({
          stockItemId: g.stockItemId,
          name: g.name,
          unit: g.unit,
          quantity: g.quantity,
          balance: g.balance,
        })),
        giftsOwed: body.giftsOwed,
      });
    } catch {
      // Offline: keep the cached copy.
    }
  }, [userId, hqOnly, setRewards]);

  const refreshStock = useCallback(async () => {
    if (!userId || hqOnly) return;
    try {
      const res = await api.stock.$get();
      if (!res.ok) return;
      const body = await res.json();
      const next = body.items.map((i) => ({
        id: i.id,
        name: i.name,
        unit: i.unit as StockUnit,
        balance: i.balance,
        lowAt: i.lowAt,
        level: i.level,
        usedWeek: i.usedWeek,
        giftsOwed: i.giftsOwed,
        giftsOwedQuantity: i.giftsOwedQuantity,
        forSale: i.forSale,
        salePrice: i.salePrice,
        costPrice: i.costPrice,
        addonUses: i.addonUses ?? [],
      }));
      setServerStock(next);
      setStockAddons(body.addons ?? []);
      void writeCache(CacheKeys.stock, next);
    } catch {
      // Offline: keep the cached list.
    }
  }, [userId, hqOnly]);

  // A synced stock entry or expense changes balances; a synced payment can hand over a gift.
  useEffect(() => {
    if (!online) return;
    void refreshStock();
    void refreshRewards();
  }, [online, version, refreshStock, refreshRewards]);

  const commit = useCallback((next: ShopSnapshot) => {
    setSnapshot(next);
    void writeCache(CacheKeys.shop, next);
  }, []);

  const refresh = useCallback(async () => {
    if (!userId) return;
    void flushErrors();
    // The HQ home is no branch: only its name and the person's other places.
    if (hqOnly) {
      try {
        const [infoRes, shopsRes] = await Promise.all([api.shop.info.$get(), api.auth.shops.$get()]);
        if (!infoRes.ok) return;
        const info = await infoRes.json();
        const shops = shopsRes.ok ? await shopsRes.json() : null;
        commit({
          ...EMPTY,
          info:
            'code' in info
              ? { name: info.name, city: info.city, code: info.code, status: info.status, statusReason: info.statusReason }
              : null,
          myShops: shops?.shops ?? [],
        });
      } catch {
        // Offline: keep the cached copy.
      }
      return;
    }
    if (isOwner) {
      api.shop.errors.unseen
        .$get()
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => {
          if (body) setUnseenErrors(body.count);
        })
        .catch(() => undefined);
    } else {
      setUnseenErrors(0);
    }
    try {
      const [infoRes, settingsRes, rosterRes, shopsRes] = await Promise.all([
        api.shop.info.$get(),
        api.shop.settings.$get(),
        api.shop.roster.$get(),
        api.auth.shops.$get(),
      ]);
      if (!infoRes.ok || !settingsRes.ok || !rosterRes.ok) return;
      const [info, settings, roster, shops] = await Promise.all([
        infoRes.json(),
        settingsRes.json(),
        rosterRes.json(),
        shopsRes?.ok ? shopsRes.json() : null,
      ]);
      commit({
        info:
          'code' in info
            ? { name: info.name, city: info.city, code: info.code, status: info.status, statusReason: info.statusReason }
            : null,
        googleReviewUrl: settings.googleReviewUrl ?? null,
        upiId: settings.upiId ?? null,
        roster,
        myShops: shops?.shops ?? [],
      });
    } catch {
      // Offline: keep the cached copy.
    }
  }, [userId, isOwner, hqOnly, commit]);

  const markErrorsSeen = useCallback(() => {
    setUnseenErrors(0);
    api.shop.errors.seen.$post().catch(() => undefined);
  }, []);

  useEffect(() => {
    if (online) void refresh();
  }, [online, refresh]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void refresh();
      void refreshRewards();
    });
    return () => sub.remove();
  }, [refresh, refreshRewards]);

  const shopName = snapshot.info?.name ?? null;
  useEffect(() => {
    setShopName(shopName);
  }, [shopName]);

  const setGoogleReviewUrl = useCallback(
    (url: string | null) => commit({ ...snapshot, googleReviewUrl: url }),
    [snapshot, commit],
  );
  const setUpiId = useCallback(
    (upiId: string | null) => commit({ ...snapshot, upiId }),
    [snapshot, commit],
  );

  const stock = useMemo(() => withPendingMoves(serverStock, outbox), [serverStock, outbox]);
  const lowStock = useMemo(() => stock.filter((s) => s.level !== 'ok').length, [stock]);
  const rewardsOn = Boolean(rewards && (rewards.rules.length > 0 || rewards.gift.length > 0));

  const value = useMemo(
    () => ({
      ...snapshot,
      refresh,
      setGoogleReviewUrl,
      setUpiId,
      unseenErrors,
      markErrorsSeen,
      stock,
      stockAddons,
      lowStock,
      refreshStock,
      rewards,
      rewardsOn,
      refreshRewards,
      setRewards,
    }),
    [
      snapshot,
      refresh,
      setGoogleReviewUrl,
      setUpiId,
      unseenErrors,
      markErrorsSeen,
      stock,
      stockAddons,
      lowStock,
      refreshStock,
      rewards,
      rewardsOn,
      refreshRewards,
      setRewards,
    ],
  );

  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop(): ShopContextValue {
  const ctx = useContext(ShopContext);
  if (!ctx) throw new Error('useShop must be used inside ShopProvider');
  return ctx;
}
