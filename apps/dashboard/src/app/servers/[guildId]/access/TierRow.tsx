"use client";

import { useTransition } from "react";
import { useToast } from "@/components/Toast";
import { Badge, buttonClass, cx } from "@/components/ui";
import { archiveTier, restoreTier } from "./actions";

export interface TierSummary {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  currency: string;
  interval: "month" | "year" | "once";
  trialDays: number;
  discordRoleId: string;
  active: boolean;
}

function formatPrice(cents: number, currency: string, interval: string): string {
  const amount = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
  return interval === "once" ? `${amount} once` : `${amount}/${interval === "month" ? "mo" : "yr"}`;
}

/**
 * One membership tier.
 *
 * Archiving is reversible — existing subscribers keep their role and billing —
 * so it gets the Undo toast rather than a confirmation modal. Modals stay
 * reserved for genuinely irreversible actions, per the UI principles.
 */
export function TierRow({
  guildId,
  tier,
  roleName,
  subscribers,
}: {
  guildId: string;
  tier: TierSummary;
  roleName: string;
  subscribers: number;
}) {
  const [pending, startTransition] = useTransition();
  const toast = useToast();

  function archive() {
    startTransition(async () => {
      const result = await archiveTier(guildId, tier.id);
      if (!result.ok) {
        toast({ message: result.error ?? "Could not archive that tier.", tone: "danger" });
        return;
      }
      toast({
        message: `“${tier.name}” archived. Existing subscribers keep their role.`,
        tone: "neutral",
        onUndo: () => {
          startTransition(async () => {
            await restoreTier(guildId, tier.id);
          });
        },
      });
    });
  }

  function restore() {
    startTransition(async () => {
      const result = await restoreTier(guildId, tier.id);
      toast(
        result.ok
          ? { message: `“${tier.name}” is live again.`, tone: "success" }
          : { message: result.error ?? "Could not restore that tier.", tone: "danger" },
      );
    });
  }

  return (
    <div
      className={cx(
        "rounded-[8px] border border-border bg-surface-nav p-4",
        !tier.active && "opacity-60",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-content">{tier.name}</h3>
            <span className="text-sm font-bold text-content-muted">
              {formatPrice(tier.priceCents, tier.currency, tier.interval)}
            </span>
            {tier.interval === "once" && <Badge tone="blurple">Lifetime</Badge>}
            {tier.trialDays > 0 && <Badge tone="success">{tier.trialDays}-day trial</Badge>}
            {!tier.active && <Badge tone="neutral">Archived</Badge>}
          </div>

          {tier.description && (
            <p className="mt-1.5 text-sm text-content-faint">{tier.description}</p>
          )}

          <p className="mt-2 text-xs text-content-faint">
            Grants <span className="text-content-muted">@{roleName}</span> ·{" "}
            {subscribers} active {subscribers === 1 ? "member" : "members"}
          </p>
        </div>

        <button
          type="button"
          disabled={pending}
          onClick={tier.active ? archive : restore}
          className={buttonClass(tier.active ? "secondary" : "success", "sm")}
        >
          {tier.active ? "Archive" : "Restore"}
        </button>
      </div>
    </div>
  );
}
