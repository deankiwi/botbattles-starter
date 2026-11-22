// Downloads a bot from the Bot Battles site so you can play against it.
//
//   npm run fetch <botId>            saves downloads/<botId>.js
//   npm run fetch <botId> -- --site http://localhost:8788
//
// The bot id is the last part of its page address, e.g. /bots/<botId>. Then:
//   npm run play -- my-bot.ts downloads/<botId>.js bots/rules.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { flag, positional } from './lib';

const args = process.argv.slice(2);
const [botId] = positional(args);
const site = flag(args, 'site', 'https://botbattles.deanw.dev').replace(/\/+$/, '');
if (!botId) { console.error('Usage: npm run fetch <botId>   (the id is in the bot page address, /bots/<botId>)'); process.exit(1); }

const res = await fetch(`${site}/api/bots/${encodeURIComponent(botId)}/download?file=bundle`);
if (!res.ok) { console.error(`Couldn't download ${botId}: ${res.status} ${(await res.text()).slice(0, 200)}`); process.exit(1); }
const safe = botId.replace(/[^A-Za-z0-9._-]+/g, '_');
mkdirSync('downloads', { recursive: true });
writeFileSync(`downloads/${safe}.js`, await res.text());
console.log(`Saved downloads/${safe}.js (published under the MIT licence; keep the notice at the top of the file)`);
