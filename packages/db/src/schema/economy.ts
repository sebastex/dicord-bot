import {
  pgTable,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  index,
  uuid,
} from "drizzle-orm/pg-core";
import { guilds } from "./core";

/** What a member receives when they buy a store item. */
export type StoreItemType = "role" | "perk" | "custom";

export const storeItems = pgTable(
  "store_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),

    name: text("name").notNull(),
    description: text("description"),
    /** Price in the guild's own currency, not real money. */
    price: integer("price").notNull(),
    type: text("type").$type<StoreItemType>().notNull(),

    /** `role` -> { roleId }. `custom` -> { instructions } shown on purchase. */
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),

    /** Null = unlimited. Decremented on each purchase. */
    stock: integer("stock"),
    /** 0 = no limit on repeat purchases by the same member. */
    perMemberLimit: integer("per_member_limit").default(0).notNull(),
    /** Only members with one of these roles may buy. Empty = everyone. */
    requiredRoleIds: jsonb("required_role_ids").$type<string[]>().default([]).notNull(),

    active: boolean("active").default(true).notNull(),
    position: integer("position").default(0).notNull(),

    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("store_items_guild_idx").on(t.guildId)],
);

export const storePurchases = pgTable(
  "store_purchases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => storeItems.id, { onDelete: "cascade" }),

    /** Snapshot — the item's price may change later. */
    pricePaid: integer("price_paid").notNull(),
    /** Set if an owner reverses a purchase and refunds the currency. */
    refundedAt: timestamp("refunded_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("store_purchases_guild_user_idx").on(t.guildId, t.userId),
    index("store_purchases_item_idx").on(t.itemId),
  ],
);

/** Every reason a balance can move. Deterministic sources only — no gambling. */
export type LedgerReason =
  | "daily"
  | "work"
  | "level_up"
  | "message"
  | "gift_sent"
  | "gift_received"
  | "store_purchase"
  | "store_refund"
  | "giveaway_entry"
  | "giveaway_refund"
  | "admin_adjust";

/**
 * Append-only currency ledger. Balances live denormalised on `members` for
 * fast reads; this table is the audit trail behind them, which is what makes
 * "why did my balance change" answerable and admin adjustments reversible.
 */
export const currencyLedger = pgTable(
  "currency_ledger",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),

    /** Signed: positive credits the member, negative debits. */
    amount: integer("amount").notNull(),
    /** Resulting balance, so history can be read without replaying the table. */
    balanceAfter: integer("balance_after").notNull(),
    reason: text("reason").$type<LedgerReason>().notNull(),

    /** Free-form context: item id, counterparty user id, moderator id, ... */
    meta: jsonb("meta").$type<Record<string, unknown>>().default({}).notNull(),

    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("ledger_guild_user_idx").on(t.guildId, t.userId, t.createdAt)],
);

export type GiveawayStatus = "running" | "ended" | "cancelled";

export const giveaways = pgTable(
  "giveaways",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),

    prize: text("prize").notNull(),
    description: text("description"),
    channelId: text("channel_id").notNull(),
    messageId: text("message_id"),

    /** Currency cost to enter. 0 = free entry. */
    entryCost: integer("entry_cost").default(0).notNull(),
    winnerCount: integer("winner_count").default(1).notNull(),
    /** Only these roles may enter. Empty = everyone. */
    requiredRoleIds: jsonb("required_role_ids").$type<string[]>().default([]).notNull(),

    status: text("status").$type<GiveawayStatus>().default("running").notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    winnerIds: jsonb("winner_ids").$type<string[]>().default([]).notNull(),

    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("giveaways_guild_idx").on(t.guildId),
    index("giveaways_status_ends_idx").on(t.status, t.endsAt),
  ],
);

export const giveawayEntries = pgTable(
  "giveaway_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    giveawayId: uuid("giveaway_id")
      .notNull()
      .references(() => giveaways.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("giveaway_entries_giveaway_idx").on(t.giveawayId, t.userId)],
);
