import "./load-env";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error(
    "DATABASE_URL is not set. Copy .env.example to .env and start Postgres with `pnpm db:up`.",
  );
}

/**
 * Reuse the connection across hot reloads. Next.js re-evaluates modules on
 * every change in dev, which otherwise opens a new pool each time until
 * Postgres refuses connections.
 */
const globalForDb = globalThis as unknown as { __dcpSql?: postgres.Sql };

const client =
  globalForDb.__dcpSql ??
  postgres(connectionString, {
    max: 10,
    idle_timeout: 20,
    // Drizzle handles its own prepared statements; disabling here keeps the
    // driver compatible with connection poolers (PgBouncer, Supabase, ...).
    prepare: false,
  });

if (process.env.NODE_ENV !== "production") globalForDb.__dcpSql = client;

export const db = drizzle(client, { schema });
export { schema };
export type Database = typeof db;
