"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, guilds, membershipTiers, memberSubscriptions, auditLog, eq, and, count } from "db";
import { requireGuildAccess } from "@/lib/guild";
import { createTierPrice } from "@/lib/stripe";

export interface ActionResult {
  ok: boolean;
  error?: string;
}

const tierSchema = z.object({
  name: z.string().trim().min(1, "Give the tier a name.").max(80),
  description: z.string().trim().max(500).optional(),
  // Collected as a decimal in the form, stored as minor units.
  price: z.coerce.number().min(1, "Price must be at least 1.").max(100_000),
  currency: z.string().length(3).default("usd"),
  interval: z.enum(["month", "year", "once"]),
  discordRoleId: z.string().min(1, "Pick the role buyers receive."),
  trialDays: z.coerce.number().int().min(0).max(90).default(0),
});

/**
 * Creates a membership tier, along with its Stripe product and price on the
 * owner's connected account.
 *
 * Stripe is the source of truth for pricing from here on — we only keep the
 * ids needed to start a Checkout session.
 */
export async function createTier(guildId: string, formData: FormData): Promise<ActionResult> {
  const { guild, userId } = await requireGuildAccess(guildId);

  if (!guild.stripeAccountId || !guild.stripeChargesEnabled) {
    return { ok: false, error: "Connect Stripe before creating a membership tier." };
  }

  const parsed = tierSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") || undefined,
    price: formData.get("price"),
    currency: (formData.get("currency") as string) || "usd",
    interval: formData.get("interval"),
    discordRoleId: formData.get("discordRoleId"),
    trialDays: formData.get("trialDays") || 0,
  });

  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  }

  const input = parsed.data;
  // A one-time purchase has no trial to speak of.
  const trialDays = input.interval === "once" ? 0 : input.trialDays;
  const priceCents = Math.round(input.price * 100);

  let stripeIds: { productId: string; priceId: string };
  try {
    stripeIds = await createTierPrice({
      accountId: guild.stripeAccountId,
      name: input.name,
      description: input.description ?? null,
      priceCents,
      currency: input.currency.toLowerCase(),
      interval: input.interval,
    });
  } catch (error) {
    console.error("Stripe price creation failed:", error);
    return { ok: false, error: "Stripe rejected that tier. Check your account and try again." };
  }

  const [position] = await db
    .select({ value: count() })
    .from(membershipTiers)
    .where(eq(membershipTiers.guildId, guildId));

  const [created] = await db
    .insert(membershipTiers)
    .values({
      guildId,
      name: input.name,
      description: input.description ?? null,
      priceCents,
      currency: input.currency.toLowerCase(),
      interval: input.interval,
      trialDays,
      discordRoleId: input.discordRoleId,
      stripeProductId: stripeIds.productId,
      stripePriceId: stripeIds.priceId,
      position: position?.value ?? 0,
    })
    .returning();

  await db.insert(auditLog).values({
    guildId,
    actorId: userId,
    action: "tier.create",
    target: created.id,
    diff: { after: { name: input.name, priceCents, interval: input.interval } },
  });

  revalidatePath(`/servers/${guildId}/access`);
  return { ok: true };
}

/**
 * Retires a tier.
 *
 * Deliberately a soft delete: existing subscribers keep their role and their
 * Stripe subscription keeps billing until they cancel. Hard-deleting the row
 * would orphan those subscriptions and strip paying members of access.
 */
export async function archiveTier(guildId: string, tierId: string): Promise<ActionResult> {
  const { userId } = await requireGuildAccess(guildId);

  const [subscribers] = await db
    .select({ value: count() })
    .from(memberSubscriptions)
    .where(
      and(
        eq(memberSubscriptions.guildId, guildId),
        eq(memberSubscriptions.tierId, tierId),
        eq(memberSubscriptions.status, "active"),
      ),
    );

  await db
    .update(membershipTiers)
    .set({ active: false, updatedAt: new Date() })
    .where(and(eq(membershipTiers.id, tierId), eq(membershipTiers.guildId, guildId)));

  await db.insert(auditLog).values({
    guildId,
    actorId: userId,
    action: "tier.archive",
    target: tierId,
    diff: { activeSubscribersAtArchive: subscribers?.value ?? 0 },
  });

  revalidatePath(`/servers/${guildId}/access`);
  return { ok: true };
}

/** Brings an archived tier back onto the join page. */
export async function restoreTier(guildId: string, tierId: string): Promise<ActionResult> {
  const { userId } = await requireGuildAccess(guildId);

  await db
    .update(membershipTiers)
    .set({ active: true, updatedAt: new Date() })
    .where(and(eq(membershipTiers.id, tierId), eq(membershipTiers.guildId, guildId)));

  await db.insert(auditLog).values({
    guildId,
    actorId: userId,
    action: "tier.restore",
    target: tierId,
    diff: {},
  });

  revalidatePath(`/servers/${guildId}/access`);
  return { ok: true };
}
