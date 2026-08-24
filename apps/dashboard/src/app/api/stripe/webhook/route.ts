import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import {
  db,
  guilds,
  memberSubscriptions,
  membershipTiers,
  eq,
  and,
  type SubscriptionStatus,
} from "db";
import { stripe } from "@/lib/stripe";
import { grantRole, revokeRole } from "@/lib/discord-roles";

/**
 * Stripe webhook.
 *
 * Connect events arrive here for every connected account, with `event.account`
 * naming which one. The handler is deliberately small: Stripe owns billing
 * state, and our job is only to keep Discord roles in step with it.
 *
 * Everything here must be idempotent — Stripe retries, and will happily
 * deliver the same event twice.
 */

// Raw body is required for signature verification, so no body parsing.
export const dynamic = "force-dynamic";

const RELEVANT = new Set<string>([
  "checkout.session.completed",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.payment_failed",
  "charge.dispute.created",
  "charge.refunded",
  "account.updated",
]);

/** Stripe subscription status -> ours. */
function mapStatus(status: Stripe.Subscription.Status): SubscriptionStatus {
  switch (status) {
    case "trialing":
      return "trialing";
    case "active":
      return "active";
    case "past_due":
      return "past_due";
    case "unpaid":
      return "unpaid";
    case "canceled":
      return "canceled";
    default:
      return "incomplete";
  }
}

/** Statuses that should leave the member holding their role. */
const KEEPS_ACCESS: SubscriptionStatus[] = ["active", "trialing", "lifetime", "past_due"];

export async function POST(request: NextRequest) {
  const signature = request.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!signature || !secret) {
    return NextResponse.json({ error: "Missing signature or secret." }, { status: 400 });
  }

  const payload = await request.text();

  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(payload, signature, secret);
  } catch (error) {
    // A bad signature means this did not come from Stripe. Never process it.
    console.error("Stripe webhook signature verification failed:", error);
    return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
  }

  if (!RELEVANT.has(event.type)) {
    return NextResponse.json({ received: true, ignored: event.type });
  }

  try {
    await handle(event);
  } catch (error) {
    // Returning 500 asks Stripe to retry, which is what we want for a
    // transient database failure.
    console.error(`Stripe webhook ${event.type} failed:`, error);
    return NextResponse.json({ error: "Handler failed." }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}

async function handle(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case "account.updated":
      return onAccountUpdated(event.data.object as Stripe.Account);
    case "checkout.session.completed":
      return onCheckoutCompleted(event.data.object as Stripe.Checkout.Session);
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return onSubscriptionChanged(event.data.object as Stripe.Subscription);
    case "invoice.payment_failed":
      return onPaymentFailed(event.data.object as Stripe.Invoice);
    case "charge.dispute.created":
      return onDispute(event.data.object as Stripe.Dispute);
    case "charge.refunded":
      return onRefund(event.data.object as Stripe.Charge);
  }
}

/** Marks the guild ready to sell once Stripe enables charges. */
async function onAccountUpdated(account: Stripe.Account): Promise<void> {
  await db
    .update(guilds)
    .set({ stripeChargesEnabled: account.charges_enabled === true, updatedAt: new Date() })
    .where(eq(guilds.stripeAccountId, account.id));
}

/** A member completed checkout — record it and grant the role. */
async function onCheckoutCompleted(session: Stripe.Checkout.Session): Promise<void> {
  const { guildId, discordUserId, tierId } = (session.metadata ?? {}) as Record<string, string>;
  if (!guildId || !discordUserId || !tierId) return;

  const [tier] = await db
    .select()
    .from(membershipTiers)
    .where(eq(membershipTiers.id, tierId))
    .limit(1);
  if (!tier) return;

  const isSubscription = session.mode === "subscription";
  const status: SubscriptionStatus = isSubscription ? "active" : "lifetime";

  // Keyed on the Stripe subscription id where there is one, so a retried
  // webhook updates the same row instead of inserting a duplicate.
  const existing = session.subscription
    ? await db
        .select({ id: memberSubscriptions.id })
        .from(memberSubscriptions)
        .where(eq(memberSubscriptions.stripeSubscriptionId, String(session.subscription)))
        .limit(1)
    : [];

  if (existing.length > 0) {
    await db
      .update(memberSubscriptions)
      .set({ status, updatedAt: new Date() })
      .where(eq(memberSubscriptions.id, existing[0].id));
  } else {
    await db.insert(memberSubscriptions).values({
      guildId,
      userId: discordUserId,
      tierId,
      stripeSubscriptionId: session.subscription ? String(session.subscription) : null,
      stripeCustomerId: session.customer ? String(session.customer) : null,
      stripePaymentIntentId: session.payment_intent ? String(session.payment_intent) : null,
      status,
    });
  }

  await grantRole(guildId, discordUserId, tier.discordRoleId, "Membership purchased");
}

