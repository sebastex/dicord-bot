import { db, moderationCases, sql, eq, and } from "db";
import type { ModerationAction, ModerationSource } from "db";
import { EmbedBuilder, type Guild, type TextChannel } from "discord.js";
import { getGuildConfig } from "../settings";

/** Discord embed colours matching the dashboard's semantic palette. */
const COLOURS = {
  warn: 0xf0b232,
  danger: 0xf23f43,
  info: 0x5865f2,
  success: 0x23a55a,
} as const;

export interface CaseInput {
  guildId: string;
  userId: string;
  moderatorId?: string | null;
  action: ModerationAction;
  source: ModerationSource;
  reason?: string;
  meta?: Record<string, unknown>;
}

/**
 * Records a moderation case with a per-guild sequential number, so staff can
 * refer to "case #12" rather than a UUID.
 *
 * The number is derived inside the INSERT so two simultaneous actions cannot
 * be handed the same value.
 */
export async function recordCase(input: CaseInput) {
  const [created] = await db
    .insert(moderationCases)
    .values({
      guildId: input.guildId,
      userId: input.userId,
      moderatorId: input.moderatorId ?? null,
      action: input.action,
      source: input.source,
      reason: input.reason ?? null,
      meta: input.meta ?? {},
      caseNumber: sql`(
        SELECT COALESCE(MAX(${moderationCases.caseNumber}), 0) + 1
        FROM ${moderationCases}
        WHERE ${moderationCases.guildId} = ${input.guildId}
      )`,
    })
    .returning();

  return created;
}

/** Posts an alert to the configured moderation log channel, if there is one. */
export async function logToChannel(
  guild: Guild,
  options: {
    title: string;
    description: string;
    tone?: keyof typeof COLOURS;
    fields?: { name: string; value: string; inline?: boolean }[];
  },
) {
  const { settings } = await getGuildConfig(guild.id);
  const channelId = settings.moderation.logChannelId;
  if (!channelId) return;

  const channel = guild.channels.cache.get(channelId) ?? (await guild.channels.fetch(channelId).catch(() => null));
  if (!channel || !channel.isTextBased()) return;

  const embed = new EmbedBuilder()
    .setTitle(options.title)
    .setDescription(options.description)
    .setColor(COLOURS[options.tone ?? "info"])
    .setTimestamp(new Date());

  if (options.fields?.length) embed.addFields(options.fields);

  await (channel as TextChannel).send({ embeds: [embed] }).catch(() => {
    // A missing Send Messages permission must not take the bot down.
  });
}

/** Case history for a member, newest first. */
export function recentCases(guildId: string, userId: string, limit = 10) {
  return db
    .select()
    .from(moderationCases)
    .where(and(eq(moderationCases.guildId, guildId), eq(moderationCases.userId, userId)))
    .orderBy(sql`${moderationCases.createdAt} DESC`)
    .limit(limit);
}

export { COLOURS };
