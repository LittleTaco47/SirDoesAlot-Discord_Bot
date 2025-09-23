import { Client, StringSelectMenuBuilder, ActionRowBuilder, GuildTextBasedChannel } from "discord.js";
import { prisma } from "../lib/prisma.js";

export function registerReactionRoles(client: Client) {
  client.on("interactionCreate", async (i) => {
    if (!i.isChatInputCommand()) return;
    if (i.commandName !== "reactionroles") return;

    const sub = i.options.getSubcommand();
    if (sub === "create") {
      const title = i.options.getString("title", true);
      const options = i.options.getString("options", true); // e.g. "RoleName:123, Another:456"
      const parsed = options.split(",").map(s => {
        const [label, value] = s.trim().split(":");
        return { label: label.trim(), value: value.trim() };
      });

      await prisma.reactionRoleMessage.upsert({
        where: { guildId_title: { guildId: i.guildId!, title } },
        update: { options: parsed as any },
        create: { guildId: i.guildId!, title, options: parsed as any },
      });

      return i.reply({ content: "Saved menu config.", ephemeral: true });
    }

    if (sub === "post") {
      const title = i.options.getString("title", true);
      const menu = await prisma.reactionRoleMessage.findFirst({ where: { guildId: i.guildId!, title } });
      if (!menu) return i.reply({ content: "No menu with that title.", ephemeral: true });

      const select = new StringSelectMenuBuilder()
        .setCustomId(`rr:${title}`)
        .setMinValues(0)
        .setMaxValues((menu.options as any[]).length)
        .setPlaceholder("Select roles…")
        .addOptions(menu.options as any);

      const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);

      const chan = i.guild?.channels.cache.get(i.channelId) as GuildTextBasedChannel | undefined;
      if (!chan) return i.reply({ content: "Cannot access this channel.", ephemeral: true });

      const msg = await chan.send({ content: `**${title}**`, components: [row] });
      await prisma.reactionRoleMessage.update({
        where: { id: menu.id },
        data: { messageId: msg.id, channelId: msg.channelId },
      });

      await i.reply({ content: "Posted!", ephemeral: true });
    }
  });

  // handle select interactions
  client.on("interactionCreate", async (i) => {
    if (!i.isStringSelectMenu()) return;
    if (!i.customId.startsWith("rr:")) return;
    if (!i.guild) return;

    const member = await i.guild.members.fetch(i.user.id).catch(() => null);
    if (!member) return i.reply({ content: "Cannot fetch member.", ephemeral: true });

    const desired = new Set(i.values);
    const current = new Set(member.roles.cache.filter(r => desired.has(r.id)).map(r => r.id));

    const toAdd = [...desired].filter(id => !current.has(id));
    const allFromMenu = i.component.options.map(o => o.value);
    const toRemove = allFromMenu.filter(id => !desired.has(id) && member.roles.cache.has(id));

    await member.roles.add(toAdd).catch(() => {});
    await member.roles.remove(toRemove).catch(() => {});
    await i.reply({ content: "Roles updated!", ephemeral: true });
  });
}
