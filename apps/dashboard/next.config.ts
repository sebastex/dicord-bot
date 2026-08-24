import type { NextConfig } from "next";
import { resolve } from "node:path";
import { existsSync } from "node:fs";

/**
 * Load the monorepo-root .env so the dashboard, the bot, and drizzle all read
 * one file. Next only looks in its own directory by default, which would mean
 * keeping three copies of the same secrets in sync.
 *
 * `process.loadEnvFile` is built into Node 20.12+, so this needs no dependency.
 */
const rootEnv = resolve(import.meta.dirname, "../../.env");
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

const config: NextConfig = {
  // `db` is a workspace package shipped as TypeScript source, so Next has to
  // compile it rather than treat it as a prebuilt dependency.
  transpilePackages: ["db"],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "cdn.discordapp.com" },
      { protocol: "https", hostname: "media.discordapp.net" },
    ],
  },
};

export default config;
