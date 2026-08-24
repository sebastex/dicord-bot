import {
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags,
  type ChatInputCommandInteraction,
} from "discord.js";
import { db, members, eq, and, desc, sql } from "db";
import type { Command } from "./types";
import { getGuildConfig } from "../settings";
import {
  adjustBalance,
  claimedToday,
  cooldownRemaining,
  ensureMember,
  formatCurrency,
  nextStreak,
  transfer,
} from "../modules/economy";
import { levelProgress } from "../modules/levels";

const BLURPLE = 0x5865f2;

/** Loads (or creates) the member row plus the economy config for this guild. */
async function context(interaction: ChatInputCommandInteraction) {
  const guildId = interaction.guildId!;
  const { settings } = await getGuildConfig(guildId);
  await ensureMember(guildId, interaction.user.id, settings.economy.startingBalance);

  const [member] = await db
    .select()
    .from(members)
    .where(and(eq(members.guildId, guildId), eq(members.userId, interaction.user.id)))
    .limit(1);

  return { guildId, settings, member: member! };
}

export const balance: Command = {
  module: "economy",
  data: new SlashCommandBuilder()
    .setName("balance")
    .setDescription("Check your currency balance")
    .addUserOption((option) =>
      option.setName("member").setDescription("Whose balance to check").setRequired(false),
    ),
  async execute(interaction) {
    const target = interaction.options.getUser("member") ?? interaction.user;
    const guildId = interaction.guildId!;
    const { settings } = await getGuildConfig(guildId);
    await ensureMember(guildId, target.id, settings.economy.startingBalance);

    const [row] = await db
      .select({ balance: members.balance })
      .from(members)
      .where(and(eq(members.guildId, guildId), eq(members.userId, target.id)))
      .limit(1);

    const { currencyName, currencyEmoji } = settings.economy;
    const isSelf = target.id === interaction.user.id;

    await interaction.reply({
      content: isSelf
        ? `You have ${formatCurrency(row?.balance ?? 0, currencyName, currencyEmoji)}.`
        : `${target.username} has ${formatCurrency(row?.balance ?? 0, currencyName, currencyEmoji)}.`,
      flags: isSelf ? undefined : MessageFlags.Ephemeral,
    });
  },
};

