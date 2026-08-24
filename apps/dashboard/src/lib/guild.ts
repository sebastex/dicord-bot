import { redirect, notFound } from "next/navigation";
import {
  eq,
  db,
  guilds,
  auditLog,
  DEFAULT_SETTINGS,
  type GuildSettings,
  type ModuleKey,
  type Plan,
  MODULE_PLAN,
  planAllows,
} from "db";
import { auth } from "./auth";
import { fetchManageableGuilds, type DiscordGuildSummary } from "./discord";

export interface GuildContext {
  guild: typeof guilds.$inferSelect;
  discordGuild: DiscordGuildSummary;
  settings: GuildSettings;
  userId: string;
}

/** Signed-in session, or a redirect home. */
export async function requireSession() {
  const session = await auth();
  if (!session?.accessToken || session.error === "RefreshFailed") redirect("/");
  return session;
}

/**
 * Gate for every guild-scoped page. Confirms via Discord (not our own DB)
 * that the user still has Manage Server, so revoking their permission in
 * Discord takes effect here immediately.
 */
export async function requireGuildAccess(guildId: string): Promise<GuildContext> {
  const session = await requireSession();

  const manageable = await fetchManageableGuilds(session.accessToken!);
  const discordGuild = manageable.find((g) => g.id === guildId);
  if (!discordGuild) notFound();

  // Upsert so the first dashboard visit after an invite creates the row, and
  // renames/icon changes in Discord stay reflected.
  const [guild] = await db
    .insert(guilds)
    .values({
      id: discordGuild.id,
      name: discordGuild.name,
      icon: discordGuild.icon,
      ownerId: discordGuild.owner ? session.discordId : session.discordId,
      settings: DEFAULT_SETTINGS,
    })
    .onConflictDoUpdate({
      target: guilds.id,
      set: { name: discordGuild.name, icon: discordGuild.icon, updatedAt: new Date() },
    })
    .returning();

  return {
    guild,
    discordGuild,
    // Merge over defaults so a settings blob written before a new module
    // existed still returns a complete object.
    settings: mergeSettings(guild.settings),
    userId: session.discordId,
  };
}

/**
 * Deep-merges stored settings over defaults. Without this, adding a module
 * would require backfilling every existing guild's JSON.
 */
export function mergeSettings(stored: Partial<GuildSettings> | null): GuildSettings {
  if (!stored) return DEFAULT_SETTINGS;
  return {
    modules: { ...DEFAULT_SETTINGS.modules, ...stored.modules },
    levels: { ...DEFAULT_SETTINGS.levels, ...stored.levels },
    economy: { ...DEFAULT_SETTINGS.economy, ...stored.economy },
    moderation: {
      ...DEFAULT_SETTINGS.moderation,
      ...stored.moderation,
      antiNuke: { ...DEFAULT_SETTINGS.moderation.antiNuke, ...stored.moderation?.antiNuke },
      antiRaid: { ...DEFAULT_SETTINGS.moderation.antiRaid, ...stored.moderation?.antiRaid },
      autoMod: { ...DEFAULT_SETTINGS.moderation.autoMod, ...stored.moderation?.autoMod },
    },
    welcome: { ...DEFAULT_SETTINGS.welcome, ...stored.welcome },
    tickets: { ...DEFAULT_SETTINGS.tickets, ...stored.tickets },
  };
}

/** Persists a settings patch and records who changed what. */
export async function saveSettings(
  guildId: string,
  actorId: string,
  next: GuildSettings,
  action: string,
  target?: string,
  previous?: GuildSettings,
) {
  await db
    .update(guilds)
    .set({ settings: next, updatedAt: new Date() })
    .where(eq(guilds.id, guildId));

  await db.insert(auditLog).values({
    guildId,
    actorId,
    action,
    target: target ?? null,
    diff: previous ? { before: previous, after: next } : { after: next },
  });
}

/** A module is live only if enabled *and* covered by the guild's plan. */
export function isModuleActive(
  settings: GuildSettings,
  plan: Plan,
  module: ModuleKey,
): boolean {
  return settings.modules[module] === true && planAllows(plan, MODULE_PLAN[module]);
}

/** Why a module is unavailable, for the UI to explain rather than just disable. */
export function moduleLockReason(plan: Plan, module: ModuleKey): Plan | null {
  const required = MODULE_PLAN[module];
  return planAllows(plan, required) ? null : required;
}
