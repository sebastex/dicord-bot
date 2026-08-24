import { notFound } from "next/navigation";
import Image from "next/image";
import { db, guilds, membershipTiers, memberSubscriptions, eq, and, asc, inArray } from "db";
import { auth, signIn } from "@/lib/auth";
import { guildIconUrl } from "@/lib/discord";
import { startCheckout } from "./actions";
import { Badge, buttonClass } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * Public membership page — the member-facing surface.
 *
 * Per the UI principles this is deliberately *not* a scaled-down owner
 * dashboard: no sidebar, no admin chrome, and mobile-first, because members
 * almost always arrive from a link tapped inside the Discord mobile app.
 */
function formatPrice(cents: number, currency: string, interval: string): string {
  const amount = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
  return interval === "once" ? amount : `${amount}/${interval === "month" ? "mo" : "yr"}`;
}

export default async function JoinPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  const session = await auth();

  const [guild] = await db.select().from(guilds).where(eq(guilds.id, guildId)).limit(1);
  if (!guild || !guild.stripeChargesEnabled) notFound();

  const tiers = await db
    .select()
    .from(membershipTiers)
    .where(and(eq(membershipTiers.guildId, guildId), eq(membershipTiers.active, true)))
    .orderBy(asc(membershipTiers.position), asc(membershipTiers.priceCents));

  if (tiers.length === 0) notFound();

  // Mark anything the signed-in member already holds.
  const owned = session?.discordId
    ? await db
        .select({ tierId: memberSubscriptions.tierId })
        .from(memberSubscriptions)
        .where(
          and(
            eq(memberSubscriptions.guildId, guildId),
            eq(memberSubscriptions.userId, session.discordId),
            inArray(memberSubscriptions.status, ["active", "trialing", "lifetime"]),
          ),
        )
    : [];
  const ownedIds = new Set(owned.map((row) => row.tierId));

  const icon = guildIconUrl(guild.id, guild.icon, 128);

  return (
    <main className="mx-auto min-h-screen w-full max-w-lg px-5 py-10">
      <header className="mb-8 text-center">
        {icon ? (
          <Image
            src={icon}
            alt=""
            width={64}
            height={64}
            className="mx-auto mb-4 h-16 w-16 rounded-full"
          />
        ) : (
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-surface-raised text-lg font-bold text-content-muted">
            {guild.name.slice(0, 2).toUpperCase()}
          </div>
        )}
        <h1 className="text-xl font-bold text-content">{guild.name}</h1>
        <p className="mt-1 text-sm text-content-faint">Choose a membership to support the server.</p>
      </header>

      {!session ? (
        <form
          action={async () => {
            "use server";
            await signIn("discord", { redirectTo: `/join/${guildId}` });
          }}
        >
          <button type="submit" className={buttonClass("primary", "lg", "w-full")}>
            Sign in with Discord to continue
          </button>
          <p className="mt-3 text-center text-xs text-content-faint">
            We need to know who you are so your role lands on the right account.
          </p>
        </form>
      ) : (
        <ul className="space-y-3">
          {tiers.map((tier) => {
            const hasTier = ownedIds.has(tier.id);
            return (
              <li
                key={tier.id}
                className="rounded-[8px] border border-border bg-surface-nav p-5"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-base font-semibold text-content">{tier.name}</h2>
                  <span className="shrink-0 text-base font-bold text-content">
                    {formatPrice(tier.priceCents, tier.currency, tier.interval)}
                  </span>
                </div>

                {tier.description && (
                  <p className="mt-2 text-sm text-content-faint">{tier.description}</p>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {tier.interval === "once" && <Badge tone="blurple">Lifetime</Badge>}
                  {tier.trialDays > 0 && (
                    <Badge tone="success">{tier.trialDays}-day free trial</Badge>
                  )}
                </div>

                {hasTier ? (
                  <p className="mt-4 text-sm font-medium text-success">
                    You already have this membership.
                  </p>
                ) : (
                  <form action={startCheckout} className="mt-4">
                    <input type="hidden" name="guildId" value={guildId} />
                    <input type="hidden" name="tierId" value={tier.id} />
                    <button type="submit" className={buttonClass("primary", "md", "w-full")}>
                      {tier.interval === "once" ? "Buy" : "Subscribe"}
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-8 text-center text-xs text-content-faint">
        Payments are processed by Stripe on behalf of {guild.name}. Cancel any time with
        <code className="mx-1 rounded bg-surface-raised px-1 py-0.5">/manage</code>
        in Discord.
      </p>
    </main>
  );
}
