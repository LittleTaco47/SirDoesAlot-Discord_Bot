import { SlashCommandBuilder, ChatInputCommandInteraction, PermissionFlagsBits } from 'discord.js';
import type { Client } from 'discord.js';
import { generateDocsForGuild } from '../features/docs.js';

export const data = new SlashCommandBuilder()
  .setName('docs')
  .setDescription('Generate or refresh admin channel “how to” guides')
  .addSubcommand(sc =>
    sc
      .setName('generate')
      .setDescription('Scan server admin channels and post/update a pinned how-to in each')
  )
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

export async function execute(interaction: ChatInputCommandInteraction) {
  if (!interaction.inGuild()) return interaction.reply({ content: 'Run in a server.', ephemeral: true });
  if (interaction.options.getSubcommand() !== 'generate') {
    return interaction.reply({ content: 'Unknown subcommand.', ephemeral: true });
  }

  await interaction.deferReply({ ephemeral: true });
  const results = await generateDocsForGuild(interaction.client as Client, interaction.guildId!);
  if (results.length === 0) {
    return interaction.editReply('No admin-like channels found (or not allowed by DOCS_ALLOWED_CHANNELS).');
  }
  const lines = results.map((r) => `${r.action === 'updated' ? '🔁' : '📌'} ${r.name}`);
  await interaction.editReply(`Docs complete:\n${lines.join('\n')}`);
}