export const daily: Command = {
  module: "economy",
  data: new SlashCommandBuilder()
    .setName("daily")
    .setDescription("Claim your daily bonus and keep your streak alive"),
  async execute(interaction) {
    const { guildId, settings, member } = await context(interaction);
    const economy = settings.economy;

    if (claimedToday(member.streakClaimedAt)) {
      await interaction.reply({
        content: "You have already claimed today. Come back tomorrow to keep your streak going.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const streak = nextStreak(member.streakClaimedAt, member.streakCount);
    // Deterministic: a base amount plus a capped streak bonus. The spec rules
    // out randomised rewards anywhere in the economy.
    const bonus = Math.min(economy.streakBonusPerDay * (streak - 1), economy.streakBonusMax);
    const total = economy.dailyAmount + bonus;

    await db
      .update(members)
      .set({
        streakCount: streak,
        streakClaimedAt: new Date(),
        lastActiveAt: new Date(),
        xp: sql`${members.xp} + ${settings.levels.dailyCheckInXp}`,
        updatedAt: new Date(),
      })
      .where(and(eq(members.guildId, guildId), eq(members.userId, interaction.user.id)));

    const balanceAfter = await adjustBalance({
      guildId,
      userId: interaction.user.id,
      amount: total,
      reason: "daily",
      meta: { streak, bonus },
    });

    const embed = new EmbedBuilder()
      .setColor(BLURPLE)
      .setTitle("Daily claimed")
      .setDescription(
        `You received ${formatCurrency(total, economy.currencyName, economy.currencyEmoji)}.`,
      )
      .addFields(
        { name: "Streak", value: `${streak} day${streak === 1 ? "" : "s"}`, inline: true },
        { name: "Streak bonus", value: `+${bonus}`, inline: true },
        { name: "Balance", value: (balanceAfter ?? 0).toLocaleString(), inline: true },
      );

    await interaction.reply({ embeds: [embed] });
  },
};

export const work: Command = {
  module: "jobs",
  data: new SlashCommandBuilder()
    .setName("work")
    .setDescription("Put in a shift for a steady payout"),
  async execute(interaction) {
    const { guildId, settings, member } = await context(interaction);
    const economy = settings.economy;

    const remaining = cooldownRemaining(member.workedAt, economy.workCooldownSeconds);
    if (remaining > 0) {
      const minutes = Math.ceil(remaining / 60);
      await interaction.reply({
        content: `You need to rest. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // Payout scales with level rather than chance — deterministic by design.
    const payout = Math.round(economy.workAmount * (1 + member.level * economy.workLevelBonus));

    await db
      .update(members)
      .set({ workedAt: new Date(), lastActiveAt: new Date(), updatedAt: new Date() })
      .where(and(eq(members.guildId, guildId), eq(members.userId, interaction.user.id)));

    const balanceAfter = await adjustBalance({
      guildId,
      userId: interaction.user.id,
      amount: payout,
      reason: "work",
      meta: { level: member.level },
    });

    await interaction.reply(
      `You earned ${formatCurrency(payout, economy.currencyName, economy.currencyEmoji)}. ` +
        `Balance: **${(balanceAfter ?? 0).toLocaleString()}**.`,
    );
  },
};

export const gift: Command = {
  module: "economy",
  data: new SlashCommandBuilder()
    .setName("gift")
    .setDescription("Send some of your currency to another member")
    .addUserOption((option) =>
      option.setName("member").setDescription("Who to send to").setRequired(true),
    )
    .addIntegerOption((option) =>
      option
        .setName("amount")
        .setDescription("How much to send")
        .setMinValue(1)
        .setRequired(true),
    ),
  async execute(interaction) {
    const guildId = interaction.guildId!;
    const { settings } = await getGuildConfig(guildId);

    if (!settings.economy.allowGifting) {
      await interaction.reply({
        content: "Gifting is turned off in this server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const target = interaction.options.getUser("member", true);
    const amount = interaction.options.getInteger("amount", true);

    if (target.bot) {
      await interaction.reply({
        content: "You cannot gift a bot.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await ensureMember(guildId, interaction.user.id, settings.economy.startingBalance);
    const result = await transfer(guildId, interaction.user.id, target.id, amount);

    if (!result.ok) {
      await interaction.reply({ content: result.error!, flags: MessageFlags.Ephemeral });
      return;
    }

    const { currencyName, currencyEmoji } = settings.economy;
    await interaction.reply(
      `You sent ${formatCurrency(amount, currencyName, currencyEmoji)} to <@${target.id}>.`,
    );
  },
};

export const leaderboard: Command = {
  data: new SlashCommandBuilder()
    .setName("leaderboard")
    .setDescription("See who is on top")
    .addStringOption((option) =>
      option
        .setName("board")
        .setDescription("Which leaderboard to show")
        .addChoices({ name: "XP", value: "xp" }, { name: "Wealth", value: "wealth" })
        .setRequired(false),
    ),
  async execute(interaction) {
    const guildId = interaction.guildId!;
    const board = interaction.options.getString("board") ?? "xp";
    const { settings } = await getGuildConfig(guildId);

    const rows = await db
      .select({ userId: members.userId, xp: members.xp, balance: members.balance })
      .from(members)
      .where(eq(members.guildId, guildId))
      .orderBy(board === "xp" ? desc(members.xp) : desc(members.balance))
      .limit(10);

    if (rows.length === 0) {
      await interaction.reply({
        content: "Nobody is on the leaderboard yet.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const lines = rows.map((row, index) => {
      const medal = ["🥇", "🥈", "🥉"][index] ?? `**${index + 1}.**`;
      const value =
        board === "xp"
          ? `Level ${levelProgress(row.xp).level} · ${row.xp.toLocaleString()} XP`
          : `${settings.economy.currencyEmoji} ${row.balance.toLocaleString()}`;
      return `${medal} <@${row.userId}> — ${value}`;
    });

    const embed = new EmbedBuilder()
      .setColor(BLURPLE)
      .setTitle(board === "xp" ? "XP leaderboard" : "Wealth leaderboard")
      .setDescription(lines.join("\n"));

    await interaction.reply({ embeds: [embed] });
  },
};
