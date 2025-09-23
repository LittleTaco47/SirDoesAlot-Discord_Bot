import type { Client, Message } from "discord.js";
import { ChannelType, EmbedBuilder } from "discord.js";
import { moderateText } from "../lib/openai.js";
import { prisma } from "../lib/prisma.js";
import { getConfig } from "../lib/guildConfig.js";

export function registerMessageCreate(client: Client) {
  client.on("messageCreate", async (msg: Message) => {
    if (msg.author.bot || !msg.guild) return;
    try {
      const content = msg.content ?? "";
      if (!content.trim()) return;

      const cfg = await getConfig(msg.guild.id);
      const { flagged, severity, category, reason } = await moderateText(content);

      const order = { low: 0, medium: 1, high: 2 } as const;
      const meets = order[severity as "low" | "medium" | "high"] >= order[cfg.moderationThresh];

      if (flagged && meets) {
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

        const embed = new EmbedBuilder()
          .setTitle("🚩 Message Flagged")
          .setDescription(content.slice(0, 2000))
          .addFields(
            { name: "User", value: `${msg.author.tag} (${msg.author.id})` },
            { name: "Severity", value: severity, inline: true },
            { name: "Category", value: category, inline: true },
            { name: "Jump", value: `[Go to message](${msg.url})` },
          )
          .setTimestamp(new Date());

        const admin = await msg.guild.channels.fetch(cfg.adminChannelId).catch(() => null);
        if (admin && admin.type === ChannelType.GuildText) {
          await admin.send({ embeds: [embed] });
        }

        if (cfg.moderationAction === "delete" && severity !== "low") {
          await msg.delete().catch(() => {});
        }
      }
    } catch (err) {
      // optional: reportError(err, { where: 'messageCreate' });
    }
  });
}
