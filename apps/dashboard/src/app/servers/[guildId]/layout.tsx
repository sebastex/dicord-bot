import type { ReactNode } from "react";
import { planAllows, type Plan } from "db";
import { requireGuildAccess } from "@/lib/guild";
import { Sidebar, type NavItem } from "@/components/Sidebar";

/**
 * Sidebar structure straight from the UI principles doc. Multi-server
 * switching, staff roles, and a dedicated migration entry are deliberately
 * absent — they are deferred along with the features behind them.
 */
const NAV: Array<Omit<NavItem, "lockedBehind"> & { requires: Plan }> = [
  { href: "", label: "Overview", icon: "🏠", requires: "free" },
  { href: "/access", label: "Roles & Access", icon: "🎭", requires: "pro" },
  { href: "/moderation", label: "Moderation", icon: "🛡️", requires: "free" },
  { href: "/economy", label: "Levels & Economy", icon: "📈", requires: "pro" },
  { href: "/tickets", label: "Tickets", icon: "🎟️", requires: "premium" },
  { href: "/events", label: "Events", icon: "📅", requires: "premium" },
  { href: "/integrations", label: "Integrations", icon: "🔗", requires: "free" },
  { href: "/branding", label: "Branding", icon: "🎨", requires: "premium" },
  { href: "/analytics", label: "Analytics", icon: "📊", requires: "premium" },
  { href: "/billing", label: "Billing", icon: "⚙️", requires: "free" },
];

export default async function GuildLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId);

  const items: NavItem[] = NAV.map((item) => ({
    href: `/servers/${guildId}${item.href}`,
    label: item.label,
    icon: item.icon,
    lockedBehind: planAllows(guild.plan, item.requires)
      ? null
      : (item.requires as "pro" | "premium"),
  }));

  return (
    <div className="flex min-h-screen">
      <Sidebar items={items} guildName={guild.name} />
      <main className="min-w-0 flex-1 overflow-x-hidden px-8 py-8">{children}</main>
    </div>
  );
}
