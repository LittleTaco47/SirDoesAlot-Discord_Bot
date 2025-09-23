import { prisma } from "./prisma.js";
import { env } from "../config.js";

export type EffectiveConfig = {
  adminChannelId: string;
  suggestionChannelId: string;
  logChannelId: string;
  moderationAction: "flag" | "delete" | "none";
  moderationThresh: "low" | "medium" | "high";
  suggestCooldownMin: number;
  suggestMajority: number;
  bypassRoleIds: string[];
};

const cache = new Map<string, { cfg: EffectiveConfig; ts: number }>();
const TTL = 60_000;

export async function getConfig(guildId: string): Promise<EffectiveConfig> {
  const hit = cache.get(guildId);
  if (hit && Date.now() - hit.ts < TTL) return hit.cfg;

  const row = await prisma.guildConfig.findUnique({ where: { guildId } });

  const cfg: EffectiveConfig = {
    adminChannelId: row?.adminChannelId ?? env.ADMIN_CHANNEL_ID,
    suggestionChannelId: row?.suggestionChannelId ?? env.SUGGESTION_CHANNEL_ID,
    logChannelId: row?.logChannelId ?? (process.env.BOT_LOG_CHANNEL_ID ?? env.ADMIN_CHANNEL_ID),
    moderationAction: (row?.moderationAction ?? env.MODERATION_ACTION) as any,
    moderationThresh: (row?.moderationThresh ?? env.MODERATION_THRESHOLD) as any,
    suggestCooldownMin: row?.suggestCooldownMin ?? Number(process.env.SUGGEST_COOLDOWN_MIN ?? 720),
    suggestMajority: row?.suggestMajority ?? Number(process.env.SUGGEST_MAJORITY ?? 0.6),
    bypassRoleIds: Array.isArray(row?.bypassRoleIds) ? (row!.bypassRoleIds as string[]) : [],
  };

  cache.set(guildId, { cfg, ts: Date.now() });
  return cfg;
}
