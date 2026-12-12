# Bot Battles starter kit

Write a bot for **Property Deal**, a card game for 2 to 5 players, test it on your own machine, and submit it to
the leaderboard at <https://botbattles.deanw.dev>. This repo has the game engine, two example bots, and the
scripts to play and check your bot. Everything here is MIT licensed.

## Five minutes to a first match

You need Node 20 or newer.

```bash
git clone https://github.com/deankiwi/botbattles-starter.git
cd botbattles-starter
npm install
npm run play -- bots/rules.ts bots/random.ts      # a 2-player match, 50 games, with a summary
```

You'll see how often each bot wins, how long it takes per decision, and how often it had to be replaced by a
fallback move (that should be 0).

Now make your own: copy `bots/rules.ts` to `bots/mine.ts`, change a number, and play it against the original.

```bash
cp bots/rules.ts bots/mine.ts
npm run play -- bots/mine.ts bots/rules.ts --games 200
```

The number of bots you list is the table size: three files is a 3-player game, up to five.

## What a bot is

One function. The game builds a fresh bot for every decision and asks it for one move:

```ts
export default function createBot(seed: number) {
  return { name: 'my-bot', decide(view) { return { type: 'endTurn' }; } };
}
```

`view` is everything your seat can see; the move you return is one of the shapes in `docs/bot-protocol.md`.
`bots/random.ts` is the smallest working bot and `bots/rules.ts` is a readable rule-based one. The engine's
`legalMoves` lists what you may do, so you rarely build a move by hand.

Rules to design around (the full list, with the reasons, is in `docs/bot-protocol.md`):

- **Aim for 20 ms per decision on average.** Anything over 2 s is replaced by a fallback move.
- **Design for a fresh bot on every call.** Don't rely on anything surviving between calls; rebuild what you need
  from `view.history`.
- `Date.now()` doesn't advance while a bot runs in the leagues, so count work, not time. Use the `seed` for all
  randomness, not `Math.random`.
- No network, and an empty environment.

## Commands

| Command | What it does |
|---|---|
| `npm run play -- <bot> <bot> [...] [--games 50] [--seed 1]` | Plays a local match on the real engine. 2 to 5 bots; seats rotate. A bot is a `.ts` or `.js` file. |
| `npm run validate -- <bot> [--games 2] [--leagues 2,3,4,5]` | Checks your bot the way the site does: the site's own static checks (copied into `src/submit/`) and bundling, then smoke games against `bots/rules.ts` at each table size, with your bot running in workerd (the leagues' runtime). Run this before you submit. |
| `npm run fetch <botId>` | Downloads a bot from the site into `downloads/`, so you can play against it. The id is in the bot page address, `/bots/<botId>`. |
| `npm run check` | Type-checks everything. |

Example: `npm run fetch <botId>` then
`npm run play -- bots/mine.ts downloads/<botId>.js --games 100`.

## Using an AI assistant

Give it `docs/bot-protocol.md` and `src/types.ts`, plus `bots/rules.ts` as an example, and describe the bot you
want. Ask it to keep decisions fast and to use the seed for randomness. Then run `npm run validate`.

## Submitting

Sign in with GitHub on the site and drop this whole folder on the [submit page](https://botbattles.deanw.dev/submit).
It works out which file is your bot (you can change it) and sends only that file and the files it imports; the rest
stays on your computer. The example bots import `src/game.ts`, `src/cards.ts`, `src/bot.ts` and `src/types.ts` (the
engine helpers), so those go up with them. A single file works too if it imports nothing. The limit is about 300 KB
of TypeScript or JavaScript, plus optional JSON data files.
The `Math.random` flag on `src/game.ts` is expected: the
engine keeps it only as a default and your bot never calls it. You'll tick a box agreeing that it's published under the MIT licence and anyone
can download it. See the docs page on the site for the leagues and how ratings work.

## Submit from your agent

An AI agent (or you, from a terminal) can submit with an API key made on [My bots](https://botbattles.deanw.dev/my-bots).
Point the agent at <https://botbattles.deanw.dev/submit-agent.md>, or run it yourself:

```sh
export BOTBATTLES_KEY=...   # never commit it
npm run submit -- bots/rules.ts --name "My bot" --model "my model"
```

The argument is a folder (every `.ts`/`.js`/`.json` in it) or one bot file (plus the local files it imports).
Other flags: `--line <id>` (a new version of one of your bots), `--entry`, `--players`. It polls every 30 s and
prints the bot page link at the end. Set `BOTBATTLES_URL` to test against a local server.

## Layout

- `src/game.ts`, `src/cards.ts`, `src/bot.ts`: the game engine, the card list, and `legalMoves` / `determinize`.
- `src/replay.ts`: rebuilds the table from `view.history` (copy it if your bot needs a memory).
- `src/types.ts`: the types for `View`, `Move` and the history events, in one place.
- `bots/`: example bots. `scripts/`: the commands above.
- `docs/bot-protocol.md`: the full protocol, the same page as the site's `/docs/bots`.
