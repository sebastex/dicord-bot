import { Events, type Message } from "discord.js";
import { db, members, eq, and, sql } from "db";
import { getGuildConfig } from "../settings";
import { evaluate, enforce } from "../modules/automod";
import { levelFromXp, rolesEarned, formatLevelUpMessage } from "../modules/levels";
import { adjustBalance } from "../modules/economy";
import { planAllows, MODULE_PLAN } from "db";

/**
 * The hot path: every message in every guild runs through here.
 *
 * Order matters — auto-mod runs first and short-circuits, so a deleted message
 * never earns XP.
 */
export const name = Events.MessageCreate;

export async function execute(message: Message): Promise<void> {
  if (message.author.bot || !message.guild || !message.member) return;

  const guildId = message.guild.id;
  const { settings, plan } = await getGuildConfig(guildId);

  // ---- Auto-mod (free tier) -------------------------------------------------
  if (settings.modules.moderation) {
    const verdict = evaluate(message, settings.moderation);
    if (verdict.action === "delete") {
      await enforce(message, verdict);
      return;
    }
  }

  // ---- Levels / XP (pro) ----------------------------------------------------
  const levelsActive =
    settings.modules.levels && planAllows(plan, MODULE_PLAN.levels);
  if (!levelsActive) {
    await touchActivity(guildId, message.author.id);
    return;
  }

  const levels = settings.levels;
  if (levels.ignoredChannelIds.includes(message.channelId)) return;
  if (levels.ignoredRoleIds.some((roleId) => message.member!.roles.cache.has(roleId))) return;

  const now = new Date();
  const cooldownMs = levels.xpCooldownSeconds * 1000;

  // The cooldown is enforced in the UPDATE itself: the row is only touched when
  // enough time has passed, so a burst of messages cannot race past the check.
  const [updated] = await db
    .insert(members)
    .values({
      guildId,
      userId: message.author.id,
      xp: levels.xpPerMessage,
      level: levelFromXp(levels.xpPerMessage),
      messageCount: 1,
      lastXpAt: now,
      lastActiveAt: now,
    })
    .onConflictDoUpdate({
      target: [members.guildId, members.userId],
      set: {
        xp: sql`CASE
          WHEN ${members.lastXpAt} IS NULL
            OR ${members.lastXpAt} < ${new Date(Date.now() - cooldownMs)}
          THEN ${members.xp} + ${levels.xpPerMessage}
          ELSE ${members.xp}
        END`,
        lastXpAt: sql`CASE
          WHEN ${members.lastXpAt} IS NULL
            OR ${members.lastXpAt} < ${new Date(Date.now() - cooldownMs)}
          THEN ${now}
          ELSE ${members.lastXpAt}
        END`,
        messageCount: sql`${members.messageCount} + 1`,
        lastActiveAt: now,
        updatedAt: now,
      },
    })
    .returning({ xp: members.xp, level: members.level });

  if (!updated) return;

  const newLevel = levelFromXp(updated.xp);
  if (newLevel <= updated.level) return;

  // ---- Level up -------------------------------------------------------------
  await db
    .update(members)
    .set({ level: newLevel, updatedAt: now })
    .where(and(eq(members.guildId, guildId), eq(members.userId, message.author.id)));

  // Currency reward for levelling, if the economy module is on.
  if (settings.modules.economy && settings.economy.perLevelReward > 0) {
    await adjustBalance({
      guildId,
      userId: message.author.id,
      amount: settings.economy.perLevelReward * (newLevel - updated.level),
      reason: "level_up",
      meta: { from: updated.level, to: newLevel },
    });
  }

  // Role milestones.
  const earned = rolesEarned(levels.roleRewards, updated.level, newLevel);
  for (const roleId of earned) {
    await message.member.roles
      .add(roleId, `Level ${newLevel} reward`)
      .catch(() => {
        // Role above the bot in the hierarchy, or deleted. Not fatal.
      });
  }

  if (!levels.levelUpMessage) return;

  const target = levels.levelUpChannelId
    ? message.guild.channels.cache.get(levels.levelUpChannelId)
    : message.channel;

  if (target?.isTextBased() && "send" in target) {
    await target
      .send(
        formatLevelUpMessage(levels.levelUpMessage, {
          user: `<@${message.author.id}>`,
          level: newLevel,
          xp: updated.xp,
        }),
      )
      .catch(() => {});
  }
}

/** Keeps churn reporting accurate even when levels are switched off. */
async function touchActivity(guildId: string, userId: string): Promise<void> {
  const now = new Date();
  await db
    .insert(members)
    .values({ guildId, userId, messageCount: 1, lastActiveAt: now })
    .onConflictDoUpdate({
      target: [members.guildId, members.userId],
      set: {
        messageCount: sql`${members.messageCount} + 1`,
        lastActiveAt: now,
        updatedAt: now,
      },
    });
}
