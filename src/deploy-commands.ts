import { Client } from 'discord.js';
import { loadCommands } from './util/loaders.js';

const client = new Client({ intents: [] });
await loadCommands(client);
process.exit(0);