import { resolve } from "node:path";
import { existsSync } from "node:fs";

/**
 * Loads the monorepo-root .env before anything reads process.env.
 *
 * Mirrors apps/bot/src/env.ts and apps/dashboard/next.config.ts — this
 * package's own scripts (migrate, smoke, set-plan) are invoked directly with
 * tsx rather than through an app that already loads the root file, so
 * without this DATABASE_URL is only ever set if the caller exported it by
 * hand.
 */
const rootEnv = resolve(import.meta.dirname, "../../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
