import type { Client, Interaction } from "discord.js";
import { reportError } from "../lib/errorReporter.js";

export function registerInteractionCreate(client: Client) {
  client.on("interactionCreate", async (interaction: Interaction) => {
    if (!interaction.isChatInputCommand() && !interaction.isStringSelectMenu() && !interaction.isButton()) return;

    if (interaction.isChatInputCommand()) {
      const cmd = (client as any).commands.get(interaction.commandName);
      if (!cmd) return;
      try {
        await cmd.execute(interaction);
      } catch (e) {
        await reportError(e, {
          where: "command.execute",
          command: interaction.commandName,
          user: interaction.user.id,
          guild: interaction.guildId,
        });
        try {
          await interaction.reply({ content: "❗ Something went wrong. The issue was logged for staff.", ephemeral: true });
        } catch {}
      }
    }
  });
}
