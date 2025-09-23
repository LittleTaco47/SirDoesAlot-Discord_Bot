import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, Client } from "discord.js";
import { prisma } from "../lib/prisma.js";
import { draftImplementation, stripCodeBlocks } from "../lib/aiSuggest.js";
import { getConfig } from "../lib/guildConfig.js";

let bot: Client | null = null;

export function registerSuggestions(client: Client) {
  bot = client;

  client.on("interactionCreate", async (i) => {
    if (!i.isButton()) return;
    if (!i.customId.startsWith("sug:")) return;

    const [_sug, id, vote] = i.customId.split(":");
    if (!(vote === "yes" || vote === "no")) return;

    const s = await prisma.suggestion.findUnique({ where: { id } });
    if (!s || s.status !== "open") {
      return i.reply({ content: "This suggestion is closed.", ephemeral: true });
    }

    await prisma.suggestionVote.upsert({
      where: { suggestionId_voterId: { suggestionId: id, voterId: i.user.id } },
      update: { vote },
      create: { suggestionId: id, voterId: i.user.id, vote },
    }).catch(()=>{});

    const counts = await prisma.suggestionVote.groupBy({
      by: ["vote"],
      where: { suggestionId: id },
      _count: { vote: true },
    });
    const yes = counts.find(c => c.vote === "yes")?._count.vote ?? 0;
    const no  = counts.find(c => c.vote === "no")?._count.vote ?? 0;
    await prisma.suggestion.update({ where: { id }, data: { yes, no } });

    if (bot) {
      const cfg = await getConfig(s.guildId);
      const ch = await bot.channels.fetch(cfg.suggestionChannelId).catch(() => null);
      const msg = ch && ch.type === ChannelType.GuildText
        ? await ch.messages.fetch(s.voteMessageId ?? "").catch(() => null)
        : null;

      if (msg) {
        const emb = EmbedBuilder.from(msg.embeds[0] ?? new EmbedBuilder().setTitle("💡 Suggestion"))
          .spliceFields(2, 1, { name: "Votes", value: `Yes ${yes} / No ${no}` });
        await msg.edit({ embeds: [emb] }).catch(() => {});
      }
    }

    await i.reply({ content: `Recorded **${vote.toUpperCase()}**. Now: Yes ${yes} / No ${no}`, ephemeral: true });
  });
}

export async function queueSuggestionPost(id: string) {
  if (!bot) return;
  const s = await prisma.suggestion.findUnique({ where: { id } });
  if (!s) return;

  const cfg = await getConfig(s.guildId);
  const channel = await bot.channels.fetch(cfg.suggestionChannelId).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildText) return;

  const embed = new EmbedBuilder()
    .setTitle("💡 New Suggestion")
    .setDescription(s.content)
    .addFields(
      { name: "ID", value: s.id, inline: true },
      { name: "Closes", value: `<t:${Math.floor(s.closesAt.getTime()/1000)}:R>`, inline: true },
      { name: "Votes", value: `Yes ${s.yes} / No ${s.no}` }
    )
    .setTimestamp(new Date());

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`sug:${s.id}:yes`).setLabel("Yes").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`sug:${s.id}:no`).setLabel("No").setStyle(ButtonStyle.Danger),
  );

  const msg = await channel.send({ embeds: [embed], components: [row] });
  await prisma.suggestion.update({ where: { id: s.id }, data: { voteMessageId: msg.id } });

  const owner = await bot.users.fetch(process.env.OWNER_USER_ID!).catch(() => null);
  owner?.send({ content: `📬 Suggestion received (ID: ${s.id})\n\n${s.content}` }).catch(() => {});
}

export async function closeAndResolve(id: string, opts?: { force?: boolean }) {
  if (!bot) return { ok: false, message: "Bot not ready." } as const;
  const s = await prisma.suggestion.findUnique({ where: { id } });
  if (!s) return { ok: false, message: "Not found." } as const;
  if (s.status !== "open") return { ok: false, message: `Already ${s.status}.` } as const;
  if (!opts?.force && s.closesAt > new Date()) return { ok: false, message: "Voting window not over yet." } as const;

  const counts = await prisma.suggestionVote.groupBy({ by: ["vote"], where: { suggestionId: id }, _count: { vote: true } });
  const yes = counts.find(c => c.vote === "yes")?._count.vote ?? 0;
  const no  = counts.find(c => c.vote === "no")?._count.vote ?? 0;
  await prisma.suggestion.update({ where: { id }, data: { yes, no } });

  const cfg = await getConfig(s.guildId);
  const total = yes + no;
  const passed = total > 0 && yes / total >= cfg.suggestMajority;

  await prisma.suggestion.update({ where: { id }, data: { status: passed ? "passed" : "failed" } });

  const ch = await bot.channels.fetch(cfg.suggestionChannelId).catch(() => null);
  const owner = await bot.users.fetch(process.env.OWNER_USER_ID!).catch(() => null);

  if (passed) {
    const plan = await draftImplementation(s.content);
    owner?.send({ content: `✅ Suggestion passed (ID: ${s.id})\n\n${plan}` }).catch(() => {});
    if (ch && ch.type === ChannelType.GuildText) {
      const summary = stripCodeBlocks(plan);
      const embed = new EmbedBuilder()
        .setTitle("✅ Suggestion Passed")
        .setDescription(s.content)
        .addFields(
          { name: "ID", value: s.id, inline: true },
          { name: "Votes", value: `Yes ${yes} / No ${no}` },
          { name: "AI Implementation (summary)", value: summary.slice(0, 1000) }
        );
      await ch.send({ embeds: [embed], content: "_Full details with any code have been DM’d to the owner._" });
    }
  } else {
    if (ch && ch.type === ChannelType.GuildText) {
      const embed = new EmbedBuilder()
        .setTitle("❌ Suggestion Failed")
        .setDescription(s.content)
        .addFields(
          { name: "ID", value: s.id, inline: true },
          { name: "Votes", value: `Yes ${yes} / No ${no}` }
        );
      await ch.send({ embeds: [embed] });
    }
    owner?.send({ content: `❌ Suggestion failed (ID: ${s.id}). Yes ${yes} / No ${no}` }).catch(() => {});
  }

  return { ok: true, message: passed ? "Closed: passed ✅ (full plan DM’d to owner)." : "Closed: failed ❌" } as const;
}
