/**
 * Preflight check before linking the bot to a server.
 *
 * Verifies credentials, database reachability, and the two privileged gateway
 * intents — then prints the invite URL. Checking intents matters because
 * Discord lets a bot connect happily without them and simply never delivers
 * message or member events, which looks like a broken bot rather than a
 * missing checkbox.
 *
 *   pnpm --filter bot doctor
 */
import { resolve } from "node:path";
import { existsSync } from "node:fs";

const rootEnv = resolve(import.meta.dirname, "../../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

let failures = 0;
let warnings = 0;

function pass(label: string, detail?: string): void {
  console.log(`  \x1b[32mOK\x1b[0m    ${label}${detail ? ` \x1b[90m${detail}\x1b[0m` : ""}`);
}
function fail(label: string, fix: string): void {
  failures++;
  console.log(`  \x1b[31mFAIL\x1b[0m  ${label}\n        \x1b[90m→ ${fix}\x1b[0m`);
}
function warn(label: string, detail: string): void {
  warnings++;
  console.log(`  \x1b[33mWARN\x1b[0m  ${label}\n        \x1b[90m→ ${detail}\x1b[0m`);
}

function value(name: string): string | null {
  const raw = process.env[name];
  if (!raw || raw.trim() === "") return null;
  return raw.trim();
}

console.log("\n\x1b[1mCredentials\x1b[0m");

const clientId = value("DISCORD_CLIENT_ID");
const clientSecret = value("DISCORD_CLIENT_SECRET");
const botToken = value("DISCORD_BOT_TOKEN");
const databaseUrl = value("DATABASE_URL");
const authSecret = value("AUTH_SECRET");

if (clientId) pass("DISCORD_CLIENT_ID", clientId);
else fail("DISCORD_CLIENT_ID is empty", "Developer Portal → your app → General Information → Application ID");

if (clientSecret) pass("DISCORD_CLIENT_SECRET");
else fail("DISCORD_CLIENT_SECRET is empty", "Developer Portal → OAuth2 → Client Secret → Reset Secret");

if (botToken) pass("DISCORD_BOT_TOKEN");
else fail("DISCORD_BOT_TOKEN is empty", "Developer Portal → Bot → Reset Token");

if (authSecret) pass("AUTH_SECRET");
else fail("AUTH_SECRET is empty", "Run: openssl rand -base64 32");

if (databaseUrl) pass("DATABASE_URL");
else fail("DATABASE_URL is empty", "Copy .env.example to .env");

// Stripe is only needed for memberships — the bot links to a server without it.
const stripeKey = value("STRIPE_SECRET_KEY");
if (!stripeKey) {
  warn(
    "STRIPE_SECRET_KEY is empty",
    "Only needed to sell memberships. Everything else works without it.",
  );
} else {
  pass("STRIPE_SECRET_KEY");
}

console.log("\n\x1b[1mDatabase\x1b[0m");

if (databaseUrl) {
  try {
    // `sql` comes from `db`, which re-exports drizzle's helpers — the bot has
    // no direct drizzle-orm dependency of its own.
    const { db, sql } = await import("db");
    const result = await db.execute(
      sql`SELECT count(*)::int AS tables FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    const tables = Number((result as unknown as Array<{ tables: number }>)[0]?.tables ?? 0);

    if (tables === 0) {
      fail("Connected, but no tables found", "Run: pnpm db:migrate");
    } else {
      pass("Connected", `${tables} tables`);
    }
  } catch (error) {
    fail(
      `Cannot connect: ${(error as Error).message.split("\n")[0]}`,
      "Is Postgres running? Start it, then run: pnpm db:migrate",
    );
  }
}

console.log("\n\x1b[1mDiscord application\x1b[0m");

if (botToken) {
  const response = await fetch("https://discord.com/api/v10/users/@me", {
    headers: { Authorization: `Bot ${botToken}` },
  }).catch(() => null);

  if (!response) {
    fail("Could not reach Discord", "Check your internet connection.");
  } else if (response.status === 401) {
    fail("Bot token rejected (401)", "Reset the token in the Developer Portal and update .env");
  } else if (!response.ok) {
    fail(`Discord returned ${response.status}`, "Check the token in .env");
  } else {
    const user = (await response.json()) as { username: string; id: string };
    pass("Bot token valid", `${user.username} (${user.id})`);

    if (clientId && user.id !== clientId) {
      fail(
        "DISCORD_CLIENT_ID does not match the bot token",
        `Token belongs to application ${user.id}. Update DISCORD_CLIENT_ID to match.`,
      );
    }

    // Privileged intents. The application endpoint reports the flags, which is
    // the only way to catch this before the bot silently does nothing.
    const appResponse = await fetch("https://discord.com/api/v10/applications/@me", {
      headers: { Authorization: `Bot ${botToken}` },
    }).catch(() => null);

    if (appResponse?.ok) {
      const app = (await appResponse.json()) as { flags?: number };
      const flags = app.flags ?? 0;

      // GATEWAY_MESSAGE_CONTENT = 1 << 18, _LIMITED = 1 << 19
      // GATEWAY_GUILD_MEMBERS   = 1 << 14, _LIMITED = 1 << 15
      const messageContent = (flags & (1 << 18)) !== 0 || (flags & (1 << 19)) !== 0;
      const guildMembers = (flags & (1 << 14)) !== 0 || (flags & (1 << 15)) !== 0;

      if (messageContent) pass("Message Content intent enabled");
      else
        fail(
          "Message Content intent is OFF",
          "Developer Portal → Bot → Privileged Gateway Intents → enable MESSAGE CONTENT INTENT. Without it, XP and auto-mod never fire.",
        );

      if (guildMembers) pass("Server Members intent enabled");
      else
        fail(
          "Server Members intent is OFF",
          "Developer Portal → Bot → Privileged Gateway Intents → enable SERVER MEMBERS INTENT. Without it, welcomes and anti-raid never fire.",
        );
    } else {
      warn("Could not read application flags", "Verify both privileged intents manually.");
    }
  }
}

console.log("\n\x1b[1mNext step\x1b[0m");

if (failures > 0) {
  console.log(
    `\n  \x1b[31m${failures} problem${failures === 1 ? "" : "s"} to fix\x1b[0m` +
      (warnings ? ` (plus ${warnings} warning${warnings === 1 ? "" : "s"})` : "") +
      "\n",
  );
  process.exit(1);
}

const permissions = "1101659374102";
const invite =
  `https://discord.com/oauth2/authorize?client_id=${clientId}` +
  `&scope=bot+applications.commands&permissions=${permissions}`;

console.log("\n  Everything checks out. Invite the bot with this link:\n");
console.log(`  \x1b[36m${invite}\x1b[0m\n`);
console.log("  Then register the slash commands for your test server:\n");
console.log("  \x1b[90mpnpm --filter bot deploy-commands <serverId>\x1b[0m\n");
console.log(
  "  \x1b[90m(right-click your server in Discord → Copy Server ID;\n" +
    "   needs Developer Mode on in Settings → Advanced)\x1b[0m\n",
);

if (warnings > 0) {
  console.log(`  \x1b[33m${warnings} warning${warnings === 1 ? "" : "s"} above — not blocking.\x1b[0m\n`);
}

process.exit(0);
