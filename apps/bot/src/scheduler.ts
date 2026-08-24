import type { Client, Guild } from "discord.js";
import {
  db,
  giveaways,
  giveawayEntries,
  events,
  memberSubscriptions,
  membershipTiers,
  eq,
  and,
  lte,
  gte,
  inArray,
  sql,
} from "db";
import { logToChannel } from "./modules/moderation";

/**
 * Time-based work: ending giveaways, sending event reminders, and revoking
 * roles for lapsed memberships.
 *
 * A plain interval rather than a job queue. The work is idempotent and
 * low-volume, so a queue would be infrastructure without a payoff at this
 * stage; if a tick is missed the next one picks the same rows up.
 */
const TICK_MS = 60_000;

export function startScheduler(client: Client<true>): void {
  const tick = async () => {
    try {
      await Promise.all([
        endDueGiveaways(client),
        sendEventReminders(client),
        revokeLapsedMemberships(client),
      ]);
    } catch (error) {
      console.error("Scheduler tick failed:", error);
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), TICK_MS);
  // Never hold the process open on the scheduler alone.
  timer.unref?.();
}

/** Picks winners for giveaways whose end time has passed. */
async function endDueGiveaways(client: Client<true>): Promise<void> {
  const due = await db
    .select()
    .from(giveaways)
    .where(and(eq(giveaways.status, "running"), lte(giveaways.endsAt, new Date())))
    .limit(25);

  for (const giveaway of due) {
    const entries = await db
      .select({ userId: giveawayEntries.userId })
      .from(giveawayEntries)
      .where(eq(giveawayEntries.giveawayId, giveaway.id));

    const pool = [...new Set(entries.map((entry) => entry.userId))];
    const winners = pickWinners(pool, giveaway.winnerCount);

    await db
      .update(giveaways)
      .set({ status: "ended", endedAt: new Date(), winnerIds: winners })
      .where(eq(giveaways.id, giveaway.id));

    const channel = client.channels.cache.get(giveaway.channelId);
    if (!channel?.isTextBased() || !("send" in channel)) continue;

    await channel
      .send(
        winners.length === 0
          ? `**${giveaway.prize}** — nobody entered, so there is no winner.`
          : `**${giveaway.prize}** — congratulations ${winners.map((id) => `<@${id}>`).join(", ")}!`,
      )
      .catch(() => {});
  }
}

/**
 * Fisher-Yates over the entry pool.
 *
 * Note this is the one deliberate use of randomness in the product: a giveaway
 * draw has no loss mechanic, which is what separates it from the gambling
 * mechanics the spec rules out. The economy itself stays fully deterministic.
 */
function pickWinners(pool: string[], count: number): string[] {
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, Math.min(count, shuffled.length));
}

/** Pings RSVPs at each configured offset before an event starts. */
async function sendEventReminders(client: Client<true>): Promise<void> {
  const now = Date.now();
  const horizon = new Date(now + 24 * 3_600_000);

  const upcoming = await db
    .select()
    .from(events)
    .where(
      and(
        gte(events.startsAt, new Date(now)),
        lte(events.startsAt, horizon),
        sql`${events.cancelledAt} IS NULL`,
      ),
    )
    .limit(50);

  for (const event of upcoming) {
    const minutesAway = Math.round((event.startsAt.getTime() - now) / 60_000);

    const due = event.reminderOffsets.filter(
      (offset) => minutesAway <= offset && !event.remindersSent.includes(offset),
    );
    if (due.length === 0) continue;

    const channel = event.channelId ? client.channels.cache.get(event.channelId) : null;
    if (channel?.isTextBased() && "send" in channel) {
      await channel
        .send(
          `**${event.name}** starts <t:${Math.floor(event.startsAt.getTime() / 1000)}:R>.`,
        )
        .catch(() => {});
    }

    await db
      .update(events)
      .set({ remindersSent: [...event.remindersSent, ...due] })
      .where(eq(events.id, event.id));
  }
}

/**
 * Removes membership roles once a subscription has lapsed.
 *
 * Stripe webhooks already handle status changes as they happen; this is the
 * safety net for webhooks that were missed while the bot or dashboard was down.
 */
async function revokeLapsedMemberships(client: Client<true>): Promise<void> {
  const lapsed = await db
    .select({
      id: memberSubscriptions.id,
      guildId: memberSubscriptions.guildId,
      userId: memberSubscriptions.userId,
      roleId: membershipTiers.discordRoleId,
    })
    .from(memberSubscriptions)
    .innerJoin(membershipTiers, eq(memberSubscriptions.tierId, membershipTiers.id))
    .where(
      and(
        inArray(memberSubscriptions.status, ["canceled", "unpaid", "refunded", "disputed"]),
        sql`${memberSubscriptions.revokedAt} IS NULL`,
      ),
    )
    .limit(50);

  for (const row of lapsed) {
    const guild = client.guilds.cache.get(row.guildId);
    if (!guild) continue;

    const removed = await removeRole(guild, row.userId, row.roleId);

    await db
      .update(memberSubscriptions)
      .set({ revokedAt: new Date(), revokedReason: "subscription lapsed" })
      .where(eq(memberSubscriptions.id, row.id));

    if (removed) {
      await logToChannel(guild, {
        title: "Membership ended",
        description: `<@${row.userId}> lost <@&${row.roleId}> — their subscription is no longer active.`,
        tone: "warn",
      });
    }
  }
}

async function removeRole(guild: Guild, userId: string, roleId: string): Promise<boolean> {
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member?.roles.cache.has(roleId)) return false;

  return member.roles
    .remove(roleId, "Membership lapsed")
    .then(() => true)
    .catch(() => false);
}
