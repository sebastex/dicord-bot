/**
 * Applies pending migrations.
 *
 * Uses drizzle-orm's migrator directly rather than `drizzle-kit migrate`: the
 * CLI's spinner does not terminate cleanly on Windows, leaving migrations
 * unapplied. This exits with a real status code, so CI can depend on it.
 */
import "./load-env";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

// max:1 — migrations must run on a single connection, in order.
const client = postgres(connectionString, { max: 1 });

try {
  console.log(`Applying migrations from ${migrationsFolder} ...`);
  await migrate(drizzle(client), { migrationsFolder });
  console.log("Migrations applied.");
  await client.end();
  process.exit(0);
} catch (error) {
  console.error("Migration failed:", error);
  await client.end({ timeout: 5 });
  process.exit(1);
}
