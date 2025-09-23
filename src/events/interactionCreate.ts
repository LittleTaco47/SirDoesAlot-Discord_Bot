// src/events/interactionCreate.ts
import type { Client, Interaction } from 'discord.js';

export function registerInteractionCreate(client: Client) {
  client.on('interactionCreate', async (interaction: Interaction) => {
    if (!interaction.isChatInputCommand() && !interaction.isStringSelectMenu() && !interaction.isButton()) return;

    if (interaction.isChatInputCommand()) {
      const cmd = (client as any).commands.get(interaction.commandName);
      if (!cmd) return;
      try {
        await cmd.execute(interaction);
      } catch (e) {
        console.error(e);
      }
    }
  });
}
