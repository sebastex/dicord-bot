/**
 * End-to-end check of the data layer against a real Postgres.
 *
 * Not a unit-test suite — it exercises the paths that are easy to get subtly
 * wrong (conditional balance updates, the ledger staying in step with the
 * denormalised balance, per-guild sequential case numbers) and cleans up after
 * itself.
 *
 *   pnpm --filter db smoke
 */
import "./load-env";
import { db } from "./client";
import {
  guilds,
  members,
  currencyLedger,
  storeItems,
  storePurchases,
  moderationCases,
} from "./schema/index";
import { DEFAULT_SETTINGS } from "./types";
import { eq, and, sql, desc } from "drizzle-orm";

const GUILD_ID = "smoke-test-guild";
const USER_ID = "smoke-test-user";

let failures = 0;

function check(label: string, condition: boolean, detail?: unknown): void {
  if (condition) {
    console.log(`  PASS  ${label}`);
  } else {
    failures++;
    console.error(`  FAIL  ${label}${detail === undefined ? "" : ` — got ${JSON.stringify(detail)}`}`);
  }
}

async function cleanup(): Promise<void> {
  // Cascades remove members, ledger rows, store items, and cases.
  await db.delete(guilds).where(eq(guilds.id, GUILD_ID));
}

/** Mirrors the conditional-update pattern the bot uses for spending currency. */
async function spend(amount: number): Promise<number | null> {
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(members)
      .set({ balance: sql`${members.balance} - ${amount}` })
      .where(
        and(
          eq(members.guildId, GUILD_ID),
          eq(members.userId, USER_ID),
          sql`${members.balance} >= ${amount}`,
        ),
      )
      .returning({ balance: members.balance });

    if (!updated) return null;

    await tx.insert(currencyLedger).values({
      guildId: GUILD_ID,
      userId: USER_ID,
      amount: -amount,
      balanceAfter: updated.balance,
      reason: "store_purchase",
    });

    return updated.balance;
  });
}

async function main(): Promise<void> {
  console.log("Cleaning any leftover fixtures ...");
  await cleanup();

  console.log("\nguild + settings");
  await db.insert(guilds).values({
    id: GUILD_ID,
    name: "Smoke Test",
    ownerId: USER_ID,
    settings: DEFAULT_SETTINGS,
  });
  const [guild] = await db.select().from(guilds).where(eq(guilds.id, GUILD_ID));
  check("guild inserted", guild?.id === GUILD_ID);
  check("plan defaults to free", guild?.plan === "free", guild?.plan);
  check(
    "settings JSONB round-trips",
    guild?.settings.economy.currencyName === "coins",
    guild?.settings.economy.currencyName,
  );
  check(
    "moderation is on by default",
    guild?.settings.modules.moderation === true,
    guild?.settings.modules.moderation,
  );

  console.log("\nmember + balance");
  await db.insert(members).values({ guildId: GUILD_ID, userId: USER_ID, balance: 500 });
  const [member] = await db
    .select()
    .from(members)
    .where(and(eq(members.guildId, GUILD_ID), eq(members.userId, USER_ID)));
  check("member inserted with balance", member?.balance === 500, member?.balance);

  console.log("\nspending guards");
  const afterValid = await spend(200);
  check("valid spend succeeds", afterValid === 300, afterValid);

  const afterOverdraw = await spend(10_000);
  check("overdraw is refused", afterOverdraw === null, afterOverdraw);

  const [balanceNow] = await db
    .select({ balance: members.balance })
    .from(members)
    .where(and(eq(members.guildId, GUILD_ID), eq(members.userId, USER_ID)));
  check("balance unchanged after refused spend", balanceNow?.balance === 300, balanceNow?.balance);

  const ledger = await db
    .select()
    .from(currencyLedger)
    .where(eq(currencyLedger.guildId, GUILD_ID));
  check("ledger has exactly one entry", ledger.length === 1, ledger.length);
  check("ledger balanceAfter matches", ledger[0]?.balanceAfter === 300, ledger[0]?.balanceAfter);

  console.log("\nstore");
  const [item] = await db
    .insert(storeItems)
    .values({
      guildId: GUILD_ID,
      name: "VIP role",
      price: 100,
      type: "role",
      payload: { roleId: "123" },
      stock: 1,
    })
    .returning();
  check("store item created", item?.name === "VIP role");
  check("payload JSONB round-trips", (item?.payload as { roleId: string }).roleId === "123");

  await db.insert(storePurchases).values({
    guildId: GUILD_ID,
    userId: USER_ID,
    itemId: item.id,
    pricePaid: item.price,
  });
  const purchases = await db
    .select()
    .from(storePurchases)
    .where(eq(storePurchases.guildId, GUILD_ID));
  check("purchase recorded", purchases.length === 1, purchases.length);

  console.log("\nmoderation case numbering");
  for (const reason of ["first", "second", "third"]) {
    await db.insert(moderationCases).values({
      guildId: GUILD_ID,
      userId: USER_ID,
      action: "automod_delete",
      source: "automod",
      reason,
      caseNumber: sql`(
        SELECT COALESCE(MAX(${moderationCases.caseNumber}), 0) + 1
        FROM ${moderationCases}
        WHERE ${moderationCases.guildId} = ${GUILD_ID}
      )`,
    });
  }
  const cases = await db
    .select()
    .from(moderationCases)
    .where(eq(moderationCases.guildId, GUILD_ID))
    .orderBy(desc(moderationCases.caseNumber));
  check("three cases recorded", cases.length === 3, cases.length);
  check(
    "case numbers are sequential per guild",
    cases.map((c) => c.caseNumber).join(",") === "3,2,1",
    cases.map((c) => c.caseNumber),
  );

  console.log("\ncascade delete");
  await cleanup();
  const remainingMembers = await db
    .select()
    .from(members)
    .where(eq(members.guildId, GUILD_ID));
  const remainingLedger = await db
    .select()
    .from(currencyLedger)
    .where(eq(currencyLedger.guildId, GUILD_ID));
  check("members cascade-deleted", remainingMembers.length === 0, remainingMembers.length);
  check("ledger cascade-deleted", remainingLedger.length === 0, remainingLedger.length);

  console.log(
    failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) FAILED.`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

try {
  await main();
} catch (error) {
  console.error("Smoke test threw:", error);
  await cleanup().catch(() => {});
  process.exit(1);
}
