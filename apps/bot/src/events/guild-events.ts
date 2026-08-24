import {
  Events,
  EmbedBuilder,
  type Guild,
  type GuildMember,
  type GuildChannel,
  type TextChannel,
} from "discord.js";
import { db, guilds, members, eq, and, sql } from "db";
import { getGuildConfig, invalidateGuild } from "../settings";
import { handleDestructiveAction, handleJoin, forgetGuild as forgetProtection } from "../modules/protection";
import { forgetGuild as forgetAutomod } from "../modules/automod";
import { recordCase, logToChannel } from "../modules/moderation";

/** Substitutes the placeholders documented on the welcome settings form. */
function formatWelcome(
  template: string,
  vars: { user: string; server: string; count: number },
): string {
  return template
    .replaceAll("{user}", vars.user)
    .replaceAll("{server}", vars.server)
    .replaceAll("{count}", String(vars.count));
}

/** Bot added to a server — create or reactivate its record. */
export async function onGuildCreate(guild: Guild): Promise<void> {
  await db
    .insert(guilds)
    .values({
      id: guild.id,
      name: guild.name,
      icon: guild.icon,
      ownerId: guild.ownerId,
      botJoinedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: guilds.id,
      set: {
        name: guild.name,
        icon: guild.icon,
        ownerId: guild.ownerId,
        botJoinedAt: new Date(),
        botLeftAt: null,
        updatedAt: new Date(),
      },
    });

  invalidateGuild(guild.id);
  console.log(`Joined guild ${guild.name} (${guild.id})`);
}

/**
 * Bot removed. The record is kept — a re-invite should restore levels and
 * balances rather than wiping the community's history.
 */
export async function onGuildDelete(guild: Guild): Promise<void> {
  await db
    .update(guilds)
    .set({ botLeftAt: new Date(), updatedAt: new Date() })
    .where(eq(guilds.id, guild.id));

  invalidateGuild(guild.id);
  forgetProtection(guild.id);
  forgetAutomod(guild.id);
  console.log(`Left guild ${guild.name} (${guild.id})`);
}

export async function onGuildMemberAdd(member: GuildMember): Promise<void> {
  if (member.user.bot) return;
  const { settings } = await getGuildConfig(member.guild.id);

  // ---- Anti-raid first ------------------------------------------------------
  if (settings.modules.moderation) {
    const action = await handleJoin(member);

    if (action === "ban" || action === "kick") {
      const reason = "Anti-raid: joined during an active raid";
      const done =
        action === "ban"
          ? await member.ban({ reason }).then(() => true).catch(() => false)
          : await member.kick(reason).then(() => true).catch(() => false);

      if (done) {
        await recordCase({
          guildId: member.guild.id,
          userId: member.id,
          action,
          source: "antiraid",
          reason,
        });
      }
      return;
    }
  }

  // Track the member from their first join so cohort reporting is accurate.
  await db
    .insert(members)
    .values({ guildId: member.guild.id, userId: member.id, joinedAt: new Date() })
    .onConflictDoUpdate({
      target: [members.guildId, members.userId],
      // A returning member clears their leave date but keeps their progress.
      set: { leftAt: null, updatedAt: new Date() },
    });

  // ---- Welcome --------------------------------------------------------------
  if (!settings.modules.welcome || !settings.welcome.enabled) return;

  for (const roleId of settings.welcome.autoRoleIds) {
    await member.roles.add(roleId, "Auto-role on join").catch(() => {});
  }

  const channelId = settings.welcome.channelId;
  if (!channelId) return;

  const channel = member.guild.channels.cache.get(channelId);
  if (!channel?.isTextBased()) return;

  const message = formatWelcome(settings.welcome.message, {
    user: `<@${member.id}>`,
    server: member.guild.name,
    count: member.guild.memberCount,
  });

  await (channel as TextChannel).send(message).catch(() => {});
}

export async function onGuildMemberRemove(member: GuildMember): Promise<void> {
  await db
    .update(members)
    .set({ leftAt: new Date(), updatedAt: new Date() })
    .where(and(eq(members.guildId, member.guild.id), eq(members.userId, member.id)))
    .catch(() => {});
}

/** Anti-nuke: a ban may be one of many in a burst. */
export async function onGuildBanAdd(ban: { guild: Guild }): Promise<void> {
  const { settings } = await getGuildConfig(ban.guild.id);
  if (!settings.modules.moderation) return;
  await handleDestructiveAction(ban.guild, "ban");
}

/** Anti-nuke: mass channel deletion is the other common nuke signature. */
export async function onChannelDelete(channel: GuildChannel): Promise<void> {
  if (!channel.guild) return;
  const { settings } = await getGuildConfig(channel.guild.id);
  if (!settings.modules.moderation) return;
  await handleDestructiveAction(channel.guild, "channelDelete");
}

export const guildEventBindings = [
  { event: Events.GuildCreate, handler: onGuildCreate },
  { event: Events.GuildDelete, handler: onGuildDelete },
  { event: Events.GuildMemberAdd, handler: onGuildMemberAdd },
  { event: Events.GuildMemberRemove, handler: onGuildMemberRemove },
  { event: Events.GuildBanAdd, handler: onGuildBanAdd },
  { event: Events.ChannelDelete, handler: onChannelDelete },
] as const;
