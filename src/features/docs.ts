import type { Client, TextChannel } from "discord.js";
import { ChannelType, EmbedBuilder, PermissionsBitField } from "discord.js";
import { openai } from "../lib/openai.js";
import { env } from "../config.js";

const DOCS_TAG = "[[BOT-DOCS-PIN]]";
export function registerDocs(_client: Client) {}

export function findAdminChannels(client: Client, guildId: string) {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return [];
  const everyone = guild.roles.everyone.id;
  const allowList = (process.env.DOCS_ALLOWED_CHANNELS ?? "")
    .split(",").map(s=>s.trim()).filter(Boolean);

  const out: TextChannel[] = [];
  guild.channels.cache.forEach((c) => {
    if (c.type !== ChannelType.GuildText) return;
    const ch = c as TextChannel;

    if (allowList.length && !allowList.includes(ch.id)) return;

    const permsEveryone = ch.permissionsFor(everyone);
    const isPrivate = !permsEveryone?.has(PermissionsBitField.Flags.ViewChannel);
    const name = ch.name.toLowerCase();
    const looksAdmin = /(admin|mod|staff|ops|logs|alerts|audit|security|review|setup|config|suggestion-vote|admin-alerts|bot-logs)/.test(name);

    if (isPrivate || looksAdmin) out.push(ch);
  });
  return out;
}

async function draftHowTo(channelName: string, guildName: string) {
  const sys = 'You write concise, practical “how to use this channel” guides for Discord staff. Use bullets and short sections. 300–450 words max.';
  const user = `Server: ${guildName}
Channel: #${channelName}
Cover:
- Channel purpose
- Bot commands: /reactionroles, /suggest, /suggest close, /linkvalorant, /stats
- AI moderation alerts: what to do
- Etiquette (pinning, threads, who can run commands)
- Troubleshooting (missing permissions, slash commands missing)
End with literal tag ${DOCS_TAG}.`;

  const res = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    temperature: 0.3,
    messages: [{ role: "system", content: sys }, { role: "user", content: user }],
  });
  return res.choices[0]?.message?.content ?? `How-to for #${channelName}\n\n${DOCS_TAG}`;
}

export async function upsertChannelDoc(channel: TextChannel, content: string) {
  const history = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  const existing = history?.find((m) => m.author.id === channel.client.user?.id && m.content?.includes(DOCS_TAG));

  const embed = new EmbedBuilder()
    .setTitle(`How to use #${channel.name}`)
    .setDescription(content.replace(DOCS_TAG, ""))
    .setFooter({ text: "Bot Docs • auto-generated" })
    .setTimestamp(new Date());

  if (existing) {
    await existing.edit({ content: DOCS_TAG, embeds: [embed] }).catch(() => {});
    const pins = await channel.messages.fetchPinned().catch(() => null);
    if (!pins?.has(existing.id)) await existing.pin().catch(() => {});
    return { updated: true, id: existing.id };
  } else {
    const msg = await channel.send({ content: DOCS_TAG, embeds: [embed] });
    await msg.pin().catch(() => {});
    return { updated: false, id: msg.id };
  }
}

export async function generateDocsForGuild(client: Client, guildId: string) {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) throw new Error("Guild not found");

  const channels = findAdminChannels(client, guildId);
  const results: Array<{ channelId: string; name: string; action: "created" | "updated" }> = [];

  for (const ch of channels) {
    try {
      const howto = await draftHowTo(ch.name, guild.name);
      const res = await upsertChannelDoc(ch, howto);
      results.push({ channelId: ch.id, name: `#${ch.name}`, action: res.updated ? "updated" : "created" });
      await new Promise((r) => setTimeout(r, 400));
    } catch {}
  }
  return results;
}
