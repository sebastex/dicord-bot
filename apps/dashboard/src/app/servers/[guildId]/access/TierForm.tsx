"use client";

import { useRef, useState, useTransition } from "react";
import { useToast } from "@/components/Toast";
import { buttonClass, cx } from "@/components/ui";
import { createTier } from "./actions";
import type { DiscordRole } from "@/lib/discord";

const field =
  "w-full rounded-[4px] bg-surface-input px-3 py-2 text-sm text-content-secondary " +
  "border border-transparent placeholder:text-content-faint " +
  "focus:border-blurple focus:outline-none transition-colors duration-[150ms]";

const label = "mb-1.5 block text-xs font-bold uppercase tracking-wide text-content-muted";

/**
 * Creating a membership tier.
 *
 * Labels are written in plain language rather than Stripe or Discord jargon —
 * "What buyers get" instead of "discordRoleId" — per the UI principles.
 */
export function TierForm({ guildId, roles }: { guildId: string; roles: DiscordRole[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [interval, setInterval] = useState<"month" | "year" | "once">("month");
  const [pending, startTransition] = useTransition();
  const toast = useToast();

  function submit(formData: FormData) {
    startTransition(async () => {
      const result = await createTier(guildId, formData);
      if (result.ok) {
        toast({ message: "Membership tier created.", tone: "success" });
        formRef.current?.reset();
        setInterval("month");
      } else {
        toast({ message: result.error ?? "Could not create that tier.", tone: "danger" });
      }
    });
  }

  if (roles.length === 0) {
    return (
      <p className="text-sm text-content-faint">
        This server has no roles the bot can assign. Create a role in Discord and make sure the
        bot&apos;s own role sits above it, then refresh.
      </p>
    );
  }

  return (
    <form ref={formRef} action={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="tier-name" className={label}>
            Tier name
          </label>
          <input
            id="tier-name"
            name="name"
            required
            maxLength={80}
            placeholder="Supporter"
            className={field}
          />
        </div>

        <div>
          <label htmlFor="tier-role" className={label}>
            What buyers get
          </label>
          <select id="tier-role" name="discordRoleId" required className={field}>
            <option value="">Choose a role…</option>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="tier-description" className={label}>
          Description <span className="font-normal text-content-faint">(optional)</span>
        </label>
        <textarea
          id="tier-description"
          name="description"
          rows={2}
          maxLength={500}
          placeholder="Early access to posts, a private channel, and monthly calls."
          className={cx(field, "resize-none")}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="tier-price" className={label}>
            Price
          </label>
          <input
            id="tier-price"
            name="price"
            type="number"
            min={1}
            step="0.01"
            required
            placeholder="5.00"
            className={field}
          />
        </div>

        <div>
          <label htmlFor="tier-currency" className={label}>
            Currency
          </label>
          <select id="tier-currency" name="currency" defaultValue="usd" className={field}>
            {["usd", "eur", "gbp", "cad", "aud"].map((code) => (
              <option key={code} value={code}>
                {code.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="tier-interval" className={label}>
            Billing
          </label>
          <select
            id="tier-interval"
            name="interval"
            value={interval}
            onChange={(event) => setInterval(event.target.value as typeof interval)}
            className={field}
          >
            <option value="month">Every month</option>
            <option value="year">Every year</option>
            <option value="once">One-time (keep forever)</option>
          </select>
        </div>
      </div>

      {/* A one-time purchase has nothing to trial, so the field only appears
          for recurring tiers rather than sitting there disabled. */}
      {interval !== "once" && (
        <div className="sm:max-w-[12rem]">
          <label htmlFor="tier-trial" className={label}>
            Free trial (days)
          </label>
          <input
            id="tier-trial"
            name="trialDays"
            type="number"
            min={0}
            max={90}
            defaultValue={0}
            className={field}
          />
        </div>
      )}

      <div className="flex items-center gap-3 border-t border-border pt-4">
        <button type="submit" disabled={pending} className={buttonClass("primary", "md")}>
          {pending ? "Creating…" : "Create tier"}
        </button>
        <p className="text-xs text-content-faint">
          Creates the product on your Stripe account. You can archive it later.
        </p>
      </div>
    </form>
  );
}
