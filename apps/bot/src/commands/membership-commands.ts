import {
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} from "discord.js";
import {
  db,
  membershipTiers,
  memberSubscriptions,
  guilds,
  eq,
  and,
  asc,
  inArray,
} from "db";
import type { Command } from "./types";
import { env } from "../env";

const BLURPLE = 0x5865f2;

/** Statuses that mean the member currently has access. */
const ACTIVE_STATUSES = ["active", "trialing", "lifetime"] as const;

function formatPrice(cents: number, currency: string, interval: string): string {
  const amount = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(cents / 100);
  return interval === "once" ? `${amount} once` : `${amount}/${interval}`;
}

export const subscribe: Command = {
  module: "memberships",
  data: new SlashCommandBuilder()
    .setName("subscribe")
    .setDescription("View and purchase this server's membership tiers"),
  async execute(interaction) {
    const guildId = interaction.guildId!;

    const [guild] = await db
      .select({ stripeReady: guilds.stripeChargesEnabled })
      .from(guilds)
      .where(eq(guilds.id, guildId))
      .limit(1);

    const tiers = await db
      .select()
      .from(membershipTiers)
      .where(and(eq(membershipTiers.guildId, guildId), eq(membershipTiers.active, true)))
      .orderBy(asc(membershipTiers.position), asc(membershipTiers.priceCents));

    if (tiers.length === 0 || !guild?.stripeReady) {
      await interaction.reply({
        content: "This server is not selling memberships yet.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // Anything the member already holds is marked rather than offered again.
    const existing = await db
      .select({ tierId: memberSubscriptions.tierId, status: memberSubscriptions.status })
      .from(memberSubscriptions)
      .where(
        and(
          eq(memberSubscriptions.guildId, guildId),
          eq(memberSubscriptions.userId, interaction.user.id),
          inArray(memberSubscriptions.status, [...ACTIVE_STATUSES]),
        ),
      );
    const ownedTierIds = new Set(existing.map((row) => row.tierId));

    const embed = new EmbedBuilder()
      .setColor(BLURPLE)
      .setTitle("Memberships")
      .setDescription(
        tiers
          .map((tier) => {
            const owned = ownedTierIds.has(tier.id) ? " · **you have this**" : "";
            const trial = tier.trialDays > 0 ? ` · ${tier.trialDays}-day free trial` : "";
            return `**${tier.name}** — ${formatPrice(tier.priceCents, tier.currency, tier.interval)}${trial}${owned}\n${tier.description ?? ""}`;
          })
          .join("\n\n"),
      )
      .setFooter({ text: "Payments are handled by Stripe. Cancel any time with /manage." });

    // Checkout lives in the dashboard: Discord cannot host a payment form, and
    // sending members to Stripe's own hosted page keeps card data away from us.
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setLabel("Choose a membership")
        .setStyle(ButtonStyle.Link)
        .setURL(`${env.appUrl}/join/${guildId}`),
    );

    await interaction.reply({
      embeds: [embed],
      components: [row],
      flags: MessageFlags.Ephemeral,
    });
  },
};

export const manage: Command = {
  module: "memberships",
  data: new SlashCommandBuilder()
    .setName("manage")
    .setDescription("View, update, or cancel your membership"),
  async execute(interaction) {
    const guildId = interaction.guildId!;

    const rows = await db
      .select({
        status: memberSubscriptions.status,
        currentPeriodEnd: memberSubscriptions.currentPeriodEnd,
        cancelAtPeriodEnd: memberSubscriptions.cancelAtPeriodEnd,
        tierName: membershipTiers.name,
        interval: membershipTiers.interval,
      })
      .from(memberSubscriptions)
      .innerJoin(membershipTiers, eq(memberSubscriptions.tierId, membershipTiers.id))
      .where(
        and(
          eq(memberSubscriptions.guildId, guildId),
          eq(memberSubscriptions.userId, interaction.user.id),
        ),
      );

    const active = rows.filter((row) =>
      (ACTIVE_STATUSES as readonly string[]).includes(row.status),
    );

    if (active.length === 0) {
      await interaction.reply({
        content: "You do not have an active membership in this server. Use `/subscribe` to see what is available.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const embed = new EmbedBuilder()
      .setColor(BLURPLE)
      .setTitle("Your membership")
      .setDescription(
        active
          .map((row) => {
            if (row.status === "lifetime") return `**${row.tierName}** — lifetime access`;
            const renews = row.currentPeriodEnd
              ? `<t:${Math.floor(row.currentPeriodEnd.getTime() / 1000)}:D>`
              : "unknown";
            const suffix = row.cancelAtPeriodEnd ? `ends ${renews}` : `renews ${renews}`;
            return `**${row.tierName}** — ${row.status}, ${suffix}`;
          })
          .join("\n"),
      );

    // Self-serve management is Stripe's hosted Customer Portal — one API call
    // on our side, and no billing UI for us to build or secure.
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setLabel("Manage billing")
        .setStyle(ButtonStyle.Link)
        .setURL(`${env.appUrl}/join/${guildId}/portal`),
    );

    await interaction.reply({
      embeds: [embed],
      components: [row],
      flags: MessageFlags.Ephemeral,
    });
  },
};
