import {
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags,
  ChannelType,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type TextChannel,
} from "discord.js";
import { db, tickets, eq, and, sql, count } from "db";
import type { Command } from "./types";
import { getGuildConfig } from "../settings";
import { env } from "../env";

const BLURPLE = 0x5865f2;

export const CLOSE_TICKET_ID = "ticket:close";

export const ticket: Command = {
  module: "tickets",
  data: new SlashCommandBuilder()
    .setName("ticket")
    .setDescription("Open a private support ticket")
    .addStringOption((option) =>
      option
        .setName("subject")
        .setDescription("What do you need help with?")
        .setMaxLength(100)
        .setRequired(false),
    ),
  async execute(interaction) {
    const guildId = interaction.guildId!;
    const { settings } = await getGuildConfig(guildId);
    const subject = interaction.options.getString("subject");

    // One open ticket per member keeps the mod queue manageable.
    const [openCount] = await db
      .select({ value: count() })
      .from(tickets)
      .where(
        and(
          eq(tickets.guildId, guildId),
          eq(tickets.userId, interaction.user.id),
          eq(tickets.status, "open"),
        ),
      );

    if ((openCount?.value ?? 0) > 0) {
      await interaction.reply({
        content: "You already have an open ticket. Please continue in that thread.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const channel = interaction.channel;
    if (!channel || channel.type !== ChannelType.GuildText) {
      await interaction.reply({
        content: "Tickets can only be opened from a normal text channel.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    // A private thread keeps the conversation inside the channel it started in,
    // rather than creating and later orphaning a channel per ticket.
    const thread = await (channel as TextChannel).threads
      .create({
        name: `ticket-${interaction.user.username}`.slice(0, 100),
        type: ChannelType.PrivateThread,
        invitable: false,
        reason: `Support ticket opened by ${interaction.user.tag}`,
      })
      .catch(() => null);

    if (!thread) {
      await interaction.editReply(
        "I could not create a ticket thread. I need the Create Private Threads permission here.",
      );
      return;
    }

    await thread.members.add(interaction.user.id).catch(() => {});

    const [created] = await db
      .insert(tickets)
      .values({
        guildId,
        userId: interaction.user.id,
        channelId: thread.id,
        subject: subject ?? null,
        ticketNumber: sql`(
          SELECT COALESCE(MAX(${tickets.ticketNumber}), 0) + 1
          FROM ${tickets}
          WHERE ${tickets.guildId} = ${guildId}
        )`,
      })
      .returning();

    const mentions = settings.tickets.supportRoleIds.map((id) => `<@&${id}>`).join(" ");

    const embed = new EmbedBuilder()
      .setColor(BLURPLE)
      .setTitle(`Ticket #${created.ticketNumber}`)
      .setDescription(settings.tickets.openingMessage)
      .addFields(
        { name: "Opened by", value: `<@${interaction.user.id}>`, inline: true },
        ...(subject ? [{ name: "Subject", value: subject, inline: true }] : []),
      );

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`${CLOSE_TICKET_ID}:${created.id}`)
        .setLabel("Close ticket")
        .setStyle(ButtonStyle.Danger),
    );

    await thread.send({
      content: mentions || undefined,
      embeds: [embed],
      components: [row],
    });

    await interaction.editReply(`Your ticket is open: <#${thread.id}>`);
  },
};

export const verify: Command = {
  data: new SlashCommandBuilder()
    .setName("verify")
    .setDescription("Link your Patreon, Twitch, or YouTube account to get your roles"),
  async execute(interaction) {
    const guildId = interaction.guildId!;

    // The member proves ownership of their own external account through the
    // dashboard's OAuth flow — the second half of two-tier verification.
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setLabel("Link an account")
        .setStyle(ButtonStyle.Link)
        .setURL(`${env.appUrl}/verify/${guildId}`),
    );

    await interaction.reply({
      content:
        "Link the account you subscribe with and your roles are applied automatically. " +
        "We only read your membership tier — never your payment details.",
      components: [row],
      flags: MessageFlags.Ephemeral,
    });
  },
};
