import NextAuth, { type DefaultSession } from "next-auth";
import Discord from "next-auth/providers/discord";
import { db, users } from "db";

declare module "next-auth" {
  interface Session {
    discordId: string;
    /** Needed to list the user's guilds on their behalf. */
    accessToken?: string;
    error?: "RefreshFailed";
    user: DefaultSession["user"];
  }
}

const DISCORD_TOKEN_URL = "https://discord.com/api/v10/oauth2/token";

/**
 * Discord access tokens last ~7 days. Refreshing keeps an owner signed in
 * across sessions instead of silently failing to list their servers.
 */
async function refreshDiscordToken(refreshToken: string) {
  const response = await fetch(DISCORD_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID!,
      client_secret: process.env.DISCORD_CLIENT_SECRET!,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  });

  if (!response.ok) throw new Error(`Discord token refresh failed: ${response.status}`);

  return (await response.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Discord({
      clientId: process.env.DISCORD_CLIENT_ID,
      clientSecret: process.env.DISCORD_CLIENT_SECRET,
      // `guilds` lets us show which servers the user can configure.
      authorization: { params: { scope: "identify email guilds" } },
    }),
  ],
  // JWT sessions mean no adapter tables and no session lookups on every
  // request — one less moving part than a database session strategy.
  session: { strategy: "jwt" },
  trustHost: true,
  pages: { signIn: "/" },
  callbacks: {
    async jwt({ token, account, profile }) {
      // Initial sign-in: capture the Discord tokens and cache the profile.
      if (account && profile) {
        token.discordId = profile.id as string;
        token.accessToken = account.access_token;
        token.refreshToken = account.refresh_token;
        token.expiresAt = account.expires_at
          ? account.expires_at * 1000
          : Date.now() + 604_800_000;

        await db
          .insert(users)
          .values({
            id: profile.id as string,
            username: (profile.username as string) ?? "unknown",
            globalName: (profile.global_name as string) ?? null,
            avatar: (profile.avatar as string) ?? null,
            email: (profile.email as string) ?? null,
          })
          .onConflictDoUpdate({
            target: users.id,
            set: {
              username: (profile.username as string) ?? "unknown",
              globalName: (profile.global_name as string) ?? null,
              avatar: (profile.avatar as string) ?? null,
              updatedAt: new Date(),
            },
          });

        return token;
      }

      // Still valid (60s of slack) — nothing to do.
      if (typeof token.expiresAt === "number" && Date.now() < token.expiresAt - 60_000) {
        return token;
      }

      if (!token.refreshToken) return { ...token, error: "RefreshFailed" };

      try {
        const refreshed = await refreshDiscordToken(token.refreshToken as string);
        return {
          ...token,
          accessToken: refreshed.access_token,
          refreshToken: refreshed.refresh_token ?? token.refreshToken,
          expiresAt: Date.now() + refreshed.expires_in * 1000,
          error: undefined,
        };
      } catch {
        // Surfaced to the UI so it can prompt a fresh sign-in rather than
        // rendering an empty server list and looking broken.
        return { ...token, error: "RefreshFailed" };
      }
    },

    async session({ session, token }) {
      session.discordId = token.discordId as string;
      session.accessToken = token.accessToken as string | undefined;
      session.error = token.error as "RefreshFailed" | undefined;
      if (session.user) session.user.id = token.discordId as string;
      return session;
    },
  },
});
