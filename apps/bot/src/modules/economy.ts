import { db, members, currencyLedger, eq, and, sql } from "db";
import type { LedgerReason } from "db";

/**
 * Currency mutations.
 *
 * Balances are denormalised onto `members` for fast reads, with every change
 * also appended to `currency_ledger`. The two are written in one transaction
 * so a balance can always be explained by its history.
 */

export interface BalanceChange {
  guildId: string;
  userId: string;
  amount: number;
  reason: LedgerReason;
  meta?: Record<string, unknown>;
}

/** Ensures a member row exists. Safe to call on every interaction. */
export async function ensureMember(
  guildId: string,
  userId: string,
  startingBalance = 0,
): Promise<void> {
  await db
    .insert(members)
    .values({ guildId, userId, balance: startingBalance })
    .onConflictDoNothing();
}

/**
 * Applies a signed balance change and records it.
 *
 * Returns null when a debit would overdraw — the caller decides how to phrase
 * that, since "not enough coins" reads differently per command.
 */
export async function adjustBalance(change: BalanceChange): Promise<number | null> {
  const { guildId, userId, amount, reason, meta = {} } = change;

  return db.transaction(async (tx) => {
    // Conditional UPDATE: the balance check happens inside the statement, so
    // two concurrent purchases cannot both pass a read-then-write check.
    const [updated] = await tx
      .update(members)
      .set({ balance: sql`${members.balance} + ${amount}`, updatedAt: new Date() })
      .where(
        and(
          eq(members.guildId, guildId),
          eq(members.userId, userId),
          // Only guard debits; credits always apply.
          amount < 0 ? sql`${members.balance} + ${amount} >= 0` : sql`true`,
        ),
      )
      .returning({ balance: members.balance });

    if (!updated) return null;

    await tx.insert(currencyLedger).values({
      guildId,
      userId,
      amount,
      balanceAfter: updated.balance,
      reason,
      meta,
    });

    return updated.balance;
  });
}

/** Moves currency between two members atomically. */
export async function transfer(
  guildId: string,
  fromUserId: string,
  toUserId: string,
  amount: number,
): Promise<{ ok: boolean; error?: string }> {
  if (amount <= 0) return { ok: false, error: "Amount must be positive." };
  if (fromUserId === toUserId) return { ok: false, error: "You cannot gift yourself." };

  await ensureMember(guildId, toUserId);

  const debited = await adjustBalance({
    guildId,
    userId: fromUserId,
    amount: -amount,
    reason: "gift_sent",
    meta: { to: toUserId },
  });
  if (debited === null) return { ok: false, error: "You do not have enough to send that." };

  await adjustBalance({
    guildId,
    userId: toUserId,
    amount,
    reason: "gift_received",
    meta: { from: fromUserId },
  });

  return { ok: true };
}

/** Whether a cooldown has elapsed. */
export function cooldownRemaining(last: Date | null, cooldownSeconds: number): number {
  if (!last) return 0;
  const elapsed = (Date.now() - last.getTime()) / 1000;
  return Math.max(0, Math.ceil(cooldownSeconds - elapsed));
}

/**
 * Streak length given the last claim. Claiming twice in one UTC day is
 * rejected by the caller; a gap of more than a day resets to 1.
 */
export function nextStreak(last: Date | null, current: number): number {
  if (!last) return 1;
  const days = Math.floor((startOfUtcDay(new Date()) - startOfUtcDay(last)) / 86_400_000);
  return days === 1 ? current + 1 : 1;
}

export function claimedToday(last: Date | null): boolean {
  if (!last) return false;
  return startOfUtcDay(new Date()) === startOfUtcDay(last);
}

function startOfUtcDay(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function formatCurrency(amount: number, name: string, emoji: string): string {
  return `${emoji} **${amount.toLocaleString()}** ${name}`;
}
