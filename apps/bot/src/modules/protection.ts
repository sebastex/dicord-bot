import { AuditLogEvent, type Guild, type GuildMember, PermissionFlagsBits } from "discord.js";
import { recordCase, logToChannel } from "./moderation";
import { getGuildConfig } from "../settings";

/**
 * Anti-nuke and anti-raid.
 *
 * Both work the same way: count events in a sliding window per guild, and act
 * when a threshold is crossed. State is in-memory by design — these are
 * reactive protections, and persisting the counters would cost more than
 * re-deriving them after a restart.
 */

interface Window {
  timestamps: number[];
}

/** `${guildId}:${actorId}:${kind}` -> recent event times. */
const nukeWindows = new Map<string, Window>();
/** guildId -> recent join times. */
const joinWindows = new Map<string, Window>();
/** guildId -> raid mode expiry. */
const raidMode = new Map<string, number>();

function push(map: Map<string, Window>, key: string, windowMs: number): number {
  const now = Date.now();
  const existing = map.get(key)?.timestamps ?? [];
  const trimmed = existing.filter((time) => now - time < windowMs);
  trimmed.push(now);
  map.set(key, { timestamps: trimmed });
  return trimmed.length;
}

/** Who performed a destructive action, from the guild audit log. */
async function findActor(
  guild: Guild,
  type: AuditLogEvent,
): Promise<{ id: string; tag: string } | null> {
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) return null;

  const logs = await guild.fetchAuditLogs({ type, limit: 1 }).catch(() => null);
  const entry = logs?.entries.first();
  // Entries older than ~10s are unrelated to the event we just saw.
  if (!entry?.executor || Date.now() - entry.createdTimestamp > 10_000) return null;

  // `tag` is nullable for partially-cached users; fall back to something the
  // log message can still identify them by.
  return {
    id: entry.executor.id,
    tag: entry.executor.tag ?? entry.executor.username ?? entry.executor.id,
  };
}

/** The server owner and exempt roles are never acted against. */
async function isProtected(guild: Guild, actorId: string): Promise<boolean> {
  if (actorId === guild.ownerId) return true;
  if (actorId === guild.client.user?.id) return true;

  const { settings } = await getGuildConfig(guild.id);
  const member = await guild.members.fetch(actorId).catch(() => null);
  if (!member) return false;

  return settings.moderation.antiNuke.exemptRoleIds.some((roleId) =>
    member.roles.cache.has(roleId),
  );
}

/** Strips every removable role from an actor, halting further damage. */
async function stripRoles(member: GuildMember): Promise<boolean> {
  const removable = member.roles.cache.filter(
    (role) => role.id !== member.guild.id && !role.managed && role.editable,
  );
  if (removable.size === 0) return false;

  return member.roles
    .remove(removable, "Anti-nuke: destructive action threshold exceeded")
    .then(() => true)
    .catch(() => false);
}

type NukeKind = "ban" | "channelDelete";

/**
 * Called on each destructive event. Counts it against the actor and responds
 * once the configured threshold is crossed.
 */
export async function handleDestructiveAction(guild: Guild, kind: NukeKind): Promise<void> {
  const { settings } = await getGuildConfig(guild.id);
  const config = settings.moderation.antiNuke;
  if (!config.enabled) return;

  const auditType =
    kind === "ban" ? AuditLogEvent.MemberBanAdd : AuditLogEvent.ChannelDelete;
  const actor = await findActor(guild, auditType);
  if (!actor || (await isProtected(guild, actor.id))) return;

  const threshold = kind === "ban" ? config.banThreshold : config.channelDeleteThreshold;
  const count = push(
    nukeWindows,
    `${guild.id}:${actor.id}:${kind}`,
    config.windowSeconds * 1000,
  );
  if (count < threshold) return;

  // Threshold hit — reset so one burst produces one response, not one per event.
  nukeWindows.delete(`${guild.id}:${actor.id}:${kind}`);

  let stripped = false;
  if (config.action === "strip_roles") {
    const member = await guild.members.fetch(actor.id).catch(() => null);
    if (member) stripped = await stripRoles(member);
  }

  await recordCase({
    guildId: guild.id,
    userId: actor.id,
    action: "antinuke_trigger",
    source: "antinuke",
    reason: `${count} ${kind === "ban" ? "bans" : "channel deletions"} in ${config.windowSeconds}s`,
    meta: { kind, count, stripped },
  });

  await logToChannel(guild, {
    title: "🚨 Anti-nuke triggered",
    description: `<@${actor.id}> (${actor.tag}) exceeded the ${kind === "ban" ? "ban" : "channel deletion"} threshold.`,
    tone: "danger",
    fields: [
      { name: "Events", value: `${count} in ${config.windowSeconds}s`, inline: true },
      {
        name: "Response",
        value: stripped ? "Roles removed" : config.action === "alert" ? "Alert only" : "Could not remove roles",
        inline: true,
      },
    ],
  });
}

export function isRaidModeActive(guildId: string): boolean {
  const until = raidMode.get(guildId);
  if (!until) return false;
  if (until < Date.now()) {
    raidMode.delete(guildId);
    return false;
  }
  return true;
}

/**
 * Called on each member join. Returns the action to take for *this* member.
 */
export async function handleJoin(member: GuildMember): Promise<"allow" | "kick" | "ban"> {
  const { settings } = await getGuildConfig(member.guild.id);
  const config = settings.moderation.antiRaid;
  if (!config.enabled) return "allow";

  const count = push(joinWindows, member.guild.id, config.windowSeconds * 1000);
  const alreadyRaiding = isRaidModeActive(member.guild.id);

  if (count >= config.joinThreshold && !alreadyRaiding) {
    raidMode.set(member.guild.id, Date.now() + config.lockdownMinutes * 60_000);

    await recordCase({
      guildId: member.guild.id,
      userId: member.id,
      action: "antiraid_trigger",
      source: "antiraid",
      reason: `${count} joins in ${config.windowSeconds}s`,
      meta: { count, action: config.action },
    });

    await logToChannel(member.guild, {
      title: "🚨 Anti-raid triggered",
      description: `${count} members joined within ${config.windowSeconds} seconds. Raid mode is active for ${config.lockdownMinutes} minutes.`,
      tone: "danger",
      fields: [{ name: "Response", value: config.action, inline: true }],
    });
  }

  if (!isRaidModeActive(member.guild.id)) return "allow";
  return config.action === "alert" ? "allow" : config.action;
}

/** Clears in-memory state when the bot leaves a guild. */
export function forgetGuild(guildId: string): void {
  joinWindows.delete(guildId);
  raidMode.delete(guildId);
  for (const key of nukeWindows.keys()) {
    if (key.startsWith(`${guildId}:`)) nukeWindows.delete(key);
  }
}