/** Subscription renewed, cancelled, or lapsed. */
async function onSubscriptionChanged(subscription: Stripe.Subscription): Promise<void> {
  const status = mapStatus(subscription.status);
  const periodEnd = subscription.items.data[0]?.current_period_end;

  const [row] = await db
    .update(memberSubscriptions)
    .set({
      status,
      currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      updatedAt: new Date(),
    })
    .where(eq(memberSubscriptions.stripeSubscriptionId, subscription.id))
    .returning();

  if (!row) return;
  await syncRole(row.guildId, row.userId, row.tierId, status, "Subscription status changed");
}

/**
 * Payment failed.
 *
 * The role is deliberately left in place: Stripe's Smart Retries will attempt
 * the charge again, and pulling access on the first failure punishes an expired
 * card. The role is only removed once Stripe gives up and the subscription
 * moves to `unpaid`/`canceled`, which arrives as a subscription event.
 */
async function onPaymentFailed(invoice: Stripe.Invoice): Promise<void> {
  const subscriptionId = (invoice as unknown as { subscription?: string }).subscription;
  if (!subscriptionId) return;

  await db
    .update(memberSubscriptions)
    .set({ status: "past_due", updatedAt: new Date() })
    .where(eq(memberSubscriptions.stripeSubscriptionId, String(subscriptionId)));
}

/**
 * A chargeback. This is the one piece of genuinely custom billing logic the
 * spec calls for: a disputed lifetime role must never silently stay assigned.
 */
async function onDispute(dispute: Stripe.Dispute): Promise<void> {
  const paymentIntentId = dispute.payment_intent ? String(dispute.payment_intent) : null;
  if (!paymentIntentId) return;

  const [row] = await db
    .update(memberSubscriptions)
    .set({
      status: "disputed",
      revokedAt: new Date(),
      revokedReason: "payment disputed",
      updatedAt: new Date(),
    })
    .where(eq(memberSubscriptions.stripePaymentIntentId, paymentIntentId))
    .returning();

  if (!row) return;
  await syncRole(row.guildId, row.userId, row.tierId, "disputed", "Payment disputed");
}

/** A refund revokes access the same way a dispute does. */
async function onRefund(charge: Stripe.Charge): Promise<void> {
  if (!charge.refunded) return;
  const paymentIntentId = charge.payment_intent ? String(charge.payment_intent) : null;
  if (!paymentIntentId) return;

  const [row] = await db
    .update(memberSubscriptions)
    .set({
      status: "refunded",
      revokedAt: new Date(),
      revokedReason: "payment refunded",
      updatedAt: new Date(),
    })
    .where(eq(memberSubscriptions.stripePaymentIntentId, paymentIntentId))
    .returning();

  if (!row) return;
  await syncRole(row.guildId, row.userId, row.tierId, "refunded", "Payment refunded");
}

/** Adds or removes the tier's role to match the subscription status. */
async function syncRole(
  guildId: string,
  userId: string,
  tierId: string,
  status: SubscriptionStatus,
  reason: string,
): Promise<void> {
  const [tier] = await db
    .select({ roleId: membershipTiers.discordRoleId })
    .from(membershipTiers)
    .where(and(eq(membershipTiers.id, tierId), eq(membershipTiers.guildId, guildId)))
    .limit(1);
  if (!tier) return;

  if (KEEPS_ACCESS.includes(status)) {
    await grantRole(guildId, userId, tier.roleId, reason);
  } else {
    await revokeRole(guildId, userId, tier.roleId, reason);
  }
}
