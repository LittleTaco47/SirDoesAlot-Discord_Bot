// src/features/valorant.ts
import axios from 'axios';
import cron from 'node-cron';
import { env } from '../config.js';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import type { Client } from 'discord.js';

let bot: Client | null = null;
export function initValorant(client: Client) {
  bot = client;
  // scheduler starts here
  cron.schedule(env.VAL_POLL_CRON, poll);
}

async function fetchPUUID(gameName: string, tagLine: string) {
  const url = `https://api.henrikdev.xyz/valorant/v1/account/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`;
  const res = await axios.get(url, { headers: env.HENRIK_API_KEY ? { 'Authorization': env.HENRIK_API_KEY } : {} }).catch(() => null);
  return res?.data?.data?.puuid as string | undefined;
}

async function fetchMMRByPUUID(puuid: string, region = 'na') {
  const url = `https://api.henrikdev.xyz/valorant/v2/by-puuid/mmr/${region}/${puuid}`;
  const res = await axios.get(url, { headers: env.HENRIK_API_KEY ? { 'Authorization': env.HENRIK_API_KEY } : {} }).catch(() => null);
  const d = res?.data?.data?.current_data;
  if (!d) return null;
  return { tier: d.currenttier as number, tierName: d.currenttierpatched as string };
}

export async function getCurrentRank(v: { puuid?: string|null; gameName: string; tagLine: string; region?: string|null; }) {
  let puuid = v.puuid ?? undefined;
  if (!puuid) {
    puuid = await fetchPUUID(v.gameName, v.tagLine);
    if (puuid) {
      try {
        const user = await prisma.user.findFirst({ where: { valorant: { gameName: v.gameName, tagLine: v.tagLine } } });
        if (user) await prisma.valorantProfile.update({ where: { userId: user.id }, data: { puuid } });
      } catch {}
    }
  }
  if (!puuid) return null;
  return await fetchMMRByPUUID(puuid, v.region ?? 'na');
}

async function poll() {
  logger.info('🕒 Valorant rank poll tick');
  const profiles = await prisma.valorantProfile.findMany({ include: { user: true } });
  for (const p of profiles) {
    try {
      const cur = await getCurrentRank(p);
      if (!cur) continue;
      if (p.lastTier == null || cur.tier !== p.lastTier) {
        await prisma.valorantProfile.update({ where: { id: p.id }, data: { lastTier: cur.tier, lastRank: cur.tierName } });
        if (bot) {
          const user = await bot.users.fetch(p.user.discordId).catch(() => null);
          if (user) {
            await user.send(`🎉 Rank update: **${p.gameName}#${p.tagLine}** is now **${cur.tierName}** (${cur.tier}).`).catch(() => {});
          }
        }
      }
    } catch (e) {
      logger.warn({ user: p.userId }, 'Valorant poll error');
    }
  }
}
