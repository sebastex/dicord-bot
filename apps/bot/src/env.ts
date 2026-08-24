import { resolve } from "node:path";
import { existsSync } from "node:fs";

/**
 * Load the monorepo-root .env before anything reads process.env, so the bot,
 * the dashboard, and drizzle all share one file.
 */
const rootEnv = resolve(import.meta.dirname, "../../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Copy .env.example to .env and fill it in.`);
  return value;
}

export const env = {
  discordToken: required("DISCORD_BOT_TOKEN"),
  discordClientId: required("DISCORD_CLIENT_ID"),
  databaseUrl: required("DATABASE_URL"),
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
};
