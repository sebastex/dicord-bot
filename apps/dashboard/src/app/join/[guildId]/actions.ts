"use server";

import { redirect } from "next/navigation";
import { db, guilds, membershipTiers, memberSubscriptions, eq, and, inArray } from "db";
import { auth } from "@/lib/auth";
import { createCheckoutSession, createPortalSession } from "@/lib/stripe";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

/**
 * Sends a member to Stripe Checkout for a membership tier.
 *
 * Everything is re-validated here rather than trusted from the form: the page
 * is public, so the tier id in the POST body is user input.
 */
export async function startCheckout(formData: FormData): Promise<void> {
  const guildId = String(formData.get("guildId") ?? "");
  const tierId = String(formData.get("tierId") ?? "");
  if (!guildId || !tierId) redirect(`/join/${guildId}?error=invalid`);

  const session = await auth();
  if (!session?.discordId) redirect(`/join/${guildId}`);

  const [guild] = await db.select().from(guilds).where(eq(guilds.id, guildId)).limit(1);
  if (!guild?.stripeAccountId || !guild.stripeChargesEnabled) {
    redirect(`/join/${guildId}?error=unavailable`);
  }

  const [tier] = await db
    .select()
    .from(membershipTiers)
    .where(
      and(
        eq(membershipTiers.id, tierId),
        eq(membershipTiers.guildId, guildId),
        eq(membershipTiers.active, true),
      ),
    )
    .limit(1);
  if (!tier?.stripePriceId) redirect(`/join/${guildId}?error=unavailable`);

  // Block double-purchase of a tier the member already holds.
  const existing = await db
    .select({ id: memberSubscriptions.id })
    .from(memberSubscriptions)
    .where(
      and(
        eq(memberSubscriptions.guildId, guildId),
        eq(memberSubscriptions.userId, session.discordId),
        eq(memberSubscriptions.tierId, tierId),
        inArray(memberSubscriptions.status, ["active", "trialing", "lifetime"]),
      ),
    )
    .limit(1);
  if (existing.length > 0) redirect(`/join/${guildId}?error=already_member`);

  const url = await createCheckoutSession({
    accountId: guild.stripeAccountId,
    priceId: tier.stripePriceId,
    mode: tier.interval === "once" ? "payment" : "subscription",
    guildId,
    discordUserId: session.discordId,
    tierId,
    priceCents: tier.priceCents,
    trialDays: tier.trialDays,
    successUrl: `${APP_URL}/join/${guildId}?success=1`,
    cancelUrl: `${APP_URL}/join/${guildId}`,
  });

  // redirect() throws, so it must sit outside the try above.
  redirect(url);
}

/**
 * Opens Stripe's hosted Customer Portal for the member's own subscription —
 * the whole of self-serve cancel/update, with no billing UI of ours.
 */
export async function openBillingPortal(guildId: string): Promise<void> {
  const session = await auth();
  if (!session?.discordId) redirect(`/join/${guildId}`);

  const [guild] = await db.select().from(guilds).where(eq(guilds.id, guildId)).limit(1);
  if (!guild?.stripeAccountId) redirect(`/join/${guildId}?error=unavailable`);

  const [subscription] = await db
    .select({ customerId: memberSubscriptions.stripeCustomerId })
    .from(memberSubscriptions)
    .where(
      and(
        eq(memberSubscriptions.guildId, guildId),
        eq(memberSubscriptions.userId, session.discordId),
      ),
    )
    .limit(1);

  if (!subscription?.customerId) redirect(`/join/${guildId}?error=no_membership`);

  const url = await createPortalSession({
    accountId: guild.stripeAccountId,
    customerId: subscription.customerId,
    returnUrl: `${APP_URL}/join/${guildId}`,
  });

  redirect(url);
}
