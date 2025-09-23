import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  PermissionFlagsBits,
  ChannelType,
  OverwriteType,
  Role,
} from "discord.js";
import { prisma } from "../lib/prisma.js";

type Created = { name: string; id: string; action: "created" | "existing" };

export const data = new SlashCommandBuilder()
  .setName("setup")
  .setDescription("Server setup helpers")
  .addSubcommand(sc =>
    sc
      .setName("channels")
      .setDescription("Ensure admin/ops channels exist (and set DB config)")
      .addRoleOption(o =>
        o
          .setName("staff_role")
          .setDescription("Staff role to grant access (optional; will create one if omitted)")
          .setRequired(false)
      )
      .addBooleanOption(o =>
        o
          .setName("create_staff_role")
          .setDescription('Create "Staff" role if none provided')
          .setRequired(false)
      )
  )
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

export async function execute(interaction: ChatInputCommandInteraction) {
  const sub = interaction.options.getSubcommand();
  if (sub !== "channels") {
    return interaction.reply({ content: "Unknown subcommand.", ephemeral: true });
  }

  if (!interaction.guild) {
    return interaction.reply({ content: "Run this in a server.", ephemeral: true });
  }

  // Permissions sanity check
  const me = await interaction.guild.members.fetchMe();
  const hasManageChannels = me.permissions.has(PermissionFlagsBits.ManageChannels);
  if (!hasManageChannels) {
    return interaction.reply({
      content: "I need **Manage Channels** permission to create channels.",
      ephemeral: true,
    });
  }

  await interaction.deferReply({ ephemeral: true });

  // Resolve or create staff role
  let staffRole: Role | null =
    (interaction.options.getRole("staff_role") as Role | null) ?? null;

  const wantCreate = interaction.options.getBoolean("create_staff_role") ?? !staffRole;
  if (!staffRole && wantCreate) {
    // Create a Staff role with common mod perms (you can tune this later)
    staffRole = await interaction.guild.roles.create({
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

  // Everyone role ID
  const everyoneId = interaction.guild.roles.everyone.id;

  // Helper: ensure a private text channel exists for staff
  const ensurePrivate = async (
    name: string,
    topic: string
  ): Promise<Created> => {
    const existing = interaction.guild!.channels.cache.find(
      (c) => c.type === ChannelType.GuildText && c.name === name
    );
    if (existing?.type === ChannelType.GuildText) {
      // Make sure perms are correct (keep it quiet if we can’t edit)
      await existing.permissionOverwrites
        .edit(everyoneId, { ViewChannel: false })
        .catch(() => {});
      if (staffRole) {
        await existing.permissionOverwrites
          .edit(staffRole.id, { ViewChannel: true, SendMessages: true })
          .catch(() => {});
      }
      if (!existing.topic) {
        await existing.setTopic(topic).catch(() => {});
      }
      return { name: `#${existing.name}`, id: existing.id, action: "existing" };
    }

    const created = await interaction.guild!.channels.create({
      name,
      type: ChannelType.GuildText,
      topic,
      permissionOverwrites: [
        {
          id: everyoneId,
          type: OverwriteType.Role,
          deny: [PermissionFlagsBits.ViewChannel],
        },
        ...(staffRole
          ? [
              {
                id: staffRole.id,
                type: OverwriteType.Role,
                allow: [
                  PermissionFlagsBits.ViewChannel,
                  PermissionFlagsBits.SendMessages,
                  PermissionFlagsBits.EmbedLinks,
                  PermissionFlagsBits.ReadMessageHistory,
                ],
              } as const,
            ]
          : []),
      ],
    });

    return { name: `#${created.name}`, id: created.id, action: "created" };
  };

  // (Optional) ensure a public helper channel
  const ensurePublic = async (
    name: string,
    topic: string
  ): Promise<Created> => {
    const existing = interaction.guild!.channels.cache.find(
      (c) => c.type === ChannelType.GuildText && c.name === name
    );
    if (existing?.type === ChannelType.GuildText) {
      if (!existing.topic) await existing.setTopic(topic).catch(() => {});
      return { name: `#${existing.name}`, id: existing.id, action: "existing" };
    }

    const created = await interaction.guild!.channels.create({
      name,
      type: ChannelType.GuildText,
      topic,
    });
    return { name: `#${created.name}`, id: created.id, action: "created" };
  };

  // Create/ensure your core channels
  const adminAlerts = await ensurePrivate(
    "admin-alerts",
    "AI moderation flags & admin alerts (bot)."
  );
  const suggestionVote = await ensurePrivate(
    "suggestion-vote",
    "Staff-only voting on /suggest submissions."
  );
  const botLogs = await ensurePrivate(
    "bot-logs",
    "General bot logs, debug notices (optional)."
  );
  const reactionRolesSetup = await ensurePrivate(
    "reaction-roles-setup",
    "Staging area to configure & post reaction roles."
  );
  // Example public helper (optional)
  // const publicHowTo = await ensurePublic("bot-help", "Public help for using server commands.");

  // Upsert DB config
  await prisma.guildConfig.upsert({
    where: { guildId: interaction.guildId! },
    create: {
      guildId: interaction.guildId!,
      adminChannelId: adminAlerts.id,
      moderationAction: "flag",
      moderationThresh: "medium",
    },
    update: {
      adminChannelId: adminAlerts.id,
    },
  });

  // Reply with a neat summary & next steps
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
      "➡️ Paste these into your `.env` if you want to hard-wire them:",
      "```\n" +
        `ADMIN_CHANNEL_ID=${adminAlerts.id}\n` +
        `SUGGESTION_CHANNEL_ID=${suggestionVote.id}\n` +
        "```",
      "_(They’re also saved in the DB GuildConfig.)_",
    ].join("\n")
  );
}
