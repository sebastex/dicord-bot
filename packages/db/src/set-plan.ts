/**
 * Sets a guild's plan — a development shortcut.
 *
 * A new guild starts on `free`, which gates Levels, Economy, Jobs, Giveaways,
 * and Memberships behind `pro`, and Tickets and Events behind `premium`. In
 * production the plan is set by the platform's own Stripe subscription; while
 * testing there is no such subscription, so this flips it directly.
 *
 *   pnpm set-plan <guildId> <free|pro|premium>
 */
import "./load-env";
import { db } from "./client";
import { guilds } from "./schema/index";
import { eq } from "drizzle-orm";
import type { Plan } from "./types";

const PLANS: Plan[] = ["free", "pro", "premium"];

const [guildId, plan] = process.argv.slice(2);

if (!guildId || !plan) {
  console.error("Usage: pnpm set-plan <guildId> <free|pro|premium>");
  process.exit(1);
}

if (!PLANS.includes(plan as Plan)) {
  console.error(`Unknown plan "${plan}". Expected one of: ${PLANS.join(", ")}`);
  process.exit(1);
}

const [updated] = await db
  .update(guilds)
  .set({ plan: plan as Plan, updatedAt: new Date() })
  .where(eq(guilds.id, guildId))
  .returning({ id: guilds.id, name: guilds.name, plan: guilds.plan });

if (!updated) {
  console.error(
    `No guild ${guildId} on record.\n` +
      "The row is created the first time you open that server in the dashboard, " +
      "or when the bot joins it. Do that first, then re-run.",
  );
  process.exit(1);
}

console.log(`${updated.name} is now on the ${updated.plan} plan.`);

// The bot caches guild config for 30s, so a plan change lands within that.
console.log("The bot picks this up within 30 seconds; refresh the dashboard to see it.");
process.exit(0);
