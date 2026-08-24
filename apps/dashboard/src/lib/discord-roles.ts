/**
 * Role changes made from the dashboard/webhooks, using the bot token.
 *
 * The bot process owns the gateway connection; these are plain REST calls, so
 * the dashboard can grant a role the instant Stripe confirms a payment without
 * needing an IPC channel to the bot.
 */

const API = "https://discord.com/api/v10";

function botToken(): string {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) throw new Error("DISCORD_BOT_TOKEN is not set.");
  return token;
}

async function roleRequest(
  method: "PUT" | "DELETE",
  guildId: string,
  userId: string,
  roleId: string,
  reason: string,
): Promise<boolean> {
  const response = await fetch(
    `${API}/guilds/${guildId}/members/${userId}/roles/${roleId}`,
    {
      method,
      headers: {
        Authorization: `Bot ${botToken()}`,
        // Shows up in the server's own Discord audit log, so owners can see
        // why a role changed without opening our dashboard.
        "X-Audit-Log-Reason": reason.slice(0, 512),
      },
    },
  );

  // 404 means the member has left the server — not an error worth retrying.
  if (response.status === 404) return false;

  if (!response.ok) {
    console.error(
      `Discord role ${method} failed for ${userId} in ${guildId}: ${response.status} ${await response.text()}`,
    );
    return false;
  }
  return true;
}

export function grantRole(
  guildId: string,
  userId: string,
  roleId: string,
  reason: string,
): Promise<boolean> {
  return roleRequest("PUT", guildId, userId, roleId, reason);
}

export function revokeRole(
  guildId: string,
  userId: string,
  roleId: string,
  reason: string,
): Promise<boolean> {
  return roleRequest("DELETE", guildId, userId, roleId, reason);
}
