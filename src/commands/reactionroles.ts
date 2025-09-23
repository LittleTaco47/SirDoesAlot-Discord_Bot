import { SlashCommandBuilder, ActionRowBuilder, StringSelectMenuBuilder, PermissionFlagsBits, ChatInputCommandInteraction, GuildTextBasedChannel } from 'discord.js';
import { prisma } from '../lib/prisma.js';

export const data = new SlashCommandBuilder()
  .setName('reactionroles')
  .setDescription('Create or post a Reaction Roles select menu')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
  .addSubcommand(sc => sc
    .setName('create')
    .setDescription('Define a reaction role menu')
    .addStringOption(o => o.setName('title').setDescription('Menu title').setRequired(true))
    .addStringOption(o => o.setName('options').setDescription('CSV of label:roleId:description').setRequired(true))
  )
  .addSubcommand(sc => sc
    .setName('post')
    .setDescription('Post a previously created menu by title')
    .addStringOption(o => o.setName('title').setDescription('Menu title').setRequired(true))
  );

export async function execute(interaction: ChatInputCommandInteraction) {
  const sub = interaction.options.getSubcommand();

  if (sub === 'create') {
    const title = interaction.options.getString('title', true);
    const raw = interaction.options.getString('options', true);
    const parts = raw.split(',').map(s => s.trim());
    const options = parts.map(p => {
      const [label, roleId, description] = p.split(':');
      return { label, value: roleId, description: description ?? '' };
    });

    await prisma.reactionRoleMessage.create({
      data: {
        guildId: interaction.guildId!, channelId: interaction.channelId, messageId: 'pending', title, options
      }
    });

    await interaction.reply({ content: `Saved menu **${title}** with ${options.length} options. Use /reactionroles post to publish.`, ephemeral: true });
  }

  if (sub === "post") {
  const title = interaction.options.getString("title", true);
  const menu = await prisma.reactionRoleMessage.findFirst({
    where: { guildId: interaction.guildId!, title },
  });
  if (!menu)
    return interaction.reply({ content: "No menu with that title.", ephemeral: true });

  const select = new StringSelectMenuBuilder()
    .setCustomId(`rr:${title}`)
    .setMinValues(0)
    .setMaxValues((menu.options as any[]).length)
    .setPlaceholder("Select roles…")
    .addOptions(menu.options as any);

  const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);

  // ✅ Narrow channel type
  const chan = interaction.guild?.channels.cache.get(interaction.channelId) as
    | GuildTextBasedChannel
    | undefined;

  if (!chan) {
    return interaction.reply({ content: "Cannot access this channel.", ephemeral: true });
  }

  const msg = await chan.send({ content: `**${title}**`, components: [row] });
  await prisma.reactionRoleMessage.update({
    where: { id: menu.id },
    data: { messageId: msg.id, channelId: msg.channelId },
  });
  await interaction.reply({ content: "Posted!", ephemeral: true });
}
}