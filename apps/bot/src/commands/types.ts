import type {
  ChatInputCommandInteraction,
  SlashCommandBuilder,
  SlashCommandOptionsOnlyBuilder,
  SlashCommandSubcommandsOnlyBuilder,
} from "discord.js";
import type { ModuleKey } from "db";

export type CommandData =
  | SlashCommandBuilder
  | SlashCommandOptionsOnlyBuilder
  | SlashCommandSubcommandsOnlyBuilder;

export interface Command {
  data: CommandData;
  /**
   * Module this command belongs to. The dispatcher refuses the command with a
   * plain-language explanation when the module is off or not on the plan, so
   * individual commands never repeat that check.
   */
  module?: ModuleKey;
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
}
