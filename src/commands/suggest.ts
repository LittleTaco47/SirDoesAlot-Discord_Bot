import { SlashCommandBuilder, ChatInputCommandInteraction, PermissionFlagsBits, GuildMember } from 'discord.js';
import { prisma } from '../lib/prisma.js';
import { env, COOLDOWN_MIN, COOLDOWN_BYPASS } from '../config.js';

export const data = new SlashCommandBuilder()
  .setName('suggest')
  .setDescription('Submit or manage suggestions')
  .addSubcommand(sc => sc
    .setName('create')
    .setDescription('Submit a new suggestion')
    .addStringOption(o => o.setName('text').setDescription('Your suggestion').setRequired(true))
    .addIntegerOption(o => o.setName('minutes').setDescription('Voting window (default env)').setRequired(false))
  )
  .addSubcommand(sc => sc
    .setName('close')
    .setDescription('Force-close an open suggestion by ID (mods only)')
    .addStringOption(o => o.setName('id').setDescription('Suggestion ID').setRequired(true))
  )
  .setDefaultMemberPermissions(PermissionFlagsBits.SendMessages);

function hasBypass(member: GuildMember | null) {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  if (COOLDOWN_BYPASS.length === 0) return false;
  return member.roles.cache.some(r => COOLDOWN_BYPASS.includes(r.id));
}

export async function execute(interaction: ChatInputCommandInteraction) {
  const sub = interaction.options.getSubcommand();

  if (sub === 'create') {
    const text = interaction.options.getString('text', true);
    const mins = interaction.options.getInteger('minutes') ?? Number(env.SUGGEST_VOTE_DURATION_MIN ?? 120);
    const closesAt = new Date(Date.now() + mins * 60_000);

    const member = interaction.inGuild() ? await interaction.guild!.members.fetch(interaction.user.id).catch(() => null) : null;
    if (!hasBypass(member)) {
      const since = new Date(Date.now() - COOLDOWN_MIN * 60_000);
      const recent = await prisma.suggestion.findFirst({
        where: { authorId: interaction.user.id, guildId: interaction.guildId!, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
      });
      if (recent) {
        const nextAt = new Date(recent.createdAt.getTime() + COOLDOWN_MIN * 60_000);
        const secs = Math.max(0, Math.floor((nextAt.getTime() - Date.now()) / 1000));
        return interaction.reply({
          content: `⏳ You can submit another suggestion <t:${Math.floor(Date.now()/1000) + secs}:R>. (Per-user cooldown: ${COOLDOWN_MIN} min)`,
          ephemeral: true,
        });
      }
    }

    const s = await prisma.suggestion.create({
      data: { guildId: interaction.guildId!, authorId: interaction.user.id, content: text, closesAt },
    });

    await interaction.reply({ content: `✅ Suggestion submitted (ID: \`${s.id}\`). Voting closes <t:${Math.floor(closesAt.getTime()/1000)}:R>.`, ephemeral: true });
    const { queueSuggestionPost } = await import('../features/suggestions.js');
    await queueSuggestionPost(s.id);
  }

  if (sub === 'close') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: 'Mods only.', ephemeral: true });
    }
    const id = interaction.options.getString('id', true);
    const { closeAndResolve } = await import('../features/suggestions.js');
    const res = await closeAndResolve(id, { force: true });
    await interaction.reply({ content: res.message, ephemeral: true });
  }
}