import {
  pgTable,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  index,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { guilds } from "./core";

/** External platforms an owner can connect. */
export type Provider = "stripe" | "patreon" | "twitch" | "youtube";

/**
 * OAuth connection owned by the *server owner* — the first half of the
 * two-tier verification model. Tokens are refreshed by the sync job.
 */
export const integrations = pgTable(
  "integrations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    provider: text("provider").$type<Provider>().notNull(),

    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),

    /** Provider-side account id (Patreon campaign, Twitch broadcaster, ...). */
    externalAccountId: text("external_account_id"),
    externalAccountName: text("external_account_name"),

    /** Provider-specific extras that don't deserve their own column. */
    meta: jsonb("meta").$type<Record<string, unknown>>().default({}).notNull(),

    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastSyncError: text("last_sync_error"),

    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("integrations_guild_provider_idx").on(t.guildId, t.provider)],
);

/** Maps an external subscriber tier onto a Discord role. */
export const roleMappings = pgTable(
  "role_mappings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    provider: text("provider").$type<Provider>().notNull(),

    /** Provider-side tier id, plus a cached label for the dashboard. */
    externalTierId: text("external_tier_id").notNull(),
    externalTierName: text("external_tier_name"),

    discordRoleId: text("discord_role_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("role_mappings_unique_idx").on(t.guildId, t.provider, t.externalTierId),
    index("role_mappings_guild_idx").on(t.guildId),
  ],
);

/**
 * Second half of two-tier verification: an individual member proving they own
 * a given Patreon/Twitch/YouTube account.
 */
export const verifications = pgTable(
  "verifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    provider: text("provider").$type<Provider>().notNull(),

    externalUserId: text("external_user_id").notNull(),
    externalUsername: text("external_username"),

    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),

    /** Tier the member currently holds, as of the last sync. */
    currentTierId: text("current_tier_id"),

    verifiedAt: timestamp("verified_at", { withTimezone: true }).defaultNow().notNull(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("verifications_unique_idx").on(t.guildId, t.userId, t.provider),
    index("verifications_guild_idx").on(t.guildId),
  ],
);

export type BillingInterval = "month" | "year" | "once";

/**
 * A membership the owner sells directly through the bot — the product's
 * monetisation wedge. `once` tiers grant the role permanently; recurring
 * tiers are revoked when the Stripe subscription lapses.
 */
export const membershipTiers = pgTable(
  "membership_tiers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),

    name: text("name").notNull(),
    description: text("description"),
    /** Minor units (cents). */
    priceCents: integer("price_cents").notNull(),
    currency: text("currency").default("usd").notNull(),
    interval: text("interval").$type<BillingInterval>().notNull(),
    /** Stripe-native free trial, in days. 0 = none. */
    trialDays: integer("trial_days").default(0).notNull(),

    discordRoleId: text("discord_role_id").notNull(),

    /** Created on the owner's connected account, not ours. */
    stripeProductId: text("stripe_product_id"),
    stripePriceId: text("stripe_price_id"),

    active: boolean("active").default(true).notNull(),
    /** Display order in `/subscribe` and the dashboard. */
    position: integer("position").default(0).notNull(),

    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("membership_tiers_guild_idx").on(t.guildId)],
);

/**
 * Stripe subscription statuses we care about, plus `lifetime` for one-time
 * purchases which have no Stripe subscription behind them.
 */
export type SubscriptionStatus =
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "unpaid"
  | "incomplete"
  | "lifetime"
  | "refunded"
  | "disputed";

export const memberSubscriptions = pgTable(
  "member_subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    tierId: uuid("tier_id")
      .notNull()
      .references(() => membershipTiers.id, { onDelete: "cascade" }),

    /** Null for one-time purchases. */
    stripeSubscriptionId: text("stripe_subscription_id"),
    /** Customer on the *connected* account. */
    stripeCustomerId: text("stripe_customer_id"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),

    status: text("status").$type<SubscriptionStatus>().notNull(),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false).notNull(),

    /** Set when a dispute or refund pulls the role back. */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedReason: text("revoked_reason"),

    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("member_subs_guild_user_idx").on(t.guildId, t.userId),
    index("member_subs_status_idx").on(t.guildId, t.status),
    uniqueIndex("member_subs_stripe_idx").on(t.stripeSubscriptionId),
  ],
);
