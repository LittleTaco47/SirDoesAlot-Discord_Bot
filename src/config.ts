import 'dotenv/config';
import { z } from 'zod';

const EnvSchema = z.object({
  DISCORD_TOKEN: z.string().min(1),
  DISCORD_CLIENT_ID: z.string().min(1),
  GUILD_ID: z.string().optional(),
  ADMIN_CHANNEL_ID: z.string().min(1),
  DATABASE_URL: z.string().min(1),
  OPENAI_API_KEY: z.string().min(1),
  MODERATION_ACTION: z.enum(['flag', 'delete', 'none']).default('flag'),
  MODERATION_THRESHOLD: z.enum(['low', 'medium', 'high']).default('medium'),
  HENRIK_API_KEY: z.string().optional(),
  VAL_POLL_CRON: z.string().default('0 */6 * * *'),
  SUGGESTION_CHANNEL_ID: z.string().min(1),
  OWNER_USER_ID: z.string().min(1),
  SUGGEST_VOTE_DURATION_MIN: z.string().optional(),
  SUGGEST_MAJORITY: z.string().optional(),
  SUGGEST_COOLDOWN_MIN: z.string().optional(),
  SUGGEST_COOLDOWN_BYPASS_ROLES: z.string().optional(),
});

export const env = EnvSchema.parse(process.env);

export const COOLDOWN_MIN = Number(process.env.SUGGEST_COOLDOWN_MIN ?? 720);
export const COOLDOWN_BYPASS = (process.env.SUGGEST_COOLDOWN_BYPASS_ROLES ?? '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);


export const DOCS_ALLOWED = (process.env.DOCS_ALLOWED_CHANNELS ?? '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);