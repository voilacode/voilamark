/**
 * Usage limits, budgets and billing.
 *
 * One UsageLedger row per *logical operation* (e.g. "image variation 2 of generation X").
 *  - reserve(): checks the provider is approved, the global and customer budgets and the customer's
 *    monthly limit, then inserts a RESERVED row holding an estimate. A per-customer advisory lock
 *    serialises concurrent reservations so parallel jobs cannot overspend.
 *  - recordCall(): adds the *measured* cost of one provider call (from that call's own usage figures)
 *    with an atomic increment. Parallel calls never share a counter, so nothing is double-counted.
 *  - settle()/release(): finalise or drop the reservation.
 *  - Credits are charged once per operation; a retried job reuses the same idempotency key.
 */
import { db, monthWindow, error } from './core.js';
import { getSetting } from './settings.js';

export type UsageKind = 'AI_TEXT' | 'AI_IMAGE' | 'AI_AUDIO' | 'SEARCH' | 'EMAIL' | 'VIDEO_RENDER';

export class BudgetError extends Error {
  constructor(message: string) { super(message); this.name = 'BudgetError'; }
}

const CUSTOMER_LIMIT_FIELD: Partial<Record<UsageKind, 'monthlySearchLimit' | 'monthlyEmailLimit'>> = {
  SEARCH: 'monthlySearchLimit',
  EMAIL: 'monthlyEmailLimit',
};

export async function monthSpend(customerId?: string) {
  const d = await db();
  const { start, end } = monthWindow();
  const rows = await d.usageLedger.groupBy({
    by: ['status'],
    where: { createdAt: { gte: start, lt: end }, ...(customerId ? { customerId } : {}), status: { in: ['RESERVED', 'SETTLED'] } },
    _sum: { costMicroUsd: true, estMicroUsd: true, credits: true },
  });
  let micro = 0; let credits = 0;
  for (const r of rows) {
    micro += r.status === 'RESERVED' ? Math.max(r._sum.estMicroUsd ?? 0, r._sum.costMicroUsd ?? 0) : r._sum.costMicroUsd ?? 0;
    credits += r._sum.credits ?? 0;
  }
  return { micro, credits };
}

