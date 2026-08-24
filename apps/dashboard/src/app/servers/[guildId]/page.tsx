import {
  count,
  eq,
  and,
  gte,
  db,
  members,
  membershipTiers,
  storeItems,
  integrations,
  memberSubscriptions,
  MODULE_PLAN,
  planAllows,
  type ModuleKey,
} from "db";
import { requireGuildAccess } from "@/lib/guild";
import { PageHeader, Card } from "@/components/ui";
import { ModuleCard } from "@/components/ModuleCard";
import { SetupChecklist, type ChecklistStep } from "@/components/SetupChecklist";

export const dynamic = "force-dynamic";

const MODULES: Array<{
  key: ModuleKey;
  name: string;
  description: string;
  icon: string;
  path?: string;
}> = [
  {
    key: "moderation",
    name: "Moderation",
    description: "Anti-nuke, anti-raid, and auto-mod. Protects the server out of the box.",
    icon: "🛡️",
    path: "/moderation",
  },
  {
    key: "welcome",
    name: "Welcome",
    description: "Greet new members and hand out join roles automatically.",
    icon: "👋",
    path: "/branding",
  },
  {
    key: "store",
    name: "Store",
    description: "Sell roles and perks for your server's own currency.",
    icon: "🛍️",
    path: "/economy",
  },
  {
    key: "memberships",
    name: "Memberships",
    description: "Sell subscription and one-time roles directly, paid out to your Stripe.",
    icon: "💳",
    path: "/access",
  },
  {
    key: "levels",
    name: "Levels & XP",
    description: "Reward activity with XP, levels, and automatic role milestones.",
    icon: "📈",
    path: "/economy",
  },
  {
    key: "economy",
    name: "Economy",
    description: "A branded currency members earn through activity and daily claims.",
    icon: "🪙",
    path: "/economy",
  },
  {
    key: "jobs",
    name: "Jobs",
    description: "Cooldown-based income so the currency has a steady, fair source.",
    icon: "⛏️",
    path: "/economy",
  },
  {
    key: "giveaways",
    name: "Giveaways",
    description: "Run prize draws funded by you or entered with currency.",
    icon: "🎁",
    path: "/economy",
  },
  {
    key: "tickets",
    name: "Tickets",
    description: "Private support threads with transcripts saved to the dashboard.",
    icon: "🎟️",
    path: "/tickets",
  },
  {
    key: "events",
    name: "Events",
    description: "Scheduled events with RSVPs and automatic reminders.",
    icon: "📅",
    path: "/events",
  },
];

export default async function OverviewPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  const { guild, settings } = await requireGuildAccess(guildId);

  // One round-trip per stat, run together — these all back the status lines
  // the UI doc asks for ("on/off, # configured, last activity").
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000);
  const [
    [memberStats],
    [tierStats],
    [storeStats],
    [integrationStats],
    [subscriberStats],
  ] = await Promise.all([
    db.select({ value: count() }).from(members).where(eq(members.guildId, guildId)),
    db
      .select({ value: count() })
      .from(membershipTiers)
      .where(and(eq(membershipTiers.guildId, guildId), eq(membershipTiers.active, true))),
    db
      .select({ value: count() })
      .from(storeItems)
      .where(and(eq(storeItems.guildId, guildId), eq(storeItems.active, true))),
    db.select({ value: count() }).from(integrations).where(eq(integrations.guildId, guildId)),
    db
      .select({ value: count() })
      .from(memberSubscriptions)
      .where(
        and(eq(memberSubscriptions.guildId, guildId), eq(memberSubscriptions.status, "active")),
      ),
  ]);

  const activeMembers = await db
    .select({ value: count() })
    .from(members)
    .where(and(eq(members.guildId, guildId), gte(members.lastActiveAt, thirtyDaysAgo)));

  const status: Partial<Record<ModuleKey, string>> = {
    memberships: tierStats.value > 0 ? `${tierStats.value} tier(s) live` : "No tiers yet",
    store: storeStats.value > 0 ? `${storeStats.value} item(s) listed` : "No items yet",
  };

  const steps: ChecklistStep[] = [
    {
      id: "stripe",
      label: "Connect Stripe",
      description: "Required before you can sell memberships. Payouts go straight to you.",
      done: Boolean(guild.stripeAccountId && guild.stripeChargesEnabled),
      href: `/servers/${guildId}/integrations`,
    },
    {
      id: "tier",
      label: "Create your first membership tier",
      description: "Pick a price and the Discord role buyers receive.",
      done: tierStats.value > 0,
      href: `/servers/${guildId}/access`,
    },
    {
      id: "welcome",
      label: "Customise your welcome message",
      description: "Set what new members see when they join.",
      done: settings.welcome.channelId !== null,
      href: `/servers/${guildId}/branding`,
    },
    {
      id: "moderation",
      label: "Set a moderation log channel",
      description: "Where protection alerts and auto-mod actions are reported.",
      done: settings.moderation.logChannelId !== null,
      href: `/servers/${guildId}/moderation`,
    },
  ];

  return (
    <>
      <PageHeader
        title="Overview"
        description="Every module in one place. Toggle what you need — changes save as you make them."
      />

      <SetupChecklist steps={steps} />

      <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Members" value={memberStats.value} />
        <Stat label="Active (30d)" value={activeMembers[0].value} />
        <Stat label="Subscribers" value={subscriberStats.value} />
        <Stat label="Integrations" value={integrationStats.value} />
      </div>

      <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-content-faint">
        Modules
      </h2>
      <div className="grid gap-3 lg:grid-cols-2">
        {MODULES.map((module) => (
          <ModuleCard
            key={module.key}
            guildId={guildId}
            moduleKey={module.key}
            name={module.name}
            description={module.description}
            icon={module.icon}
            enabled={settings.modules[module.key]}
            status={status[module.key]}
            href={module.path ? `/servers/${guildId}${module.path}` : undefined}
            lockedBehind={
              planAllows(guild.plan, MODULE_PLAN[module.key])
                ? null
                : (MODULE_PLAN[module.key] as "pro" | "premium")
            }
          />
        ))}
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card className="p-4">
      <p className="text-xs uppercase tracking-wide text-content-faint">{label}</p>
      <p className="mt-1 text-2xl font-bold text-content">{value.toLocaleString()}</p>
    </Card>
  );
}
