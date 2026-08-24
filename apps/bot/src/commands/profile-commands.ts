import {
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} from "discord.js";
import { db, members, memberSubscriptions, membershipTiers, eq, and, gt, count } from "db";
import type { Command } from "./types";
import { getGuildConfig } from "../settings";
import { ensureMember } from "../modules/economy";
import { levelProgress } from "../modules/levels";
import { env } from "../env";

const BLURPLE = 0x5865f2;

/** Renders the XP bar as filled/empty blocks. */
function progressBar(percent: number, width = 12): string {
  const filled = Math.round((percent / 100) * width);
  return "█".repeat(filled) + "░".repeat(Math.max(0, width - filled));
}

export const profile: Command = {
  data: new SlashCommandBuilder()
    .setName("profile")
    .setDescription("View your level, currency, and streak")
    .addUserOption((option) =>
      option.setName("member").setDescription("Whose profile to view").setRequired(false),
    ),
  async execute(interaction) {
    const target = interaction.options.getUser("member") ?? interaction.user;
    const guildId = interaction.guildId!;
    const { settings } = await getGuildConfig(guildId);

    await ensureMember(guildId, target.id, settings.economy.startingBalance);

    const [member] = await db
      .select()
      .from(members)
      .where(and(eq(members.guildId, guildId), eq(members.userId, target.id)))
      .limit(1);

    const progress = levelProgress(member?.xp ?? 0);

    // Rank is a count of members strictly ahead on XP, so ties share a rank.
    const [ahead] = await db
      .select({ value: count() })
      .from(members)
      .where(and(eq(members.guildId, guildId), gt(members.xp, member?.xp ?? 0)));

    const embed = new EmbedBuilder()
      .setColor(BLURPLE)
      .setAuthor({
        name: target.username,
        iconURL: target.displayAvatarURL({ size: 128 }),
      })
      .setThumbnail(target.displayAvatarURL({ size: 256 }));

    const fields: { name: string; value: string; inline?: boolean }[] = [];

    if (settings.modules.levels) {
      fields.push(
        { name: "Level", value: String(progress.level), inline: true },
        { name: "Rank", value: `#${(ahead?.value ?? 0) + 1}`, inline: true },
        { name: "Total XP", value: (member?.xp ?? 0).toLocaleString(), inline: true },
        {
          name: `Progress to level ${progress.level + 1}`,
          value: `\`${progressBar(progress.percent)}\` ${progress.intoLevel.toLocaleString()} / ${progress.neededForLevel.toLocaleString()} XP`,
        },
      );
    }

    if (settings.modules.economy) {
      fields.push(
        {
          name: "Balance",
          value: `${settings.economy.currencyEmoji} ${(member?.balance ?? 0).toLocaleString()}`,
          inline: true,
        },
        {
          name: "Streak",
          value: `${member?.streakCount ?? 0} day${member?.streakCount === 1 ? "" : "s"}`,
          inline: true,
        },
      );
    }

    fields.push({
      name: "Messages",
      value: (member?.messageCount ?? 0).toLocaleString(),
      inline: true,
    });

    // Active membership, if the member bought one.
    const [subscription] = await db
      .select({ tierName: membershipTiers.name, status: memberSubscriptions.status })
      .from(memberSubscriptions)
      .innerJoin(membershipTiers, eq(memberSubscriptions.tierId, membershipTiers.id))
      .where(
        and(
          eq(memberSubscriptions.guildId, guildId),
          eq(memberSubscriptions.userId, target.id),
        ),
      )
      .limit(1);

    if (subscription && ["active", "trialing", "lifetime"].includes(subscription.status)) {
      fields.push({ name: "Membership", value: subscription.tierName, inline: true });
    }

    embed.addFields(fields);

    if (member?.joinedAt) {
      embed.setFooter({
        text: `Tracked since ${member.joinedAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`,
      });
    }

    await interaction.reply({ embeds: [embed] });
  },
};

export const config: Command = {
  data: new SlashCommandBuilder()
    .setName("config")
    .setDescription("Open the web dashboard to configure this server"),
  async execute(interaction) {
    const url = `${env.appUrl}/servers/${interaction.guildId}`;

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setLabel("Open dashboard").setStyle(ButtonStyle.Link).setURL(url),
    );

    // Every configuration surface lives in the dashboard by design — the bot
    // deliberately avoids in-Discord config forms.
    await interaction.reply({
      content:
        "Configuration lives in the dashboard, where you can see previews and change settings without memorising commands.",
      components: [row],
      flags: MessageFlags.Ephemeral,
    });
  },
};
