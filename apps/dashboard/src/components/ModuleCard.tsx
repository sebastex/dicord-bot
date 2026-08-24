"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Toggle } from "./Toggle";
import { useToast } from "./Toast";
import { Badge, cx } from "./ui";
import { toggleModule } from "@/app/actions";

export interface ModuleCardProps {
  guildId: string;
  moduleKey: string;
  name: string;
  description: string;
  icon: string;
  enabled: boolean;
  /** Set when the guild's plan doesn't cover this module. */
  lockedBehind: "pro" | "premium" | null;
  /** At-a-glance status, e.g. "3 role rewards". */
  status?: string;
  href?: string;
}

/**
 * One module on the single-page overview.
 *
 * The toggle is optimistic: it flips immediately and syncs in the background,
 * with an Undo toast rather than a confirmation dialog. If the server rejects
 * the change, the switch rolls back and the toast explains why.
 */
export function ModuleCard({
  guildId,
  moduleKey,
  name,
  description,
  icon,
  enabled,
  lockedBehind,
  status,
  href,
}: ModuleCardProps) {
  const [on, setOn] = useState(enabled);
  const [pending, startTransition] = useTransition();
  const toast = useToast();

  function apply(next: boolean, { announce = true }: { announce?: boolean } = {}) {
    setOn(next);
    startTransition(async () => {
      const result = await toggleModule(guildId, moduleKey, next);

      if (!result.ok) {
        setOn(!next);
        toast({ message: result.error ?? "Could not save that change.", tone: "danger" });
        return;
      }

      if (announce) {
        toast({
          message: `${name} ${next ? "enabled" : "disabled"}.`,
          tone: "success",
          // Undo re-applies the inverse without chaining another toast.
          onUndo: () => apply(!next, { announce: false }),
        });
      }
    });
  }

  const locked = lockedBehind !== null;

  return (
    <div
      className={cx(
        "rounded-[8px] border bg-surface-nav p-4 transition-colors duration-[150ms]",
        on && !locked ? "border-border-strong" : "border-border",
        locked && "opacity-70",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden className="text-xl leading-none mt-0.5">
            {icon}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {href && !locked ? (
                <Link
                  href={href}
                  className="text-sm font-semibold text-content hover:underline"
                >
                  {name}
                </Link>
              ) : (
                <span className="text-sm font-semibold text-content">{name}</span>
              )}
              {locked && <Badge tone="blurple">{lockedBehind}</Badge>}
            </div>
            <p className="mt-1 text-sm text-content-faint">{description}</p>
            {status && !locked && (
              <p className="mt-2 text-xs text-content-faint">{status}</p>
            )}
          </div>
        </div>

        <Toggle
          checked={on && !locked}
          onChange={apply}
          disabled={locked || pending}
          busy={pending}
          label={`${on ? "Disable" : "Enable"} ${name}`}
        />
      </div>

      {locked && (
        <p className="mt-3 border-t border-border pt-3 text-xs text-content-faint">
          Available on the{" "}
          <Link href={`/servers/${guildId}/billing`} className="text-link hover:underline">
            {lockedBehind} plan
          </Link>
          .
        </p>
      )}
    </div>
  );
}
