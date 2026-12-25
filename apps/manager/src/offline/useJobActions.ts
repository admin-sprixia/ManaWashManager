import { useCallback } from 'react';
import type { PaymentChoice } from '../components/PaymentSheet';
import { showToast } from '@mana/ui';
import { useSync, type SubmitResult } from './SyncProvider';

/** Cars come one after another: the counter never waits for the server on these. */
const INSTANT = { instant: true };

/**
 * Job Board and Job Detail change jobs through here, so both get the same offline behaviour:
 * shown at once and sent behind the scenes; with no signal, a clear "saved on this phone" toast.
 * Each action resolves with an error message to show, or null when it's done / queued.
 */
export function useJobActions() {
  const { submit } = useSync();

  const settle = (result: SubmitResult, offlineText: string): string | null => {
    if (result.status === 'rejected') return result.message;
    if (result.status === 'queued') showToast(offlineText, 'offline');
    return null;
  };

  const advance = useCallback(
    async (jobId: string, status: 'washing' | 'ready', washers?: { id: string; name: string }[]) =>
      settle(
        await submit({
          kind: 'job.status',
          payload: {
            jobId,
            status,
            occurredAt: new Date().toISOString(),
            ...(washers ? { washerIds: washers.map((w) => w.id) } : {}),
          },
          ...(washers ? { meta: { washers } } : {}),
        }, INSTANT),
        'Saved offline — will sync automatically',
      ),
    [submit],
  );

  const setWashers = useCallback(
    async (jobId: string, washers: { id: string; name: string }[]) =>
      settle(
        await submit({
          kind: 'job.washers',
          payload: { jobId, washerIds: washers.map((w) => w.id), occurredAt: new Date().toISOString() },
          meta: { washers },
        }, INSTANT),
        'Washers saved offline — will sync automatically',
      ),
    [submit],
  );

  const setSellers = useCallback(
    async (jobId: string, sellers: { id: string; name: string }[]) =>
      settle(
        await submit({
          kind: 'job.sellers',
          payload: { jobId, sellerIds: sellers.map((s) => s.id), occurredAt: new Date().toISOString() },
          meta: { sellers },
        }, INSTANT),
        'Saved offline — will sync automatically',
      ),
    [submit],
  );

  const pay = useCallback(
    async (jobId: string, choice: PaymentChoice) => {
      const result = await submit({
        kind: 'job.pay',
        payload: {
          jobId,
          paymentMethod: choice.method,
          cashAmount: choice.cashAmount ?? null,
          cashReceived: choice.cashReceived ?? null,
          occurredAt: new Date().toISOString(),
        },
      }, INSTANT);
      return settle(result, 'Payment saved offline — will sync automatically');
    },
    [submit],
  );

  const voidJob = useCallback(
    async (jobId: string, reason: string) =>
      settle(
        await submit({ kind: 'job.void', payload: { jobId, reason, occurredAt: new Date().toISOString() } }),
        'Void saved offline — will sync automatically',
      ),
    [submit],
  );

  return { advance, setWashers, setSellers, pay, voidJob };
}
