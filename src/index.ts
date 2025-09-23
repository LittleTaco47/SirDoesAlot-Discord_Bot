import { Client, GatewayIntentBits, Partials, Collection } from "discord.js";
import { env } from "./config.js";
import { logger } from "./lib/logger.js";
import { loadCommands } from "./util/loaders.js";

import { registerInteractionCreate } from "./events/interactionCreate.js";
import { registerMessageCreate } from "./events/messageCreate.js";
import { registerReactionRoles } from "./features/reactionRoles.js";
import { registerSuggestions } from "./features/suggestions.js";
import { initValorant } from "./features/valorant.js";
import { registerDocs } from "./features/docs.js";

import { initErrorReporter, hookProcessErrors, reportError } from "./lib/errorReporter.js";

export const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessageReactions,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});

(client as any).commands = new Collection();

// errors first
hookProcessErrors();
initErrorReporter(client);
client.on("error", (e) => reportError(e, { where: "client.error" }));
client.on("shardError", (e) => reportError(e, { where: "client.shardError" }));

await loadCommands(client);

registerInteractionCreate(client);
registerMessageCreate(client);
registerReactionRoles(client);
registerSuggestions(client);
initValorant(client);
registerDocs(client);

client.once("ready", () => {
  logger.info({ tag: client.user?.tag }, "✅ Bot ready");
});

await client.login(env.DISCORD_TOKEN);
