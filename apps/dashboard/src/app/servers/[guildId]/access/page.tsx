import Link from "next/link";
import {
  db,
  membershipTiers,
  memberSubscriptions,
  eq,
  and,
  asc,
  count,
  inArray,
} from "db";
import { requireGuildAccess } from "@/lib/guild";
import { fetchGuildRoles } from "@/lib/discord";
import { PageHeader, Section, Card, Badge, EmptyState, buttonClass } from "@/components/ui";
import { TierForm } from "./TierForm";
import { TierRow } from "./TierRow";

export const dynamic = "force-dynamic";

export default async function AccessPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId);

  const stripeReady = Boolean(guild.stripeAccountId && guild.stripeChargesEnabled);

  const tiers = await db
    .select()
    .from(membershipTiers)
    .where(eq(membershipTiers.guildId, guildId))
    .orderBy(asc(membershipTiers.position), asc(membershipTiers.priceCents));

  // Subscriber counts per tier, for the at-a-glance status the UI doc asks for.
  const counts = tiers.length
    ? await db
        .select({ tierId: memberSubscriptions.tierId, value: count() })
        .from(memberSubscriptions)
        .where(
          and(
            eq(memberSubscriptions.guildId, guildId),
            inArray(memberSubscriptions.status, ["active", "trialing", "lifetime"]),
          ),
        )
        .groupBy(memberSubscriptions.tierId)
    : [];
  const countByTier = new Map(counts.map((row) => [row.tierId, row.value]));

  // Roles the bot can actually assign. Anything above it in the hierarchy
  // would fail at grant time, so it should not be offered.
  const roles = await fetchGuildRoles(guildId).catch(() => []);

  const active = tiers.filter((tier) => tier.active);
  const archived = tiers.filter((tier) => !tier.active);

  return (
    <>
      <PageHeader
        title="Roles &amp; Access"
        description="Sell membership roles directly. Payments go to your own Stripe account — we never hold your money."
        action={
          stripeReady ? (
            <Link
              href={`/join/${guildId}`}
              target="_blank"
              className={buttonClass("secondary", "md")}
            >
              View join page
            </Link>
          ) : undefined
        }
      />

      {!stripeReady ? (
        <Card className="mb-8 p-6">
          <h2 className="text-sm font-bold text-content">Connect Stripe first</h2>
          <p className="mt-2 max-w-xl text-sm text-content-faint">
            Membership payments are processed on your own Stripe account. Connecting takes about a
            minute, and payouts go straight to your bank — not through us.
          </p>
          <Link
            href={`/api/stripe/connect?guildId=${guildId}`}
            className={buttonClass("primary", "md", "mt-4")}
          >
            Connect Stripe
          </Link>
        </Card>
      ) : (
        <Section
          title="Membership tiers"
          description="Each tier grants a Discord role for as long as the member keeps paying."
        >
          {active.length === 0 ? (
            <EmptyState
              title="No tiers yet"
              description="Create your first membership tier below. Members will see it in the join page and with the /subscribe command."
            />
          ) : (
            <ul className="space-y-3">
              {active.map((tier) => (
                <TierRow
                  key={tier.id}
                  guildId={guildId}
                  tier={{
                    id: tier.id,
                    name: tier.name,
                    description: tier.description,
                    priceCents: tier.priceCents,
                    currency: tier.currency,
                    interval: tier.interval,
                    trialDays: tier.trialDays,
                    discordRoleId: tier.discordRoleId,
                    active: tier.active,
                  }}
                  roleName={roles.find((role) => role.id === tier.discordRoleId)?.name ?? "unknown role"}
                  subscribers={countByTier.get(tier.id) ?? 0}
                />
              ))}
            </ul>
          )}
        </Section>
      )}

      {stripeReady && (
        <Section
          title="Create a tier"
          description="Pick a price and the role buyers receive. Everything else is handled by Stripe."
        >
          <Card className="p-5">
            <TierForm guildId={guildId} roles={roles} />
          </Card>
        </Section>
      )}

      {archived.length > 0 && (
        <Section
          title="Archived"
          description="Hidden from the join page. Existing subscribers keep their role until they cancel."
        >
          <ul className="space-y-2">
            {archived.map((tier) => (
              <li key={tier.id}>
                <TierRow
                  guildId={guildId}
                  tier={{
                    id: tier.id,
                    name: tier.name,
                    description: tier.description,
                    priceCents: tier.priceCents,
                    currency: tier.currency,
                    interval: tier.interval,
                    trialDays: tier.trialDays,
                    discordRoleId: tier.discordRoleId,
                    active: tier.active,
                  }}
                  roleName={roles.find((role) => role.id === tier.discordRoleId)?.name ?? "unknown role"}
                  subscribers={countByTier.get(tier.id) ?? 0}
                />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
