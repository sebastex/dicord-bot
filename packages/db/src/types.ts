/**
 * Per-guild configuration.
 *
 * Module config lives in a single `settings` JSONB column rather than a table
 * per module. That is a deliberate simplification: config is always read as a
 * whole (one dashboard page renders it, the bot caches it per guild), it is
 * low-volume, and it means adding a module never requires a migration.
 * Anything with per-member rows or money attached gets a real table instead.
 */

export const MODULE_KEYS = [
  "levels",
  "economy",
  "store",
  "jobs",
  "giveaways",
  "memberships",
  "moderation",
  "welcome",
  "tickets",
  "events",
] as const;

export type ModuleKey = (typeof MODULE_KEYS)[number];

/** Which plan a module needs. Mirrors the pricing table in the spec. */
export const MODULE_PLAN: Record<ModuleKey, Plan> = {
  moderation: "free",
  welcome: "free",
  store: "free",
  levels: "pro",
  economy: "pro",
  jobs: "pro",
  giveaways: "pro",
  memberships: "pro",
  tickets: "premium",
  events: "premium",
};

export type Plan = "free" | "pro" | "premium";

export const PLAN_RANK: Record<Plan, number> = { free: 0, pro: 1, premium: 2 };

/** True when `plan` is at least `required`. */
export function planAllows(plan: Plan, required: Plan): boolean {
  return PLAN_RANK[plan] >= PLAN_RANK[required];
}

export interface LevelsSettings {
  /** XP granted per qualifying message. */
  xpPerMessage: number;
  /** Anti-spam: ignore further messages from a member for this many seconds. */
  xpCooldownSeconds: number;
  /** XP per full minute spent in a voice channel (0 disables voice XP). */
  voiceXpPerMinute: number;
  /** Bonus XP for claiming `/daily`. */
  dailyCheckInXp: number;
  /** `{level}` / `{user}` / `{xp}` placeholders. Null = stay silent. */
  levelUpMessage: string | null;
  /** Null = reply in the channel that triggered the level-up. */
  levelUpChannelId: string | null;
  /** Auto-assigned at the given level. */
  roleRewards: { level: number; roleId: string }[];
  /** Channels where messages earn no XP. */
  ignoredChannelIds: string[];
  /** Roles that earn no XP (e.g. bots, muted). */
  ignoredRoleIds: string[];
}

export interface EconomySettings {
  currencyName: string;
  currencyEmoji: string;
  /** Balance handed to a member the first time they are seen. */
  startingBalance: number;
  dailyAmount: number;
  /** Extra currency per consecutive day, capped by `streakBonusMax`. */
  streakBonusPerDay: number;
  streakBonusMax: number;
  /**
   * `/work` payout. Deterministic by design — the spec rules out
   * randomised/odds-based mechanics everywhere in the economy.
   */
  workAmount: number;
  workCooldownSeconds: number;
  /** Adds `workAmount * level * workLevelBonus` so progression still matters. */
  workLevelBonus: number;
  allowGifting: boolean;
  /** Currency earned per level gained (0 disables). */
  perLevelReward: number;
}

export interface ModerationSettings {
  /** Channel for moderation + protection alerts. */
  logChannelId: string | null;
  antiNuke: {
    enabled: boolean;
    /** Bans within the window before the actor is stripped of roles. */
    banThreshold: number;
    /** Channel deletions within the window before the actor is stripped. */
    channelDeleteThreshold: number;
    windowSeconds: number;
    /** Roles exempt from anti-nuke (owner is always exempt). */
    exemptRoleIds: string[];
    /** Alert only, or strip the actor's roles as well. */
    action: "alert" | "strip_roles";
  };
  antiRaid: {
    enabled: boolean;
    /** Joins within the window that trigger raid mode. */
    joinThreshold: number;
    windowSeconds: number;
    /** How long raid mode stays on after the last trigger. */
    lockdownMinutes: number;
    /** What to do with members who join during raid mode. */
    action: "alert" | "kick" | "ban";
  };
  autoMod: {
    enabled: boolean;
    /** Identical-message spam limit within 10s. */
    spamMessageThreshold: number;
    blockInvites: boolean;
    blockLinks: boolean;
    /** Domains always permitted when `blockLinks` is on. */
    allowedDomains: string[];
    bannedWords: string[];
    /** Members with these roles bypass auto-mod entirely. */
    exemptRoleIds: string[];
    /** Channels auto-mod ignores. */
    exemptChannelIds: string[];
  };
}

export interface WelcomeSettings {
  enabled: boolean;
  channelId: string | null;
  /** `{user}` / `{server}` / `{count}` placeholders. */
  message: string;
  /** Render the generated welcome banner image (premium). */
  showBanner: boolean;
  /** Roles granted on join. */
  autoRoleIds: string[];
}

export interface TicketSettings {
  /** Category new ticket threads are created under. */
  categoryId: string | null;
  /** Roles that can see and answer tickets. */
  supportRoleIds: string[];
  /** Shown as the first message in a new ticket. */
  openingMessage: string;
  /** Save a transcript to the dashboard when a ticket closes. */
  saveTranscripts: boolean;
}

export interface GuildSettings {
  modules: Record<ModuleKey, boolean>;
  levels: LevelsSettings;
  economy: EconomySettings;
  moderation: ModerationSettings;
  welcome: WelcomeSettings;
  tickets: TicketSettings;
}

export const DEFAULT_SETTINGS: GuildSettings = {
  modules: {
    levels: false,
    economy: false,
    store: false,
    jobs: false,
    giveaways: false,
    memberships: false,
    // Protection is the free-tier hook — on by default so a server is
    // covered the moment the bot joins, with no configuration step.
    moderation: true,
    welcome: true,
    tickets: false,
    events: false,
  },
  levels: {
    xpPerMessage: 15,
    xpCooldownSeconds: 60,
    voiceXpPerMinute: 5,
    dailyCheckInXp: 50,
    levelUpMessage: "GG {user}, you reached level **{level}**!",
    levelUpChannelId: null,
    roleRewards: [],
    ignoredChannelIds: [],
    ignoredRoleIds: [],
  },
  economy: {
    currencyName: "coins",
    currencyEmoji: "🪙",
    startingBalance: 0,
    dailyAmount: 100,
    streakBonusPerDay: 10,
    streakBonusMax: 200,
    workAmount: 50,
    workCooldownSeconds: 3600,
    workLevelBonus: 0.1,
    allowGifting: true,
    perLevelReward: 25,
  },
  moderation: {
    logChannelId: null,
    antiNuke: {
      enabled: true,
      banThreshold: 3,
      channelDeleteThreshold: 2,
      windowSeconds: 30,
      exemptRoleIds: [],
      action: "strip_roles",
    },
    antiRaid: {
      enabled: true,
      joinThreshold: 10,
      windowSeconds: 30,
      lockdownMinutes: 10,
      action: "alert",
    },
    autoMod: {
      enabled: true,
      spamMessageThreshold: 5,
      blockInvites: true,
      blockLinks: false,
      allowedDomains: [],
      bannedWords: [],
      exemptRoleIds: [],
      exemptChannelIds: [],
    },
  },
  welcome: {
    enabled: true,
    channelId: null,
    message: "Welcome to **{server}**, {user}! You are member #{count}.",
    showBanner: false,
    autoRoleIds: [],
  },
  tickets: {
    categoryId: null,
    supportRoleIds: [],
    openingMessage:
      "Thanks for reaching out. A staff member will be with you shortly — please describe your issue below.",
    saveTranscripts: true,
  },
};
