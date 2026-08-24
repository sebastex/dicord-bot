import { NextResponse, type NextRequest } from "next/server";
import { db, guilds, auditLog, eq } from "db";
import { requireGuildAccess } from "@/lib/guild";
import { exchangeConnectCode, accountCanCharge } from "@/lib/stripe";

/** Completes the Connect flow and stores the owner's account id. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const guildId = params.get("state");
  const error = params.get("error");

  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  if (error || !code || !guildId) {
    const target = guildId ? `/servers/${guildId}/integrations` : "/servers";
    return NextResponse.redirect(`${base}${target}?stripe=cancelled`);
  }

  // Re-verify permission: `state` came back from an external redirect.
  const { userId } = await requireGuildAccess(guildId);

  try {
    const accountId = await exchangeConnectCode(code);
    const chargesEnabled = await accountCanCharge(accountId);

    await db
      .update(guilds)
      .set({
        stripeAccountId: accountId,
        stripeChargesEnabled: chargesEnabled,
        updatedAt: new Date(),
      })
      .where(eq(guilds.id, guildId));

    await db.insert(auditLog).values({
      guildId,
      actorId: userId,
      action: "integration.connect",
      target: "stripe",
      diff: { accountId, chargesEnabled },
    });

    return NextResponse.redirect(`${base}/servers/${guildId}/integrations?stripe=connected`);
  } catch (err) {
    console.error("Stripe Connect callback failed:", err);
    return NextResponse.redirect(`${base}/servers/${guildId}/integrations?stripe=failed`);
  }
}
