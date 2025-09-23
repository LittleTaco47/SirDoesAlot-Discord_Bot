// src/features/reactionRoles.ts
import { Client, GuildMember } from 'discord.js';

export function registerReactionRoles(client: Client) {
  client.on('interactionCreate', async (i) => {
    if (!i.isStringSelectMenu()) return;
    if (!i.customId.startsWith('rr:')) return;
    if (!i.guild) return;

    const member = await i.guild.members.fetch(i.user.id).catch(() => null);
    if (!member) return i.reply({ content: 'Cannot fetch member.', ephemeral: true });

    const desired = new Set(i.values);
    const current = new Set(member.roles.cache.filter(r => desired.has(r.id)).map(r => r.id));

    const toAdd = [...desired].filter(id => !current.has(id));
    const allFromMenu = i.component.options.map(o => o.value);
    const toRemove = allFromMenu.filter(id => !desired.has(id) && member.roles.cache.has(id));

    await (member as GuildMember).roles.add(toAdd).catch(() => {});
    await (member as GuildMember).roles.remove(toRemove).catch(() => {});
    await i.reply({ content: 'Roles updated!', ephemeral: true });
  });
}
