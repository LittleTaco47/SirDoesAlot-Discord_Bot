# Modular TypeScript Discord Bot (AI moderation • Reaction Roles • Valorant • Suggestions)

## Quick start
```bash
pnpm i
cp .env.example .env   # fill in tokens/IDs
pnpm prisma migrate dev --name init
pnpm deploy
pnpm dev
```

### Useful commands
- `/reactionroles create` + `/reactionroles post`
- `/linkvalorant riot:"Name#TAG"` then `/stats`
- `/suggest create text:"..."`

### Hosting
Runs fine on a Raspberry Pi 4+ with Node LTS. Use PM2 for auto-restart.