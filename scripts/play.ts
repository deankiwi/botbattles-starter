// Plays a local match between bots on the real engine and prints a summary.
//
//   npm run play -- bots/rules.ts bots/random.ts                 2 players
//   npm run play -- bots/rules.ts bots/random.ts bots/random.ts  3 players: the table size is the number of bots
//   npm run play -- my-bot.ts downloads/some-bot.js --games 200 --seed 7
//
// Each bot is a file whose default export is createBot(seed). Seats rotate between games so no bot always goes
// first, and a fresh bot is built for every decision, as in the real league.
import { flag, loadBot, playGame, positional } from './lib';

const args = process.argv.slice(2);
const files = positional(args);
const games = Number(flag(args, 'games', '50'));
const seed = Number(flag(args, 'seed', '1'));
if (files.length < 2 || files.length > 5) {
  console.error('Give 2 to 5 bot files, e.g.  npm run play -- bots/rules.ts bots/random.ts');
  process.exit(1);
}

const bots = await Promise.all(files.map(loadBot));
const names = bots.map((b, i) => `${b.name}${bots.filter(x => x.name === b.name).length > 1 ? `#${i + 1}` : ''}`);
const tally = bots.map(() => ({ wins: 0, games: 0, decisions: 0, ms: 0, maxMs: 0, fallbacks: 0 }));
const problems = new Set<string>();
let noWinner = 0, turns = 0;
const t0 = Date.now();

for (let k = 0; k < games; k++) {
  // Rotate seats: game k puts bot (i + k) % n in seat i.
  const order = bots.map((_, i) => (i + k) % bots.length);
  const deciders = order.map((b, seat) => (view: any, s: number) => bots[b].create(s).decide(view));
  const r = await playGame(deciders, seed * 100003 + k);
  turns += r.turns;
  if (r.winner == null) noWinner++; else tally[order[r.winner]].wins++;
  order.forEach((b, seat) => {
    const s = r.seats[seat], t = tally[b];
    t.games++; t.decisions += s.decisions; t.ms += s.ms; t.maxMs = Math.max(t.maxMs, s.maxMs); t.fallbacks += s.fallbacks;
    s.problems.forEach(p => problems.add(`${names[b]}: ${p}`));
  });
  if (games >= 20 && (k + 1) % 10 === 0) process.stdout.write(`\r${k + 1}/${games} games`);
}
if (games >= 20) process.stdout.write('\r              \r');

console.log(`${games} games, ${bots.length} players, seed ${seed}, avg ${(turns / games).toFixed(0)} turns, ${((Date.now() - t0) / 1000).toFixed(1)} s\n`);
const w = Math.max(...names.map(n => n.length), 3);
console.log(`${'bot'.padEnd(w)}  wins   win%  avg ms/decision  slowest ms  fallbacks`);
const even = 100 / bots.length;
tally.forEach((t, i) => console.log(
  `${names[i].padEnd(w)}  ${String(t.wins).padStart(4)}  ${(100 * t.wins / games).toFixed(1).padStart(5)}  ${(t.ms / Math.max(1, t.decisions)).toFixed(2).padStart(15)}  ${t.maxMs.toFixed(0).padStart(10)}  ${String(t.fallbacks).padStart(9)}`));
console.log(`\nAn even split would be ${even.toFixed(1)}% each. Games with no winner (turn cap): ${noWinner}.`);
if (problems.size) { console.log('\nFirst problems (a fallback move was played instead):'); [...problems].slice(0, 10).forEach(p => console.log('  ' + p)); }
