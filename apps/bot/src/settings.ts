import { eq, db, guilds, DEFAULT_SETTINGS, MODULE_PLAN, planAllows } from "db";
import type { GuildSettings, ModuleKey, Plan } from "db";

/**
 * Per-guild settings cache.
 *
 * Every message event needs the guild's config; hitting Postgres for each one
 * would make the XP path the bottleneck. Entries are short-lived so dashboard
 * changes land within seconds without needing a pub/sub channel between the
 * dashboard and the bot.
 */
const TTL_MS = 30_000;

interface CacheEntry {
  settings: GuildSettings;
  plan: Plan;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

/** Deep-merge over defaults so settings written before a module existed still work. */
function merge(stored: Partial<GuildSettings> | null): GuildSettings {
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

export async function getGuildConfig(
  guildId: string,
): Promise<{ settings: GuildSettings; plan: Plan }> {
  const cached = cache.get(guildId);
  if (cached && cached.expiresAt > Date.now()) {
    return { settings: cached.settings, plan: cached.plan };
  }

  const [row] = await db
    .select({ settings: guilds.settings, plan: guilds.plan })
    .from(guilds)
    .where(eq(guilds.id, guildId))
    .limit(1);

  const settings = merge(row?.settings ?? null);
  const plan = row?.plan ?? "free";
  cache.set(guildId, { settings, plan, expiresAt: Date.now() + TTL_MS });
  return { settings, plan };
}

/** Drop a guild's cached config — call after the bot itself writes settings. */
export function invalidateGuild(guildId: string): void {
  cache.delete(guildId);
}

/** A module runs only when enabled *and* covered by the guild's plan. */
export async function isModuleActive(guildId: string, module: ModuleKey): Promise<boolean> {
  const { settings, plan } = await getGuildConfig(guildId);
  return settings.modules[module] === true && planAllows(plan, MODULE_PLAN[module]);
}
