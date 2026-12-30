import { useEffect, useState } from 'react';
import type { InferResponseType } from 'hono/client';
import { api, apiErrorMessage } from '../../api/client';
import { NetworkError } from '../../api/network';
import { useAuth } from '../../api/auth';
import { CacheKeys, readCache, writeCache } from '../../offline/cache';

const cards = api['member-cards'];
export type CardView = InferResponseType<(typeof cards)[':id']['$get'], 200>['card'];
export type CardHit = InferResponseType<typeof cards.search.$get, 200>['cards'][number];
export type CardOffer = InferResponseType<typeof cards.offers.$get, 200>['offers'][number];
export type FounderOffers = NonNullable<InferResponseType<typeof cards.offers.$get, 200>['founder']>;
export type CardBuyerView = NonNullable<InferResponseType<typeof cards.buyer.$get, 200>['buyer']>;
export type SaleQuote = InferResponseType<(typeof cards)[':id']['quote']['$post'], 200>;
export type CarQuote = InferResponseType<(typeof cards)[':id']['cars']['quote']['$post'], 200>;
export type CardReport = InferResponseType<typeof cards.report.$get, 200>;

/** A car picked for a card. */
export interface PickedCar {
  registrationNumber: string;
  vehicleTypeId: string;
  vehicleName: string;
  make?: string;
  model?: string;
  /** We had its size wrong, and this is the right one. */
  fixSize?: boolean;
  /** Saved under someone else, and bought by this customer. */
  bought?: boolean;
}
/** Just what the API takes for a car. */
export const carJson = ({ registrationNumber, vehicleTypeId, make, model, fixSize, bought }: PickedCar) => ({
  registrationNumber,
  vehicleTypeId,
  ...(make && model ? { make, model } : {}),
  ...(fixSize ? { fixSize } : {}),
  ...(bought ? { bought } : {}),
});

/** Runs one card request: its body, or the words to show when it can't be done. */
export async function cardCall<T>(
  request: () => Promise<{ ok: boolean; json(): Promise<unknown> }>,
  fallback: string,
): Promise<{ ok: true; body: T } | { ok: false; message: string; code?: string; /** It may work if simply tried again. */ retry: boolean }> {
  try {
    const res = await request();
    if (!res.ok) {
      const answer = res as unknown as Response;
      const said = (await answer.clone().json().catch(() => null)) as { error?: string } | null;
      return { ok: false, message: await apiErrorMessage(answer, fallback), code: said?.error, retry: answer.status >= 500 };
    }
    return { ok: true, body: (await res.json()) as T };
  } catch (e) {
    return { ok: false, message: e instanceof NetworkError ? 'Cards need internet. Check the connection and try again.' : fallback, retry: true };
  }
}

interface Offers {
  shopId: string;
  offers: CardOffer[];
  /** The founder cards and how many are left; null where there are none (missing in an older saved copy). */
  founder?: FounderOffers | null;
}
let memory: Offers | null = null;
const NONE: Offers = { shopId: '', offers: [], founder: null };

/** The cards this branch sells: the saved copy at once, then the server's. */
function useOffers(): Offers {
  const { user } = useAuth();
  const shopId = user?.shopId ?? '';
  const [offers, setOffers] = useState<Offers>(() => (memory?.shopId === shopId ? memory : NONE));
  useEffect(() => {
    if (!shopId) return;
    let alive = true;
    void (async () => {
      if (memory?.shopId !== shopId) {
        const saved = await readCache<Offers>(CacheKeys.cardOffers);
        if (saved?.shopId === shopId) memory = saved;
        if (alive) setOffers(saved?.shopId === shopId ? saved : NONE);
      }
      const fresh = await cardCall<Omit<Offers, 'shopId'>>(() => cards.offers.$get(), '');
      if (!fresh.ok) return;
      memory = { shopId, offers: fresh.body.offers, founder: fresh.body.founder };
      void writeCache(CacheKeys.cardOffers, memory);
      if (alive) setOffers(memory);
    })();
    return () => {
      alive = false;
    };
  }, [shopId]);
  return offers;
}

/** The four cards. Empty = none here. */
export const useCardOffers = (): CardOffer[] => useOffers().offers;
/** The four cards, and the founder ones. */
export function useAllOffers(): { offers: CardOffer[]; founder: FounderOffers | null } {
  const { offers, founder } = useOffers();
  return { offers, founder: founder ?? null };
}
