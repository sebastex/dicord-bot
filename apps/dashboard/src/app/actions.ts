"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  MODULE_KEYS,
  MODULE_PLAN,
  planAllows,
  type GuildSettings,
  type ModuleKey,
} from "db";
import { requireGuildAccess, saveSettings } from "@/lib/guild";

export interface ActionResult {
  ok: boolean;
  error?: string;
}

const moduleKeySchema = z.enum(MODULE_KEYS);

/**
 * Enable/disable a module.
 *
 * The client applies the change optimistically and shows an Undo toast, so
 * this returns a plain result rather than throwing — a rejected toggle should
 * roll the switch back, not blow up the page.
 */
export async function toggleModule(
  guildId: string,
  moduleKey: string,
  enabled: boolean,
): Promise<ActionResult> {
  const parsed = moduleKeySchema.safeParse(moduleKey);
  if (!parsed.success) return { ok: false, error: "Unknown module." };

  const key = parsed.data as ModuleKey;
  const { guild, settings, userId } = await requireGuildAccess(guildId);

  // Server-side plan enforcement: the UI disables locked modules, but the
  // action can be called directly.
  if (enabled && !planAllows(guild.plan, MODULE_PLAN[key])) {
    return {
      ok: false,
      error: `${key} requires the ${MODULE_PLAN[key]} plan.`,
    };
  }

  const next: GuildSettings = {
    ...settings,
    modules: { ...settings.modules, [key]: enabled },
  };

  await saveSettings(
    guildId,
    userId,
    next,
    enabled ? "module.enable" : "module.disable",
    key,
    settings,
  );

  revalidatePath(`/servers/${guildId}`);
  return { ok: true };
}

/**
 * Persists one settings group (levels, economy, moderation, ...).
 *
 * Validation is intentionally shallow — these values come from our own typed
 * forms, and the merge in `requireGuildAccess` tolerates missing keys.
 */
export async function updateSettingsGroup(
  guildId: string,
  group: keyof Omit<GuildSettings, "modules">,
  value: unknown,
): Promise<ActionResult> {
  const { settings, userId } = await requireGuildAccess(guildId);

  const allowed: Array<keyof Omit<GuildSettings, "modules">> = [
    "levels",
    "economy",
    "moderation",
    "welcome",
    "tickets",
  ];
  if (!allowed.includes(group)) return { ok: false, error: "Unknown settings group." };

  const next: GuildSettings = {
    ...settings,
    [group]: { ...(settings[group] as object), ...(value as object) },
  };

  await saveSettings(guildId, userId, next, "settings.update", group, settings);
  revalidatePath(`/servers/${guildId}`);
  return { ok: true };
}
