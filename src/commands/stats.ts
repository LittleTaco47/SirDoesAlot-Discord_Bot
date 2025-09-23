import { SlashCommandBuilder, ChatInputCommandInteraction } from 'discord.js';
import { getCurrentRank } from '../features/valorant.js';
import { prisma } from '../lib/prisma.js';

export const data = new SlashCommandBuilder()
  .setName('stats')
  .setDescription('Show your (or another user\'s) Valorant rank')
  .addUserOption(o => o.setName('user').setDescription('Target user'));

export async function execute(interaction: ChatInputCommandInteraction) {
  const target = interaction.options.getUser('user') ?? interaction.user;
  const u = await prisma.user.findUnique({ where: { discordId: target.id }, include: { valorant: true } });
  if (!u?.valorant) return interaction.reply({ content: 'No Valorant account linked. Use /linkvalorant.', ephemeral: true });

  const rank = await getCurrentRank(u.valorant);
  if (!rank) return interaction.reply({ content: 'Could not fetch rank right now. Try later.', ephemeral: true });

  await interaction.reply({ content: `**${u.valorant.gameName}#${u.valorant.tagLine}** — ${rank.tierName} (${rank.tier})` });
}