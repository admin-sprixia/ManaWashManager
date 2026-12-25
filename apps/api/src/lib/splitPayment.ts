import { MAX_ROUND_OFF, type PaymentMethod } from '@mana/domain';

/**
 * The split checked against the bill: a cash part only alongside UPI or other and below the total,
 * and cash handed over never below the cash due nor more than MAX_ROUND_OFF over it.
 */
export function checkSplit(
  total: number,
  body: { paymentMethod: PaymentMethod; cashAmount?: number | null; cashReceived?: number | null },
): { cashAmount: number | null; cashReceived: number | null } | { message: string } {
  const cashAmount = body.paymentMethod === 'cash' ? null : body.cashAmount || null;
  if (cashAmount != null && cashAmount >= total) {
    return { message: 'The cash part must be less than the bill. Choose Cash for all of it.' };
  }
  const cashDue = body.paymentMethod === 'cash' ? total : (cashAmount ?? 0);
  const cashReceived = body.cashReceived ?? null;
  if (cashReceived != null) {
    if (cashDue === 0) return { message: 'No cash is due on this bill.' };
    if (cashReceived < cashDue) return { message: 'Cash received can’t be less than the cash due.' };
    if (cashReceived - cashDue > MAX_ROUND_OFF) {
      return { message: `More than ₹${MAX_ROUND_OFF / 100} over the bill: give the change back instead.` };
    }
  }
  return { cashAmount, cashReceived: cashReceived != null && cashReceived > cashDue ? cashReceived : null };
}
