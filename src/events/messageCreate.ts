import type { Client, Message, ChannelType, EmbedBuilder } from 'discord.js';
import { env } from '../config.js';
import { moderateText } from '../lib/openai.js';
import { prisma } from '../lib/prisma.js';
import { ChannelType as CT, EmbedBuilder as EB } from 'discord.js'; // runtime values

export function registerMessageCreate(client: Client) {
  client.on('messageCreate', async (msg: Message) => {
    if (msg.author.bot || !msg.guild) return;

    try {
      const content = msg.content ?? '';
      if (!content.trim()) return;

      const { flagged, severity, category, reason } = await moderateText(content);
      const thresholdOrder = { low: 0, medium: 1, high: 2 } as const;
      const meetsThreshold =
        thresholdOrder[severity as 'low' | 'medium' | 'high'] >=
        thresholdOrder[env.MODERATION_THRESHOLD as 'low' | 'medium' | 'high'];

      if (flagged && meetsThreshold) {
        const user = await prisma.user.upsert({
          where: { discordId: msg.author.id },
          update: {},
          create: { discordId: msg.author.id },
        });
        await prisma.flaggedMessage.create({
          data: {
            userId: user.id,
            guildId: msg.guild.id,
            channelId: msg.channel.id,
            messageId: msg.id,
            content,
            reason: `${category}:${reason}`,
            severity,
          },
        });

        const embed = new EB()
          .setTitle('🚩 Message Flagged')
          .setDescription(content.slice(0, 2000))
          .addFields(
            { name: 'User', value: `${msg.author.tag} (${msg.author.id})` },
            { name: 'Severity', value: severity, inline: true },
            { name: 'Category', value: category, inline: true },
            { name: 'Jump', value: `[Go to message](${msg.url})` },
          )
          .setTimestamp(new Date());

        const admin = await msg.guild.channels.fetch(env.ADMIN_CHANNEL_ID).catch(() => null);
        if (admin && admin.type === CT.GuildText) {
          await (admin as any).send({ embeds: [embed] });
        }

        if (env.MODERATION_ACTION === 'delete' && severity !== 'low') {
          await msg.delete().catch(() => {});
        }
      }
    } catch (err) {
      console.error('Moderation error', err);
    }
  });
}