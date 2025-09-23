// src/index.ts
import { Client, GatewayIntentBits, Partials, Collection } from 'discord.js';
import { env } from './config.js';
import { logger } from './lib/logger.js';
import { loadCommands } from './util/loaders.js';
import { registerDocs } from './features/docs.js';

// features
import { registerReactionRoles } from './features/reactionRoles.js';
import { registerSuggestions } from './features/suggestions.js';
import { initValorant } from './features/valorant.js';

// events – use register functions now
import { registerInteractionCreate } from './events/interactionCreate.js';
import { registerMessageCreate } from './events/messageCreate.js';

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
await loadCommands(client);

// register listeners AFTER client exists
registerInteractionCreate(client);
registerMessageCreate(client);
registerReactionRoles(client);
registerSuggestions(client);
initValorant(client);
registerDocs(client);

client.once('ready', () => {
  logger.info({ tag: client.user?.tag }, '✅ Bot ready');
});

await client.login(env.DISCORD_TOKEN);
