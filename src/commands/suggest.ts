import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  PermissionFlagsBits,
} from "discord.js";
import { prisma } from "../lib/prisma.js";
import { getConfig } from "../lib/guildConfig.js";
import { queueSuggestionPost, closeAndResolve } from "../features/suggestions.js";

export const data = new SlashCommandBuilder()
  .setName("suggest")
  .setDescription("Create and manage suggestions")
  .addSubcommand((sc) =>
    sc
      .setName("create")
      .setDescription("Create a new suggestion for staff voting")
      .addStringOption((o) =>
        o.setName("text").setDescription("Your suggestion text").setRequired(true)
      )
      .addIntegerOption((o) =>
        o.setName("minutes").setDescription("Voting window in minutes (optional)").setRequired(false)
      )
  )
  .addSubcommand((sc) =>
    sc
      .setName("close")
      .setDescription("Close a suggestion by ID and resolve it")
      .addStringOption((o) =>
        o.setName("id").setDescription("Suggestion ID").setRequired(true)
      )
      .addBooleanOption((o) =>
        o.setName("force").setDescription("Force close even if the window hasn't ended").setRequired(false)
      )
  )
  .setDefaultMemberPermissions(PermissionFlagsBits.SendMessages);

export async function execute(interaction: ChatInputCommandInteraction) {
  const sub = interaction.options.getSubcommand(true);

  if (sub === "create") {
    if (!interaction.inGuild()) {
      return interaction.reply({ content: "Run `/suggest` inside a server.", ephemeral: true });
    }

    const cfg = await getConfig(interaction.guildId!);
    const text = interaction.options.getString("text", true).trim();
    if (!text) return interaction.reply({ content: "Please provide non-empty suggestion text.", ephemeral: true });

    const minsOpt = interaction.options.getInteger("minutes") ?? undefined;
    const windowMin = minsOpt ?? Number(cfg.suggestCooldownMin ?? 120);
    const closesAt = new Date(Date.now() + windowMin * 60_000);

    const member = await interaction.guild!.members.fetch(interaction.user.id).catch(() => null);
    const bypass = new Set(cfg.bypassRoleIds ?? []);
    const hasBypass =
      (member?.permissions.has(PermissionFlagsBits.ManageGuild) ?? false) ||
      (member?.roles.cache.some((r) => bypass.has(r.id)) ?? false);

    if (!hasBypass) {
      const since = new Date(Date.now() - cfg.suggestCooldownMin * 60_000);
      const recent = await prisma.suggestion.findFirst({
        where: { authorId: interaction.user.id, guildId: interaction.guildId!, createdAt: { gte: since } },
        orderBy: { createdAt: "desc" },
      });
      if (recent) {
        const nextAt = new Date(recent.createdAt.getTime() + cfg.suggestCooldownMin * 60_000);
        const secs = Math.max(0, Math.floor((nextAt.getTime() - Date.now()) / 1000));
        return interaction.reply({
          content: `⏳ You can submit another suggestion <t:${Math.floor(Date.now()/1000) + secs}:R>. (Cooldown: ${cfg.suggestCooldownMin} min)`,
          ephemeral: true,
        });
      }
    }

    await interaction.deferReply({ ephemeral: true });

    const s = await prisma.suggestion.create({
      data: {
        guildId: interaction.guildId!,
        authorId: interaction.user.id,
        content: text,
        closesAt,
        status: "open",
        yes: 0,
        no: 0,
      },
    });

    await queueSuggestionPost(s.id);

    return interaction.editReply(
      `✅ Suggestion created (ID: \`${s.id}\`). Voting closes <t:${Math.floor(closesAt.getTime() / 1000)}:R>.`
    );
  }

  if (sub === "close") {
    if (!interaction.inGuild()) {
      return interaction.reply({ content: "Run `/suggest` inside a server.", ephemeral: true });
    }
    const member = await interaction.guild!.members.fetch(interaction.user.id).catch(() => null);
    const isStaff = member?.permissions.has(PermissionFlagsBits.ManageGuild) ?? false;
    if (!isStaff) {
      return interaction.reply({ content: "You need **Manage Server** to close suggestions.", ephemeral: true });
    }

    const id = interaction.options.getString("id", true).trim();
    const force = interaction.options.getBoolean("force") ?? false;

    await interaction.deferReply({ ephemeral: true });

    const res = await closeAndResolve(id, { force }).catch((e) => ({
      ok: false as const,
      message: `Error: ${String(e)}`,
    }));

    return interaction.editReply(res.ok ? `Done: ${res.message}` : `❗ ${res.message}`);
  }

  return interaction.reply({ content: "Unknown subcommand.", ephemeral: true });
}
