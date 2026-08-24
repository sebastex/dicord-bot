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

export type ModerationAction =
  | "warn"
  | "mute"
  | "kick"
  | "ban"
  | "unban"
  | "automod_delete"
  | "antinuke_trigger"
  | "antiraid_trigger";

/** Who or what took the action — automated protection, or a human moderator. */
export type ModerationSource = "automod" | "antinuke" | "antiraid" | "manual";

export const moderationCases = pgTable(
  "moderation_cases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),

    /** Sequential per guild, so mods can refer to "case #12". */
    caseNumber: integer("case_number").notNull(),

    /** Target of the action. */
    userId: text("user_id").notNull(),
    /** Null when the bot acted on its own. */
    moderatorId: text("moderator_id"),

    action: text("action").$type<ModerationAction>().notNull(),
    source: text("source").$type<ModerationSource>().notNull(),
    reason: text("reason"),

    /** Deleted message content, trigger counts, channel ids, ... */
    meta: jsonb("meta").$type<Record<string, unknown>>().default({}).notNull(),

    /** For timed mutes. */
    expiresAt: timestamp("expires_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("mod_cases_guild_user_idx").on(t.guildId, t.userId),
    index("mod_cases_guild_created_idx").on(t.guildId, t.createdAt),
  ],
);

export type TicketStatus = "open" | "closed";

export const tickets = pgTable(
  "tickets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),

    ticketNumber: integer("ticket_number").notNull(),
    userId: text("user_id").notNull(),
    /** The private thread backing this ticket. */
    channelId: text("channel_id").notNull(),

    subject: text("subject"),
    status: text("status").$type<TicketStatus>().default("open").notNull(),

    closedBy: text("closed_by"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("tickets_guild_status_idx").on(t.guildId, t.status),
    index("tickets_guild_user_idx").on(t.guildId, t.userId),
  ],
);

/** Transcript rows, captured on close so the dashboard can replay a ticket. */
export const ticketMessages = pgTable(
  "ticket_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),

    authorId: text("author_id").notNull(),
    authorName: text("author_name").notNull(),
    content: text("content").notNull(),
    /** Attachment URLs, if any. */
    attachments: jsonb("attachments").$type<string[]>().default([]).notNull(),

    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("ticket_messages_ticket_idx").on(t.ticketId, t.sentAt)],
);

export const events = pgTable(
  "events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),

    /** Mirrors a native Discord Scheduled Event where one exists. */
    discordEventId: text("discord_event_id"),

    name: text("name").notNull(),
    description: text("description"),
    channelId: text("channel_id"),
    location: text("location"),

    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }),

    /** Minutes before start to ping RSVPs. Empty = no reminders. */
    reminderOffsets: jsonb("reminder_offsets").$type<number[]>().default([60]).notNull(),
    remindersSent: jsonb("reminders_sent").$type<number[]>().default([]).notNull(),

    createdBy: text("created_by").notNull(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("events_guild_starts_idx").on(t.guildId, t.startsAt),
    index("events_starts_idx").on(t.startsAt),
  ],
);

export type RsvpStatus = "going" | "maybe" | "declined";

export const eventRsvps = pgTable(
  "event_rsvps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    status: text("status").$type<RsvpStatus>().default("going").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("event_rsvps_event_idx").on(t.eventId, t.userId)],
);

/**
 * Dashboard-side audit trail: who changed which setting. Separate from
 * `moderation_cases`, which records what happened to *members* in Discord.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),

    actorId: text("actor_id").notNull(),
    actorName: text("actor_name"),
    /** e.g. "settings.update", "tier.create", "integration.connect". */
    action: text("action").notNull(),
    /** What was acted on — a tier id, a module key, ... */
    target: text("target"),
    /** { before, after } for setting changes. */
    diff: jsonb("diff").$type<Record<string, unknown>>().default({}).notNull(),

    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("audit_log_guild_created_idx").on(t.guildId, t.createdAt)],
);

/**
 * Scheduled/recurring announcements and cross-posts. Kept as one table since
 * a cross-post is just an announcement with more than one target channel.
 */
export const announcements = pgTable(
  "announcements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),

    content: text("content").notNull(),
    channelIds: jsonb("channel_ids").$type<string[]>().default([]).notNull(),

    /** Null = send once at `scheduledFor`. */
    cron: text("cron"),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }),

    enabled: boolean("enabled").default(true).notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("announcements_guild_idx").on(t.guildId)],
);
