import Stripe from "stripe";

/**
 * Stripe Connect (Standard).
 *
 * Owners connect their own Stripe account through the same OAuth pattern used
 * for Patreon/Twitch/YouTube. Charges are created *on their account* with an
 * application fee for us, which means:
 *   - we never hold funds, so there is no payout engine to build
 *   - Stripe handles the owner's KYC on their own account, not in our UI
 *   - subscriptions, trials, coupons, proration, and the customer portal are
 *     all native Stripe objects rather than billing logic we maintain
 */

let client: Stripe | null = null;

export function stripe(): Stripe {
  if (client) return client;

  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set.");

  client = new Stripe(key, {
    // Pinned to the version this SDK was built against, so a Stripe-side
    // upgrade cannot silently change webhook payload shapes underneath us.
    apiVersion: "2026-07-29.dahlia",
    appInfo: { name: "Discord Community Platform" },
  });
  return client;
}

/** Platform fee in basis points (250 = 2.5%). */
export function platformFeeBps(): number {
  const raw = Number(process.env.PLATFORM_FEE_BPS ?? "250");
  return Number.isFinite(raw) && raw >= 0 ? raw : 250;
}

export function applicationFee(amountCents: number): number {
  return Math.round((amountCents * platformFeeBps()) / 10_000);
}

/** Where Stripe returns the owner after the Connect OAuth flow. */
export function connectRedirectUri(): string {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return `${base}/api/stripe/connect/callback`;
}

/**
 * URL that starts the Connect OAuth flow.
 *
 * `state` carries the guild id so the callback knows which server to attach
 * the account to; it is signed by being unguessable and single-use in practice
 * because the callback verifies the caller still administers that guild.
 */
export function connectAuthorizeUrl(state: string): string {
  const clientId = process.env.STRIPE_CONNECT_CLIENT_ID;
  if (!clientId) throw new Error("STRIPE_CONNECT_CLIENT_ID is not set.");

  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    scope: "read_write",
    redirect_uri: connectRedirectUri(),
    state,
  });
  return `https://connect.stripe.com/oauth/authorize?${params}`;
}

/** Exchanges the OAuth code for the connected account id. */
export async function exchangeConnectCode(code: string): Promise<string> {
  const response = await stripe().oauth.token({
    grant_type: "authorization_code",
    code,
  });

  const accountId = response.stripe_user_id;
  if (!accountId) throw new Error("Stripe did not return a connected account id.");
  return accountId;
}

/** Whether the connected account can actually take payments yet. */
export async function accountCanCharge(accountId: string): Promise<boolean> {
  const account = await stripe().accounts.retrieve(accountId);
  return account.charges_enabled === true;
}

/**
 * Creates the product + price for a membership tier on the owner's account.
 *
 * One-time tiers get a one-off price; recurring tiers get a monthly or yearly
 * one. Stripe owns the billing schedule from here on.
 */
export async function createTierPrice(options: {
  accountId: string;
  name: string;
  description?: string | null;
  priceCents: number;
  currency: string;
  interval: "month" | "year" | "once";
}): Promise<{ productId: string; priceId: string }> {
  const stripeClient = stripe();
  const account = { stripeAccount: options.accountId };

  const product = await stripeClient.products.create(
    {
      name: options.name,
      description: options.description ?? undefined,
    },
    account,
  );

  const price = await stripeClient.prices.create(
    {
      product: product.id,
      unit_amount: options.priceCents,
      currency: options.currency,
      ...(options.interval === "once"
        ? {}
        : { recurring: { interval: options.interval } }),
    },
    account,
  );

  return { productId: product.id, priceId: price.id };
}

/**
 * Hosted Checkout session for a membership.
 *
 * `client_reference_id` carries the Discord user id so the webhook can map the
 * payment back to a member without a session of its own.
 */
export async function createCheckoutSession(options: {
  accountId: string;
  priceId: string;
  mode: "payment" | "subscription";
  guildId: string;
  discordUserId: string;
  tierId: string;
  priceCents: number;
  trialDays: number;
  successUrl: string;
  cancelUrl: string;
}): Promise<string> {
  const fee = applicationFee(options.priceCents);

  const session = await stripe().checkout.sessions.create(
    {
      mode: options.mode,
      line_items: [{ price: options.priceId, quantity: 1 }],
      success_url: options.successUrl,
      cancel_url: options.cancelUrl,
      client_reference_id: options.discordUserId,
      // Read back on every webhook for this session and its invoices.
      metadata: {
        guildId: options.guildId,
        discordUserId: options.discordUserId,
        tierId: options.tierId,
      },
      ...(options.mode === "subscription"
        ? {
            subscription_data: {
              ...(options.trialDays > 0 ? { trial_period_days: options.trialDays } : {}),
              application_fee_percent: platformFeeBps() / 100,
              metadata: {
                guildId: options.guildId,
                discordUserId: options.discordUserId,
                tierId: options.tierId,
              },
            },
          }
        : {
            payment_intent_data: {
              application_fee_amount: fee,
              metadata: {
                guildId: options.guildId,
                discordUserId: options.discordUserId,
                tierId: options.tierId,
              },
            },
          }),
    },
    { stripeAccount: options.accountId },
  );

  if (!session.url) throw new Error("Stripe did not return a Checkout URL.");
  return session.url;
}

/**
 * Stripe's hosted Customer Portal — the whole of member self-serve management
 * (update card, cancel, receipts) in one API call, with no billing UI of ours.
 */
export async function createPortalSession(options: {
  accountId: string;
  customerId: string;
  returnUrl: string;
}): Promise<string> {
  const session = await stripe().billingPortal.sessions.create(
    { customer: options.customerId, return_url: options.returnUrl },
    { stripeAccount: options.accountId },
  );
  return session.url;
}
