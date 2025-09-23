import type { Client } from "discord.js";
import { ChannelType, EmbedBuilder } from "discord.js";
import { openai } from "./openai.js";

let bot: Client | null = null;
let logChannelId = process.env.BOT_LOG_CHANNEL_ID ?? "";
let level = (process.env.ERROR_REPORT_LEVEL ?? "error").toLowerCase();
const floodWindowMs = 8000;
let lastSent = 0;

export function initErrorReporter(client: Client) {
  bot = client;
  logChannelId = process.env.BOT_LOG_CHANNEL_ID ?? "";
  level = (process.env.ERROR_REPORT_LEVEL ?? "error").toLowerCase();
}

export function hookProcessErrors() {
  process.on("unhandledRejection", (reason: any) => {
    reportError(reason, { where: "process.unhandledRejection" });
  });
  process.on("uncaughtException", (err) => {
    reportError(err, { where: "process.uncaughtException" });
  });
  process.on("warning", (warn) => {
    if (level === "warn") reportError(warn, { where: "process.warning" });
  });
}

function redact(input: string): string {
  if (!input) return input;
  return input
    .replace(/sk-[A-Za-z0-9-_]{20,}/g, "[REDACTED_OPENAI_KEY]")
    .replace(/[MN][A-Za-z\d]{23}\.[\w-]{6}\.[\w-]{27}/g, "[REDACTED_DISCORD_TOKEN]")
    .replace(/(\w+):\/\/([^:@\s]+):([^@\/\s]+)@/g, (_m, p1) => `${p1}://[REDACTED]@[host]/`)
    .replace(/DATABASE_URL=.*$/gm, "DATABASE_URL=[REDACTED]");
}

function serializeError(err: unknown) {
  if (err instanceof Error) {
    return { name: err.name, message: err.message, stack: err.stack ?? "" };
  }
  try {
    return { name: typeof err, message: JSON.stringify(err, null, 2).slice(0, 8000), stack: "" };
  } catch {
    return { name: typeof err, message: String(err), stack: "" };
  }
}

async function analyzeWithAI(summary: string, stack: string, context: Record<string, any>) {
  const sys = `You are a senior SRE. Output:
- Root Cause (1–2 lines)
- Impact
- Likely Fix (steps)
- Prevent
- Retry Safe? (yes/no + why)`;
  const user = `Summary:\n${summary}\n\nStack:\n${stack.slice(0, 6000)}\n\nContext:\n${JSON.stringify(context).slice(0, 2000)}`;
  try {
    const res = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0.2,
      messages: [{ role: "system", content: sys }, { role: "user", content: user }],
    });
    return (res.choices[0]?.message?.content ?? "").slice(0, 3500);
  } catch {
    return "";
  }
}

export async function reportError(err: unknown, context: Record<string, any> = {}) {
  const now = Date.now();
  if (now - lastSent < floodWindowMs) return;
  lastSent = now;

  const info = serializeError(err);
  const summary = `${info.name}: ${info.message}`;
  const stack = info.stack ? redact(info.stack) : "";
  const ctx = { ...context, node: process.version, env: process.env.NODE_ENV ?? "dev", ts: new Date().toISOString() };

  const analysis = await analyzeWithAI(redact(summary), stack, ctx);

  try {
    if (bot && logChannelId) {
      const ch = await bot.channels.fetch(logChannelId).catch(() => null);
      if (ch && ch.type === ChannelType.GuildText) {
        const embed = new EmbedBuilder()
          .setTitle("⚠️ Runtime error caught")
          .setDescription(analysis || "AI analysis unavailable.")
          .addFields(
            { name: "Summary", value: "```" + redact(summary).slice(0, 1000) + "```" },
            { name: "Where", value: "```" + JSON.stringify(context).slice(0, 800) + "```" }
          )
          .setTimestamp(new Date());

        const files: any[] = [];
        const raw = [summary, "\n\n", stack].join("");
        if (raw.length) files.push({ name: "error.txt", attachment: Buffer.from(redact(raw), "utf8") });

        await ch.send({ embeds: [embed], files }).catch(() => {});
      }
    }
  } catch {}

  const hook = process.env.N8N_WEBHOOK_URL;
  if (hook) {
    fetch(hook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "bot_error", summary: redact(summary), stack, context: ctx, analysis }),
    }).catch(() => {});
  }
}
