import type { Message, GuildMember } from "discord.js";
import type { ModerationSettings } from "db";
import { recordCase, logToChannel } from "./moderation";

/**
 * Auto-moderation: spam, invites, links, and banned words.
 *
 * Deliberately reactive and stateless-on-disk — the spec puts this in the free
 * tier precisely because it costs almost nothing to run. The only state is a
 * short in-memory window of recent messages per member.
 */

interface RecentMessage {
  content: string;
  at: number;
}

/** guildId:userId -> recent messages, trimmed to the spam window. */
const recent = new Map<string, RecentMessage[]>();
const SPAM_WINDOW_MS = 10_000;

const INVITE_PATTERN = /(discord\.(gg|io|me|li)|discordapp\.com\/invite)\/[a-z0-9-]+/i;
const LINK_PATTERN = /https?:\/\/([^\s/]+)/gi;

export type AutoModVerdict =
  | { action: "none" }
  | { action: "delete"; reason: string; detail?: string };

/** Members with an exempt role, or who can manage messages, bypass auto-mod. */
function isExempt(member: GuildMember, settings: ModerationSettings): boolean {
  if (member.permissions.has("ManageMessages")) return true;
  return settings.autoMod.exemptRoleIds.some((roleId) => member.roles.cache.has(roleId));
}

export function evaluate(message: Message, settings: ModerationSettings): AutoModVerdict {
  const config = settings.autoMod;
  if (!config.enabled) return { action: "none" };
  if (config.exemptChannelIds.includes(message.channelId)) return { action: "none" };
  if (message.member && isExempt(message.member, settings)) return { action: "none" };

  const content = message.content ?? "";

  if (config.blockInvites && INVITE_PATTERN.test(content)) {
    return { action: "delete", reason: "Discord invite link" };
  }

  if (config.blockLinks) {
    const matches = [...content.matchAll(LINK_PATTERN)];
    const disallowed = matches.find(([, host]) => {
      const hostname = host.toLowerCase().replace(/^www\./, "");
      return !config.allowedDomains.some(
        (domain) => hostname === domain.toLowerCase() || hostname.endsWith(`.${domain.toLowerCase()}`),
      );
    });
    if (disallowed) {
      return { action: "delete", reason: "Link not on the allow list", detail: disallowed[1] };
    }
  }

  if (config.bannedWords.length > 0) {
    const normalised = content.toLowerCase();
    const hit = config.bannedWords.find((word) => normalised.includes(word.toLowerCase()));
    if (hit) return { action: "delete", reason: "Blocked word" };
  }

  if (config.spamMessageThreshold > 0) {
    const key = `${message.guildId}:${message.author.id}`;
    const now = Date.now();
    const window = (recent.get(key) ?? []).filter((entry) => now - entry.at < SPAM_WINDOW_MS);
    window.push({ content, at: now });
    recent.set(key, window);

    // Repeats of the same text are the signal, not raw message rate — a fast
    // conversation should not be punished.
    const identical = window.filter((entry) => entry.content === content).length;
    if (identical >= config.spamMessageThreshold) {
      recent.set(key, []);
      return { action: "delete", reason: "Repeated message spam" };
    }
  }

  return { action: "none" };
}

/** Applies a verdict: delete the message, record a case, notify the log channel. */
export async function enforce(message: Message, verdict: AutoModVerdict): Promise<void> {
  if (verdict.action !== "delete" || !message.guild) return;

  await message.delete().catch(() => {
    // Already deleted, or we lack Manage Messages — nothing to recover from.
  });

  await recordCase({
    guildId: message.guild.id,
    userId: message.author.id,
    action: "automod_delete",
    source: "automod",
    reason: verdict.reason,
    meta: {
      channelId: message.channelId,
      detail: verdict.detail,
      // Truncated: the log is for context, not full message archival.
      content: message.content?.slice(0, 500),
    },
  });

  await logToChannel(message.guild, {
    title: "Message removed",
    description: `<@${message.author.id}> in <#${message.channelId}>`,
    tone: "warn",
    fields: [{ name: "Reason", value: verdict.reason }],
  });
}

/** Clears the in-memory window. Called when a guild is removed. */
export function forgetGuild(guildId: string): void {
  for (const key of recent.keys()) {
    if (key.startsWith(`${guildId}:`)) recent.delete(key);
  }
}
