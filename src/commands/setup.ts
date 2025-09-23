import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  PermissionFlagsBits,
  ChannelType,
  OverwriteType,
  Role,
  PermissionsBitField,
} from "discord.js";
import { prisma } from "../lib/prisma.js";

type Created = { name: string; id: string; action: "created" | "existing" };

export const data = new SlashCommandBuilder()
  .setName("setup")
  .setDescription("Server setup helpers")
  .addSubcommand(sc =>
    sc
      .setName("channels")
      .setDescription("Ensure staff/admin channels exist and save DB config")
      .addRoleOption(o => o.setName("staff_role").setDescription("Existing staff role (optional)").setRequired(false))
      .addBooleanOption(o => o.setName("create_staff_role").setDescription('Create "Staff" role if none provided').setRequired(false))
  )
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

export async function execute(interaction: ChatInputCommandInteraction) {
  if (interaction.options.getSubcommand() !== "channels") {
    return interaction.reply({ content: "Unknown subcommand.", ephemeral: true });
  }
  if (!interaction.inGuild()) return interaction.reply({ content: "Run in a server.", ephemeral: true });

  const me = await interaction.guild!.members.fetchMe();
  if (!me.permissions.has(PermissionFlagsBits.ManageChannels)) {
    return interaction.reply({ content: "I need **Manage Channels** permission.", ephemeral: true });
  }

  await interaction.deferReply({ ephemeral: true });

  let staffRole: Role | null = (interaction.options.getRole("staff_role") as Role | null) ?? null;
  const wantCreate = interaction.options.getBoolean("create_staff_role") ?? !staffRole;

  if (!staffRole && wantCreate) {
    staffRole = await interaction.guild!.roles.create({
      name: "Staff",
      mentionable: true,
      permissions: [
        PermissionFlagsBits.ViewAuditLog,
        PermissionFlagsBits.ManageGuild,
        PermissionFlagsBits.ManageMessages,
        PermissionFlagsBits.ManageChannels,
      ],
    });
  }

  const everyoneId = interaction.guild!.roles.everyone.id;

  const ensurePrivate = async (name: string, topic: string): Promise<Created> => {
    const existing = interaction.guild!.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === name);
    if (existing?.type === ChannelType.GuildText) {
      await existing.permissionOverwrites.edit(everyoneId, { ViewChannel: false }).catch(() => {});
      if (staffRole) {
        await existing.permissionOverwrites.edit(staffRole.id, {
          ViewChannel: true, SendMessages: true, EmbedLinks: true, ReadMessageHistory: true
        }).catch(() => {});
      }
      if (!existing.topic) await existing.setTopic(topic).catch(() => {});
      return { name: `#${existing.name}`, id: existing.id, action: "existing" };
    }

    const created = await interaction.guild!.channels.create({
      name,
      type: ChannelType.GuildText,
      topic,
      permissionOverwrites: [
        { id: everyoneId, type: OverwriteType.Role, deny: [PermissionsBitField.Flags.ViewChannel] },
        ...(staffRole ? [{ id: staffRole.id, type: OverwriteType.Role, allow: [
          PermissionsBitField.Flags.ViewChannel,
          PermissionsBitField.Flags.SendMessages,
          PermissionsBitField.Flags.EmbedLinks,
          PermissionsBitField.Flags.ReadMessageHistory,
        ] } as const] : []),
      ],
    });

    return { name: `#${created.name}`, id: created.id, action: "created" };
  };

  const adminAlerts = await ensurePrivate("admin-alerts", "AI moderation flags & admin alerts (bot).");
  const suggestionVote = await ensurePrivate("suggestion-vote", "Staff-only voting on /suggest submissions.");
  const botLogs = await ensurePrivate("bot-logs", "General bot logs, debug/error notices.");
  const reactionRolesSetup = await ensurePrivate("reaction-roles-setup", "Staging area to configure & post reaction roles.");

  await prisma.guildConfig.upsert({
    where: { guildId: interaction.guildId! },
    create: {
      guildId: interaction.guildId!,
      adminChannelId: adminAlerts.id,
      suggestionChannelId: suggestionVote.id,
      logChannelId: botLogs.id,
      moderationAction: "flag",
      moderationThresh: "medium",
    },
    update: {
      adminChannelId: adminAlerts.id,
      suggestionChannelId: suggestionVote.id,
      logChannelId: botLogs.id,
    },
  });

  const lines = [
    `**Staff role**: ${staffRole ? `<@&${staffRole.id}> (${staffRole.id})` : "_none_ (server perms used)"}`,
    "",
    `${adminAlerts.action === "created" ? "🆕" : "✅"} ${adminAlerts.name} — ${adminAlerts.id}`,
    `${suggestionVote.action === "created" ? "🆕" : "✅"} ${suggestionVote.name} — ${suggestionVote.id}`,
    `${botLogs.action === "created" ? "🆕" : "✅"} ${botLogs.name} — ${botLogs.id}`,
    `${reactionRolesSetup.action === "created" ? "🆕" : "✅"} ${reactionRolesSetup.name} — ${reactionRolesSetup.id}`,
  ].join("\n");

  await interaction.editReply(
    [
      "Setup complete. Channels ensured:",
      lines,
      "",
      "➡️ Paste into `.env` if you want fallbacks:",
      "```\n" +
        `ADMIN_CHANNEL_ID=${adminAlerts.id}\n` +
        `SUGGESTION_CHANNEL_ID=${suggestionVote.id}\n` +
        `BOT_LOG_CHANNEL_ID=${botLogs.id}\n` +
      "```",
      "_(They’re also saved in the DB GuildConfig.)_",
    ].join("\n")
  );
}
