import {
  pgTable,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  index,
  primaryKey,
} from "drizzle-orm/pg-core";
import { DEFAULT_SETTINGS, type GuildSettings, type Plan } from "../types";

/**
 * Discord snowflakes are 64-bit and exceed JS's safe integer range, so every
 * id column is `text`. This is the standard approach for Discord apps.
 */

export const users = pgTable("users", {
  /** Discord user snowflake. */
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  globalName: text("global_name"),
  avatar: text("avatar"),
  email: text("email"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const guilds = pgTable(
  "guilds",
  {
    /** Discord guild snowflake. */
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    icon: text("icon"),
    /** Discord user id of the server owner. */
    ownerId: text("owner_id").notNull(),
    plan: text("plan").$type<Plan>().default("free").notNull(),
    /** Our own Stripe subscription for this guild's plan (platform revenue). */
    planSubscriptionId: text("plan_subscription_id"),
    planCustomerId: text("plan_customer_id"),
    planExpiresAt: timestamp("plan_expires_at", { withTimezone: true }),

    /**
     * Stripe Connect Standard account belonging to the server owner. Member
     * payments go here directly; we take an application fee. We never hold
     * funds, so there is no payout engine or KYC flow on our side.
     */
    stripeAccountId: text("stripe_account_id"),
    /** Set once Stripe reports charges_enabled on the connected account. */
    stripeChargesEnabled: boolean("stripe_charges_enabled").default(false).notNull(),

    settings: jsonb("settings").$type<GuildSettings>().default(DEFAULT_SETTINGS).notNull(),

    /** Null once the bot is removed — keeps data for a re-invite. */
    botJoinedAt: timestamp("bot_joined_at", { withTimezone: true }),
    botLeftAt: timestamp("bot_left_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("guilds_owner_idx").on(t.ownerId)],
);

/**
 * Per-guild member state. The hot table: every message can touch it, so the
 * indexes here back the two leaderboard queries and nothing more.
 */
export const members = pgTable(
  "members",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),

    xp: integer("xp").default(0).notNull(),
    level: integer("level").default(0).notNull(),
    balance: integer("balance").default(0).notNull(),

    /** Consecutive `/daily` claims. Reset to 1 when a day is missed. */
    streakCount: integer("streak_count").default(0).notNull(),
    streakClaimedAt: timestamp("streak_claimed_at", { withTimezone: true }),
    workedAt: timestamp("worked_at", { withTimezone: true }),

    messageCount: integer("message_count").default(0).notNull(),
    voiceMinutes: integer("voice_minutes").default(0).notNull(),

    /** Drives the XP cooldown without a separate cache. */
    lastXpAt: timestamp("last_xp_at", { withTimezone: true }),
    /** Drives churn/inactivity reporting. */
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }),

    joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
    leftAt: timestamp("left_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.userId] }),
    index("members_xp_idx").on(t.guildId, t.xp),
    index("members_balance_idx").on(t.guildId, t.balance),
    index("members_active_idx").on(t.guildId, t.lastActiveAt),
  ],
);
