import { SlashCommandBuilder, ChatInputCommandInteraction } from 'discord.js';
import { prisma } from '../lib/prisma.js';

export const data = new SlashCommandBuilder()
  .setName('linkvalorant')
  .setDescription('Link your Valorant account (GameName#TagLine)')
  .addStringOption(o => o.setName('riot').setDescription('Format: GameName#Tag').setRequired(true))
  .addStringOption(o => o.setName('region').setDescription('na|eu|ap|kr|latam').setRequired(false));

export async function execute(interaction: ChatInputCommandInteraction) {
  const riot = interaction.options.getString('riot', true);
  const region = interaction.options.getString('region') ?? 'na';
  const [gameName, tagLine] = riot.split('#');
  if (!gameName || !tagLine) return interaction.reply({ content: 'Use format **Name#TAG**', ephemeral: true });

  const user = await prisma.user.upsert({
    where: { discordId: interaction.user.id },
    update: {},
    create: { discordId: interaction.user.id },
  });

  await prisma.valorantProfile.upsert({
    where: { userId: user.id },
    create: { userId: user.id, gameName, tagLine, region },
    update: { gameName, tagLine, region },
  });

  await interaction.reply({ content: `Linked **${gameName}#${tagLine}** (${region}). I’ll check your rank periodically.` });
}