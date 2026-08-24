/**
 * Thin wrapper over the Discord REST API.
 *
 * Two callers with different credentials: user-token calls (what servers can
 * *this person* configure) and bot-token calls (roles, channels, member data).
 */

const API = "https://discord.com/api/v10";

/** MANAGE_GUILD — the permission Discord itself requires to change settings. */
const MANAGE_GUILD = 1n << 5n;
/** ADMINISTRATOR implies every other permission. */
const ADMINISTRATOR = 1n << 3n;

export interface DiscordGuildSummary {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  permissions: string;
}

export interface DiscordRole {
  id: string;
  name: string;
  color: number;
  position: number;
  managed: boolean;
}

export interface DiscordChannel {
  id: string;
  name: string;
  /** 0 text, 2 voice, 4 category, 5 announcement, 15 forum. */
  type: number;
  position: number;
  parent_id: string | null;
}

class DiscordApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "DiscordApiError";
  }
}

async function request<T>(path: string, token: string, kind: "Bearer" | "Bot"): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    headers: { Authorization: `${kind} ${token}` },
    // Discord data changes often enough that caching would show stale roles.
    cache: "no-store",
  });

  if (!response.ok) {
    throw new DiscordApiError(
      `Discord API ${path} failed: ${response.status} ${await response.text()}`,
      response.status,
    );
  }
  return (await response.json()) as T;
}

/** Servers the signed-in user belongs to. */
export function fetchUserGuilds(accessToken: string) {
  return request<DiscordGuildSummary[]>("/users/@me/guilds", accessToken, "Bearer");
}

/** True when the user may configure this guild. */
export function canManageGuild(guild: DiscordGuildSummary): boolean {
  if (guild.owner) return true;
  const permissions = BigInt(guild.permissions);
  return (permissions & ADMINISTRATOR) === ADMINISTRATOR || (permissions & MANAGE_GUILD) === MANAGE_GUILD;
}

/** Only the servers the user can actually administer. */
export async function fetchManageableGuilds(accessToken: string) {
  const guilds = await fetchUserGuilds(accessToken);
  return guilds.filter(canManageGuild);
}

function botToken(): string {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) throw new Error("DISCORD_BOT_TOKEN is not set.");
  return token;
}

export async function fetchGuildRoles(guildId: string): Promise<DiscordRole[]> {
  const roles = await request<DiscordRole[]>(`/guilds/${guildId}/roles`, botToken(), "Bot");
  return roles
    .filter((role) => role.name !== "@everyone" && !role.managed)
    .sort((a, b) => b.position - a.position);
}

export async function fetchGuildChannels(guildId: string): Promise<DiscordChannel[]> {
  const channels = await request<DiscordChannel[]>(`/guilds/${guildId}/channels`, botToken(), "Bot");
  return channels.sort((a, b) => a.position - b.position);
}

/** Text channels only — what a "post messages here" picker should offer. */
export async function fetchTextChannels(guildId: string) {
  const channels = await fetchGuildChannels(guildId);
  return channels.filter((channel) => channel.type === 0 || channel.type === 5);
}

/** Whether the bot is currently in the guild. Drives the "Add to Discord" CTA. */
export async function isBotInGuild(guildId: string): Promise<boolean> {
  try {
    await request(`/guilds/${guildId}`, botToken(), "Bot");
    return true;
  } catch (error) {
    if (error instanceof DiscordApiError && (error.status === 403 || error.status === 404)) {
      return false;
    }
    throw error;
  }
}

export function guildIconUrl(id: string, icon: string | null, size = 128): string | null {
  if (!icon) return null;
  const extension = icon.startsWith("a_") ? "gif" : "png";
  return `https://cdn.discordapp.com/icons/${id}/${icon}.${extension}?size=${size}`;
}

export function userAvatarUrl(id: string, avatar: string | null, size = 128): string {
  if (!avatar) {
    // Default avatar index for the post-discriminator username system.
    const index = Number((BigInt(id) >> 22n) % 6n);
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
  }
  const extension = avatar.startsWith("a_") ? "gif" : "png";
  return `https://cdn.discordapp.com/avatars/${id}/${avatar}.${extension}?size=${size}`;
}

/** OAuth URL for adding the bot, with the permissions the modules need. */
export function botInviteUrl(guildId?: string): string {
  const params = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID ?? "",
    scope: "bot applications.commands",
    // Manage Roles, Kick, Ban, Manage Channels, Manage Messages, Send Messages,
    // Embed Links, Attach Files, Read History, Moderate Members, Manage Events.
    permissions: "1101659374102",
  });
  if (guildId) {
    params.set("guild_id", guildId);
    params.set("disable_guild_select", "true");
  }
  return `https://discord.com/oauth2/authorize?${params}`;
}

export { DiscordApiError };
