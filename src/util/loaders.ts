import { Client, REST, Routes, Collection } from "discord.js";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { env } from "../config.js";
import { logger } from "../lib/logger.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const commandsPath = path.join(__dirname, "..", "commands");

export async function loadCommands(client: Client) {
  const files = (await readdir(commandsPath)).filter((f) =>
    /\.(?:[cm]?js|ts)$/.test(f)
  );

  (client as any).commands ??= new Collection();
  const definitions: any[] = [];

  for (const file of files) {
    const moduleUrl = pathToFileURL(path.join(commandsPath, file)).href;
    const mod = await import(moduleUrl);
    if (mod?.data && mod?.execute) {
      (client as any).commands.set(mod.data.name, mod);
      definitions.push(mod.data.toJSON());
    }
  }

  const rest = new REST({ version: "10" }).setToken(env.DISCORD_TOKEN);
  if (env.GUILD_ID) {
    await rest.put(
      Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.GUILD_ID),
      { body: definitions }
    );
    logger.info("🔁 Registered guild slash commands");
  } else {
    await rest.put(Routes.applicationCommands(env.DISCORD_CLIENT_ID), {
      body: definitions,
    });
    logger.info("🌐 Registered global slash commands");
  }
}
