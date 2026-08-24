"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

/**
 * Navigation, mirroring the information architecture in the UI principles doc.
 *
 * Deliberately flat — max one level, like Discord's own channel list. Items
 * gated behind a plan stay visible but marked, so the upgrade path is legible
 * instead of hidden.
 */
export interface NavItem {
  href: string;
  label: string;
  icon: string;
  /** Shown as a small tag when the guild's plan doesn't include it. */
  lockedBehind?: "pro" | "premium" | null;
}

export function Sidebar({ items, guildName }: { items: NavItem[]; guildName: string }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Dashboard sections"
      className="flex w-60 shrink-0 flex-col border-r border-border bg-surface-nav"
    >
      <div className="border-b border-border px-4 py-4">
        <p className="truncate text-sm font-bold text-content" title={guildName}>
          {guildName}
        </p>
      </div>

      <ul className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {items.map((item) => {
          // Exact match for the overview root; prefix match for sub-pages.
          const isRoot = item.href.split("/").length === 3;
          const active = isRoot ? pathname === item.href : pathname.startsWith(item.href);

          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "group flex items-center gap-2.5 rounded-[4px] px-2.5 py-1.5",
                  "text-sm transition-colors duration-[150ms]",
                  active
                    ? "bg-surface-raised text-content"
                    : "text-content-muted hover:bg-surface-raised/60 hover:text-content-secondary",
                )}
              >
                <span aria-hidden className="text-base leading-none">
                  {item.icon}
                </span>
                <span className="flex-1 truncate">{item.label}</span>
                {item.lockedBehind && (
                  <span className="rounded-[999px] bg-blurple/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-blurple">
                    {item.lockedBehind}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="border-t border-border p-2">
        <Link
          href="/servers"
          className="flex items-center gap-2.5 rounded-[4px] px-2.5 py-1.5 text-sm text-content-faint transition-colors duration-[150ms] hover:bg-surface-raised/60 hover:text-content-secondary"
        >
          <span aria-hidden>←</span> All servers
        </Link>
      </div>
    </nav>
  );
}