export async function reserve(o: {
  customerId: string; kind: UsageKind; provider: string; model?: string | null;
  estMicroUsd: number; credits: number; idempotencyKey: string; units?: number;
  refType?: string; refId?: string; createdById?: string | null;
}) {
  const d = await db();
  const existing = await d.usageLedger.findUnique({ where: { idempotencyKey: o.idempotencyKey } });
  if (existing && existing.status !== 'RELEASED') return existing; // retry of the same operation: no second charge

  const providers = await getSetting('providers');
  const p = (providers as any)[o.provider];
  const paid = o.provider !== 'smtp' && o.provider !== 'ffmpeg';
  if (paid && (!p || !p.enabled)) throw new BudgetError(`${o.provider} is not approved for use. A Super Admin can enable it with a monthly budget in Settings → Integrations.`);

  return d.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usage:' + o.customerId}))`;
    const customer = await tx.customer.findUnique({ where: { id: o.customerId } });
    if (!customer) throw error.notFound('Customer not found');
    const { start, end } = monthWindow();

    if (paid) {
      const globalBudget = Math.round(Number(p.monthlyBudgetUsd || 0) * 1e6);
      const agg = await tx.usageLedger.aggregate({ where: { provider: o.provider, createdAt: { gte: start, lt: end }, status: { in: ['RESERVED', 'SETTLED'] } }, _sum: { costMicroUsd: true, estMicroUsd: true } });
      const used = Math.max(agg._sum.costMicroUsd ?? 0, 0) + (agg._sum.estMicroUsd ?? 0);
      if (globalBudget <= 0 || used + o.estMicroUsd > globalBudget) throw new BudgetError(`The monthly ${o.provider} budget is used up or not set.`);

      if (o.kind.startsWith('AI_')) {
        const cap = customer.monthlyAiBudgetUsd * 1e6;
        const c = await tx.usageLedger.aggregate({ where: { customerId: o.customerId, kind: { startsWith: 'AI_' }, createdAt: { gte: start, lt: end }, status: { in: ['RESERVED', 'SETTLED'] } }, _sum: { costMicroUsd: true, estMicroUsd: true } });
        const cu = (c._sum.costMicroUsd ?? 0) + (c._sum.estMicroUsd ?? 0);
        if (cap <= 0 || cu + o.estMicroUsd > cap) throw new BudgetError(`${customer.name} has reached its monthly AI budget.`);
      }
    }

    const field = CUSTOMER_LIMIT_FIELD[o.kind];
    if (field) {
      const limit = customer[field];
      const n = await tx.usageLedger.aggregate({ where: { customerId: o.customerId, kind: o.kind, createdAt: { gte: start, lt: end }, status: { in: ['RESERVED', 'SETTLED'] } }, _sum: { units: true } });
      if ((n._sum.units ?? 0) + (o.units ?? 1) > limit) throw new BudgetError(`${customer.name} has reached its monthly ${o.kind === 'SEARCH' ? 'discovery search' : 'email'} limit (${limit}).`);
    }

    if (o.credits > 0) {
      const cr = await tx.usageLedger.aggregate({ where: { customerId: o.customerId, createdAt: { gte: start, lt: end }, status: { in: ['RESERVED', 'SETTLED'] } }, _sum: { credits: true } });
      if ((cr._sum.credits ?? 0) + o.credits > customer.monthlyCredits) throw new BudgetError(`${customer.name} has used its monthly credits.`);
    }

    if (existing) {
      return tx.usageLedger.update({ where: { id: existing.id }, data: { status: 'RESERVED', estMicroUsd: o.estMicroUsd, credits: o.credits } });
    }
    return tx.usageLedger.create({
      data: {
        customerId: o.customerId, kind: o.kind, provider: o.provider, model: o.model ?? null, units: o.units ?? 1,
        estMicroUsd: o.estMicroUsd, credits: o.credits, idempotencyKey: o.idempotencyKey, refType: o.refType, refId: o.refId, createdById: o.createdById ?? null,
      },
    });
  });
}

/** Adds the measured cost of a single provider call. */
export async function recordCall(ledgerId: string, c: { costMicroUsd: number; inputTokens?: number; outputTokens?: number; model?: string }) {
  const d = await db();
  await d.usageLedger.update({
    where: { id: ledgerId },
    data: {
      costMicroUsd: { increment: Math.max(0, Math.round(c.costMicroUsd)) },
      inputTokens: c.inputTokens != null ? { increment: c.inputTokens } : undefined,
      outputTokens: c.outputTokens != null ? { increment: c.outputTokens } : undefined,
      calls: { increment: 1 },
      ...(c.model ? { model: c.model } : {}),
    },
  });
}

export async function settle(ledgerId: string) {
  const d = await db();
  await d.usageLedger.updateMany({ where: { id: ledgerId, status: 'RESERVED' }, data: { status: 'SETTLED', estMicroUsd: 0, settledAt: new Date() } });
}

/** Drop a reservation for an operation that made no billable call. Calls already made stay recorded. */
export async function release(ledgerId: string) {
  const d = await db();
  const row = await d.usageLedger.findUnique({ where: { id: ledgerId } });
  if (!row || row.status !== 'RESERVED') return;
  await d.usageLedger.update({ where: { id: ledgerId }, data: row.calls > 0 ? { status: 'SETTLED', estMicroUsd: 0, credits: 0, settledAt: new Date() } : { status: 'RELEASED', estMicroUsd: 0, credits: 0 } });
}

/** Wraps an operation: reserve → run → settle, or release on failure. */
export async function metered<T>(o: Parameters<typeof reserve>[0], run: (ledgerId: string) => Promise<T>): Promise<T> {
  const row = await reserve(o);
  if (row.status === 'SETTLED') throw new Error('ALREADY_DONE');
  try {
    const out = await run(row.id);
    await settle(row.id);
    return out;
  } catch (e) {
    await release(row.id);
    throw e;
  }
}
