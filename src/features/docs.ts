import type { Client, TextChannel, GuildTextBasedChannel, PermissionFlagsBits } from 'discord.js';
import { ChannelType, EmbedBuilder, PermissionsBitField } from 'discord.js';
import { openai } from '../lib/openai.js';
import { env, DOCS_ALLOWED } from '../config.js';

// A tag we include so we can find/update our previous post instead of duplicating
const DOCS_TAG = '[[BOT-DOCS-PIN]]';

export function registerDocs(client: Client) {
  // no listeners needed; driven by slash command
}

/** Heuristics: return channels likely used for admin/mod. */
export function findAdminChannels(client: Client, guildId: string) {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return [];

  const everyone = guild.roles.everyone.id;
  const candidates: TextChannel[] = [];
  guild.channels.cache.forEach((c) => {
    if (c.type !== ChannelType.GuildText) return;
    const ch = c as TextChannel;

    // 1) If DOCS_ALLOWED is set, strictly filter to those
    if (DOCS_ALLOWED.length && !DOCS_ALLOWED.includes(ch.id)) return;

    const permsEveryone = ch.permissionsFor(everyone);
    // Private-ish if everyone cannot ViewChannel or SendMessages
    const isPrivate = !permsEveryone?.has(PermissionsBitField.Flags.ViewChannel);

    // 2) Name cues
    const name = ch.name.toLowerCase();
    const looksAdmin =
      /(admin|mod|staff|ops|logs|alerts|audit|security|review|setup|config|configurations|control)/.test(
        name
      ) ||
      // your earlier channels
      /(suggestion-vote|admin-alerts|reaction-roles|bot-logs)/.test(name);

    // 3) If public but clearly staff-named, still include
    if (isPrivate || looksAdmin) {
      candidates.push(ch);
    }
  });
  return candidates;
}

/** Generate a tailored “how to use this channel” doc with GPT. */
async function draftHowTo(channelName: string, guildName: string) {
  const sys =
    'You are writing a concise, practical “how to use this channel” guide for Discord server staff. Use short sections and bullet points. Mark code/commands with backticks. Keep it under 300–450 words.';

  const user = `Server: ${guildName}
Channel: #${channelName}

Write a guide covering:
- Purpose of this channel in the moderation/ops workflow
- The relevant bot commands (from this bot): /reactionroles, /suggest, /suggest close, /linkvalorant, /stats
- AI moderation alerts and what to do when a message is flagged
- Posting etiquette (pinning, threads, who can run commands)
- Troubleshooting (missing permissions, slash commands not appearing)
End the guide with the literal tag ${DOCS_TAG}.`;

  const res = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    temperature: 0.3,
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: user },
    ],
  });

  return res.choices[0]?.message?.content ?? `How-to for #${channelName}\n\n${DOCS_TAG}`;
}

/** Post or update one pinned embed per channel. */
export async function upsertChannelDoc(channel: TextChannel, content: string) {
  // Look for an existing message we posted with the tag
  const history = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  const existing = history?.find((m) => m.author.id === channel.client.user?.id && m.content?.includes(DOCS_TAG));

  const embed = new EmbedBuilder()
    .setTitle(`How to use #${channel.name}`)
    .setDescription(content.replace(DOCS_TAG, ''))
    .setFooter({ text: 'Bot Docs • auto-generated' })
    .setTimestamp(new Date());

  if (existing) {
    await existing.edit({ content: DOCS_TAG, embeds: [embed] }).catch(() => {});
    // ensure it’s pinned
    const pins = await channel.messages.fetchPinned().catch(() => null);
    const isPinned = pins?.has(existing.id);
    if (!isPinned) await existing.pin().catch(() => {});
    return { updated: true, id: existing.id };
  } else {
    const msg = await channel.send({ content: DOCS_TAG, embeds: [embed] });
    await msg.pin().catch(() => {});
    return { updated: false, id: msg.id };
  }
}

/** Main routine used by the slash command */
export async function generateDocsForGuild(client: Client, guildId: string) {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) throw new Error('Guild not found');

  const channels = findAdminChannels(client, guildId);
  const results: Array<{ channelId: string; name: string; action: 'created' | 'updated' }> = [];

  for (const ch of channels) {
    try {
      const howto = await draftHowTo(ch.name, guild.name);
      const res = await upsertChannelDoc(ch, howto);
      results.push({ channelId: ch.id, name: `#${ch.name}`, action: res.updated ? 'updated' : 'created' });
      // Light pacing to respect rate limits
      await new Promise((r) => setTimeout(r, 400));
    } catch (e) {
      // skip channel on error
    }
  }

  return results;
}
