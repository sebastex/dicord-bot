import { dirname, resolve } from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Loads the monorepo-root .env before anything reads process.env.
 *
 * Mirrors apps/bot/src/env.ts and apps/dashboard/next.config.ts — this
 * package's own entry-point scripts (migrate, smoke, set-plan) are invoked
 * directly with tsx rather than through an app that already loads the root
 * file, so without this DATABASE_URL is only ever set if the caller
 * exported it by hand.
 *
 * Only import this from those entry points, never from client.ts: both the
 * dashboard (next.config.ts) and the bot (env.ts) already load the root
 * .env earlier in the same process, and `import.meta.dirname` is undefined
 * inside Next's bundled SSR modules, which would crash on every request.
 *
 * `import.meta.dirname` is unset in some bundled contexts, so fall back to
 * deriving it from `import.meta.url`.
 */
const here = import.meta.dirname ?? dirname(fileURLToPath(import.meta.url));
const rootEnv = resolve(here, "../../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
