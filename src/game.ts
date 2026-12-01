import { CARDS, COLORS, SETS, type Color } from './cards';

export interface PropCard { id: number; color: Color }
export interface Buildings { house?: number; hotel?: number }

export type BotLevel = 'easy' | 'medium' | 'hard';

export interface Player {
  id: string;
  token: string;
  name: string;
  hand: number[];
  bank: number[];
  props: PropCard[];
  buildings: Partial<Record<Color, Buildings>>;
  bot?: BotLevel | true;   // `true` in games saved before levels existed
  baseName?: string;       // bots: the name before numbering ("Medium" for "Medium 2"); older saves lack it
}

export type PendingType = 'rent' | 'debt' | 'birthday' | 'slydeal' | 'forceddeal' | 'dealbreaker';

export type Stage = 'respond' | 'counter' | 'pay';

// An action waiting on other players. Every target is dealt with at the same time,
// each at their own stage; targets leave the list once they're done.
export interface Pending {
  type: PendingType;
  from: string;
  label: string;
  targets: string[];
  stages: Record<string, Stage>;
  amount: number;
  color?: Color;
  takeId?: number;
  giveId?: number;
}

export interface Game {
  phase: 'lobby' | 'playing' | 'finished';
  hostId: string | null;
  players: Player[];
  deck: number[];
  discard: number[];
  discardBy?: string[]; // who put each discard[i] there (older saves and bot simulations lack it)
  turn: number;
  turnCount?: number;   // turns started this game (older saves lack it)
  playsLeft: number;
  pending: Pending | null;
  log: string[];
  logTotal?: number;    // lines ever logged this game (the log keeps only the latest), so a line has a stable number
  winner: string | null;
  // Live games only: people are always asked before an action against them goes through (and before a
  // Just Say No against theirs is accepted), whether or not they hold a Just Say No, so how quickly the
  // game moves on doesn't give their hand away. Bots and simulations skip the question as before.
  alwaysAsk?: boolean;
  undo?: UndoRequest | null;
  // Every public change this game, as structured events for bots (docs/bot-protocol.md). Unfiltered: draws
  // carry their cards, and view() strips them for other seats. Absent in bot simulations, so they don't record.
  history?: HistoryEvent[];
  historyFrom?: number; // set when a game already running got its history late: events start at this turn
}

// One public change to the game. Seats are indexes into `players`; cards are card ids.
// The format is a public contract for bot authors: see docs/bot-protocol.md, and bump HISTORY_VERSION on a change.
export type HistoryEvent =
  | { t: 'start'; players: number }
  | { t: 'turn'; seat: number; n: number }
  | { t: 'draw'; seat: number; n: number; cards?: number[] }
  | { t: 'reshuffle'; n: number }
  | { t: 'bank'; seat: number; card: number }
  | { t: 'prop'; seat: number; card: number; color: Color }
  | { t: 'move'; seat: number; card: number; from: Color; to: Color }
  | { t: 'build'; seat: number; card: number; color: Color }
  | { t: 'passgo'; seat: number; card: number }
  | { t: 'rent'; seat: number; card: number; color: Color; amount: number; targets: number[]; doubles: number[] }
  | { t: 'debt'; seat: number; card: number; target: number; amount: number }
  | { t: 'birthday'; seat: number; card: number; targets: number[]; amount: number }
  | { t: 'sly'; seat: number; card: number; target: number; take: number }
  | { t: 'forced'; seat: number; card: number; target: number; take: number; give: number }
  | { t: 'breaker'; seat: number; card: number; target: number; color: Color }
  | { t: 'jsn'; seat: number; card: number; against: number }
  | { t: 'accept'; seat: number; against: number }   // a player the game waited on chose not to Just Say No
  | { t: 'blocked'; seat: number; target: number }
  | { t: 'take'; from: number; to: number; card: number }
  | { t: 'takeSet'; from: number; to: number; color: Color; cards: number[]; house?: number; hotel?: number; banked?: number[] }
  | { t: 'pay'; from: number; to: number; cards: number[] }
  | { t: 'discard'; seat: number; cards: number[] }
  | { t: 'end'; seat: number }
  | { t: 'win'; seat: number };

export const HISTORY_VERSION = 1;

const record = (g: Game, e: HistoryEvent) => { g.history?.push(e); };
const seat = (g: Game, p: Player) => g.players.indexOf(p);

// Someone asked to rewind the game to an earlier log entry; every other person must agree.
export interface UndoRequest { by: string; seq: number; line: string; votes: Record<string, boolean> }

export const MAX_PLAYERS = 5;
export const HAND_LIMIT = 7;

export class GameError extends Error {}
const fail = (message: string): never => { throw new GameError(message); };

export const newGame = (): Game => ({
  phase: 'lobby', hostId: null, players: [], deck: [], discard: [],
  turn: 0, playsLeft: 0, pending: null, log: [], winner: null,
});

const money = (n: number) => `£${n}M`;
export const total = (ids: number[]) => ids.reduce((s, id) => s + CARDS[id].value, 0);

// Swappable so simulations can replay a game from a seed.
let random = Math.random;
export const setRandom = (fn: () => number) => { random = fn; };

export function shuffle<T>(a: T[], rng = random): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Seat markers for the log: a coloured dot per seat (the front end uses the same list, by seat order, in the
// move stack and next to each player's name). A log line is "<actor dot> <card symbol> [→ <target dot>] <detail>".
export const SEAT_MARKS = ['🔴', '🔵', '🟢', '🟡', '🟣'];
const mk = (g: Game, p: Player) => SEAT_MARKS[g.players.indexOf(p)] ?? '⚪';

export function log(g: Game, line: string) {
  g.log.push(line);
  g.logTotal = (g.logTotal ?? 0) + 1;
  if (g.log.length > 60) g.log.splice(0, g.log.length - 60);
}

const getPlayer = (g: Game, id: unknown) => g.players.find(p => p.id === id) ?? fail('Unknown player');
const current = (g: Game) => g.players[g.turn];

export const countColor = (p: Player, c: Color) => {
  let n = 0;
  for (const x of p.props) if (x.color === c) n++;
  return n;
};
export const isComplete = (p: Player, c: Color) => countColor(p, c) >= SETS[c].size;
export const completeColors = (p: Player) => p.props.length ? COLORS.filter(c => isComplete(p, c)) : [];

// Rainbow Wilds alone earn no rent: a colour needs at least one other card in it.
export const rentable = (p: Player, c: Color) => p.props.some(x => x.color === c && !CARDS[x.id].any);

export function rentFor(p: Player, c: Color): number {
  const n = Math.min(countColor(p, c), SETS[c].size);
  if (!n || !rentable(p, c)) return 0;
  let rent = SETS[c].rent[n - 1];
  if (isComplete(p, c)) {
    const b = p.buildings[c];
    if (b?.house != null) rent += 3;
    if (b?.hotel != null) rent += 4;
  }
  return rent;
}

// Cards a player can hand over to pay a debt (never cards in hand; rainbow wilds are worthless).
export function payables(p: Player): number[] {
  const ids = [...p.bank, ...p.props.map(x => x.id).filter(id => CARDS[id].value > 0)];
  for (const b of Object.values(p.buildings)) {
    if (b?.house != null) ids.push(b.house);
    if (b?.hotel != null) ids.push(b.hotel);
  }
  return ids;
}

function draw(g: Game, p: Player, n: number) {
  const cards: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!g.deck.length) {
      if (!g.discard.length) break;
      record(g, { t: 'reshuffle', n: g.discard.length });
      g.deck = shuffle(g.discard);
      g.discard = [];
      if (g.discardBy) g.discardBy = [];
    }
    cards.push(g.deck.pop()!);
  }
  p.hand.push(...cards);
  record(g, { t: 'draw', seat: seat(g, p), n: cards.length, cards });
}

function takeFromHand(p: Player, id: number) {
  const i = p.hand.indexOf(id);
  if (i < 0) fail('That card is not in your hand');
  p.hand.splice(i, 1);
}

// Moves a card a player owns on the table (bank, property or building) to another player.
function giveTo(from: Player, to: Player, id: number) {
  const bi = from.bank.indexOf(id);
  if (bi >= 0) { from.bank.splice(bi, 1); to.bank.push(id); return; }
  const pi = from.props.findIndex(x => x.id === id);
  if (pi >= 0) { const [pc] = from.props.splice(pi, 1); to.props.push(pc); return; }
  for (const b of Object.values(from.buildings)) {
    if (b?.house === id) { delete b.house; to.bank.push(id); return; }
    if (b?.hotel === id) { delete b.hotel; to.bank.push(id); return; }
  }
  fail('That card is not on the table');
}

const others = (g: Game, me: Player) => {
  const n = g.players.length, start = g.players.indexOf(me);
  return Array.from({ length: n - 1 }, (_, i) => g.players[(start + 1 + i) % n].id);
};

// ---------- lobby ----------

export function join(g: Game, rawName: unknown, token: string): string {
  const name = String(rawName ?? '').trim().slice(0, 16) || 'Player';
  if (!token) fail('Missing token');
  const existing = g.players.find(p => p.token === token);
  if (existing) {
    if (g.phase === 'lobby') { existing.name = name; nameBots(g); }
    return existing.id;
  }
  if (g.phase !== 'lobby') fail('This game has already started');
  if (g.players.length >= MAX_PLAYERS) fail(`This game is full (${MAX_PLAYERS} players max)`);
  const p: Player = { id: crypto.randomUUID().slice(0, 8), token, name, hand: [], bank: [], props: [], buildings: {} };
  g.players.push(p);
  // Bots can't host, so a person arriving at a bots-only lobby (e.g. the host refreshing) takes over.
  if (!g.players.some(x => x.id === g.hostId && !x.bot) && !token.startsWith('bot-')) g.hostId = p.id;
  nameBots(g);
  return p.id;
}

export function leave(g: Game, id: string) {
  if (g.phase !== 'lobby') return;
  g.players = g.players.filter(p => p.id !== id);
  if (g.hostId === id) g.hostId = g.players.find(p => !p.bot)?.id ?? null;
  nameBots(g);
}

export const BOT_NAME_MAX = 16;

// Bots show the name of the bot playing. When two bots share one (or a person has it), they're all numbered in
// seat order: "Medium 1", "Medium 2". Bots from older saves (no baseName) keep the name they have.
export function nameBots(g: Game) {
  const groups = new Map<string, Player[]>();
  for (const p of g.players) {
    if (!p.bot || !p.baseName) continue;
    const k = p.baseName.toLowerCase();
    groups.set(k, [...groups.get(k) ?? [], p]);
  }
  for (const [k, list] of groups) {
    const clash = list.length > 1 || g.players.some(h => !h.bot && h.name.toLowerCase() === k);
    list.forEach((p, i) => { p.name = clash ? `${p.baseName} ${i + 1}` : p.baseName!; });
  }
}

export const botBaseName = (raw: unknown) => String(raw ?? '').trim().slice(0, BOT_NAME_MAX) || 'Bot';

// Seats a bot: a new one in the lobby, or one taking over a person's seat (hand and table stay as they are).
export function makeBot(g: Game, p: Player, level: BotLevel, baseName: string, token: string) {
  p.bot = level;
  p.token = token;
  p.baseName = botBaseName(baseName);
  nameBots(g);
}

// People at the table other than `pid`.
export const otherHumans = (g: Game, pid: string) => g.players.filter(p => !p.bot && p.id !== pid);

// A person leaves a running game. With other people still playing, the bot `seat` takes their seat (logged as
// "<name> <did>", and anything waiting on them goes ahead as the bot would); without, the game ends with no winner.
// Returns what happened. The person can't play the seat while it's a bot; a leaver also gets a new `token`.
export function leaveMidGame(g: Game, pid: string, seat: { level: BotLevel; baseName: string; token: string } | null, did = 'left'): 'replaced' | 'ended' {
  if (g.phase !== 'playing') fail('The game is not running');
  const p = getPlayer(g, pid);
  if (p.bot) fail('That seat is already a bot');
  const was = p.name;
  if (!otherHumans(g, pid).length || !seat) {
    g.phase = 'finished';
    g.winner = null;
    g.pending = null;
    g.undo = null;
    log(g, `${was} left; the game is over`);
    return 'ended';
  }
  makeBot(g, p, seat.level, seat.baseName, seat.token);
  if (g.hostId === pid) g.hostId = otherHumans(g, pid)[0].id;
  if (g.undo) {
    if (g.undo.by === pid) g.undo = null;
    else delete g.undo.votes[pid];
  }
  log(g, `${was} ${did}; ${p.name} took over`);
  advance(g);
  checkWin(g);
  return 'replaced';
}

function start(g: Game) {
  g.deck = shuffle(CARDS.map(c => c.id));
  g.discard = [];
  g.discardBy = [];
  g.pending = null;
  g.winner = null;
  g.log = [];
  g.logTotal = 0;
  g.undo = null;
  g.history = [{ t: 'start', players: g.players.length }];
  delete g.historyFrom;
  g.phase = 'playing';
  for (const p of g.players) {
    p.hand = []; p.bank = []; p.props = []; p.buildings = {};
    draw(g, p, 5);
  }
  g.turn = Math.floor(random() * g.players.length);
  g.turnCount = 0;
  log(g, 'Game started!');
  startTurn(g);
}

function startTurn(g: Game) {
  const p = current(g);
  g.turnCount = (g.turnCount ?? 0) + 1;
  record(g, { t: 'turn', seat: g.turn, n: g.turnCount });
  const before = p.hand.length;
  draw(g, p, before ? 2 : 5);
  g.playsLeft = 3;
  log(g, `▶ ${mk(g, p)} drew ${p.hand.length - before}`);
}

// ---------- turn actions ----------

function requireTurn(g: Game, me: Player) {
  if (g.phase !== 'playing') fail('The game is not running');
  if (current(g).id !== me.id) fail("It's not your turn");
  if (g.pending) fail('Waiting for the current action to finish');
}

function toDiscard(g: Game, p: Player, id: number) {
  g.discard.push(id);
  g.discardBy?.push(p.id);
}

function use(g: Game, me: Player, id: number) {
  takeFromHand(me, id);
  toDiscard(g, me, id);
  g.playsLeft--;
}

function play(g: Game, me: Player, msg: any) {
  requireTurn(g, me);
  if (g.playsLeft <= 0) fail('No plays left — end your turn');
  const id = Number(msg.cardId);
  const card = CARDS[id] ?? fail('Unknown card');
  if (!me.hand.includes(id)) fail('That card is not in your hand');

  if (msg.as === 'bank' || card.kind === 'money') {
    if (card.kind === 'property' || card.kind === 'wild') fail('Properties cannot go in the bank');
    takeFromHand(me, id);
    me.bank.push(id);
    g.playsLeft--;
    record(g, { t: 'bank', seat: seat(g, me), card: id });
    log(g, `${mk(g, me)} 💷 ${money(card.value)}`);
    return;
  }

  switch (card.kind) {
    case 'property': {
      takeFromHand(me, id);
      me.props.push({ id, color: card.color! });
      g.playsLeft--;
      record(g, { t: 'prop', seat: seat(g, me), card: id, color: card.color! });
      log(g, `${mk(g, me)} 🏘 ${card.name}`);
      return;
    }
    case 'wild': {
      const color = msg.color as Color;
      if (!card.colors!.includes(color)) fail('Pick a valid colour for this wild');
      takeFromHand(me, id);
      me.props.push({ id, color });
      g.playsLeft--;
      record(g, { t: 'prop', seat: seat(g, me), card: id, color });
      log(g, `${mk(g, me)} 🌈 ${SETS[color].name}`);
      return;
    }
    case 'rent': return playRent(g, me, id, msg);
    case 'action': return playAction(g, me, id, msg);
  }
}

function playRent(g: Game, me: Player, id: number, msg: any) {
  const card = CARDS[id];
  const color = msg.color as Color;
  if (!card.colors!.includes(color)) fail('That rent card cannot charge that colour');
  if (!countColor(me, color)) fail('You have no properties of that colour');
  if (!rentable(me, color)) fail("A Rainbow Wild on its own can't be charged rent");
  const doubles = [...new Set<number>((msg.doubles ?? []).map(Number))];
  for (const d of doubles) {
    if (!me.hand.includes(d) || CARDS[d].action !== 'doublerent') fail('Invalid Double the Rent card');
  }
  if (1 + doubles.length > g.playsLeft) fail('Not enough plays left');
  let targets: string[];
  if (card.any) {
    const t = getPlayer(g, msg.target);
    if (t.id === me.id) fail('Pick another player');
    targets = [t.id];
  } else {
    targets = others(g, me);
  }
  const amount = rentFor(me, color) * 2 ** doubles.length;
  use(g, me, id);
  for (const d of doubles) use(g, me, d);
  record(g, { t: 'rent', seat: seat(g, me), card: id, color, amount, targets: targets.map(t => seat(g, getPlayer(g, t))), doubles });
  const dbl = doubles.length ? ` ×${2 ** doubles.length}` : '';
  const who = card.any ? mk(g, getPlayer(g, targets[0])) : 'all';
  log(g, `${mk(g, me)} 💰 → ${who} ${SETS[color].name} ${money(amount)}${dbl}`);
  begin(g, { type: 'rent', from: me.id, label: `${SETS[color].name} rent`, targets, amount, color });
}

function playAction(g: Game, me: Player, id: number, msg: any) {
  const card = CARDS[id];
  const target = () => {
    const t = getPlayer(g, msg.target);
    if (t.id === me.id) fail('Pick another player');
    return t;
  };
  switch (card.action) {
    case 'justsayno':
      return fail('Save Just Say No for when someone targets you — or bank it');
    case 'doublerent':
      return fail('Double the Rent is played together with a rent card — or bank it');
    case 'passgo':
      use(g, me, id);
      record(g, { t: 'passgo', seat: seat(g, me), card: id });
      draw(g, me, 2);
      log(g, `${mk(g, me)} 🎲 +2`);
      return;
    case 'house':
    case 'hotel': {
      const color = msg.color as Color;
      if (!SETS[color]) fail('Pick a set');
      if (!SETS[color].buildable) fail("You can't build on stations or utilities");
      if (!isComplete(me, color)) fail('You need a complete set first');
      const b = (me.buildings[color] ??= {});
      if (card.action === 'house') {
        if (b.house != null) fail('That set already has a house');
        b.house = id;
      } else {
        if (b.house == null) fail('That set needs a house first');
        if (b.hotel != null) fail('That set already has a hotel');
        b.hotel = id;
      }
      takeFromHand(me, id);
      g.playsLeft--;
      record(g, { t: 'build', seat: seat(g, me), card: id, color });
      log(g, `${mk(g, me)} ${card.action === 'house' ? '🏠' : '🏨'} ${SETS[color].name}`);
      return;
    }
    case 'debtcollector': {
      const t = target();
      use(g, me, id);
      record(g, { t: 'debt', seat: seat(g, me), card: id, target: seat(g, t), amount: 5 });
      log(g, `${mk(g, me)} 📞 → ${mk(g, t)} ${money(5)}`);
      return begin(g, { type: 'debt', from: me.id, label: 'Debt Collector', targets: [t.id], amount: 5 });
    }
    case 'birthday': {
      use(g, me, id);
      record(g, { t: 'birthday', seat: seat(g, me), card: id, targets: others(g, me).map(t => seat(g, getPlayer(g, t))), amount: 2 });
      log(g, `${mk(g, me)} 🎂 → all ${money(2)}`);
      return begin(g, { type: 'birthday', from: me.id, label: "It's My Birthday", targets: others(g, me), amount: 2 });
    }
    case 'slydeal': {
      const t = target();
      const takeId = Number(msg.takeId);
      const pc = t.props.find(x => x.id === takeId) ?? fail('Pick one of their properties');
      if (isComplete(t, pc.color)) fail("You can't Sly Deal from a complete set");
      use(g, me, id);
      record(g, { t: 'sly', seat: seat(g, me), card: id, target: seat(g, t), take: takeId });
      log(g, `${mk(g, me)} 🥷 → ${mk(g, t)}`);
      return begin(g, { type: 'slydeal', from: me.id, label: 'Sly Deal', targets: [t.id], amount: 0, takeId });
    }
    case 'forceddeal': {
      const t = target();
      const takeId = Number(msg.takeId), giveId = Number(msg.giveId);
      const pc = t.props.find(x => x.id === takeId) ?? fail('Pick one of their properties');
      if (isComplete(t, pc.color)) fail("You can't take from a complete set");
      if (!me.props.some(x => x.id === giveId)) fail('Pick one of your properties to give');
      use(g, me, id);
      record(g, { t: 'forced', seat: seat(g, me), card: id, target: seat(g, t), take: takeId, give: giveId });
      log(g, `${mk(g, me)} 🔄 → ${mk(g, t)}`);
      return begin(g, { type: 'forceddeal', from: me.id, label: 'Forced Deal', targets: [t.id], amount: 0, takeId, giveId });
    }
    case 'dealbreaker': {
      const t = target();
      const color = msg.color as Color;
      if (!SETS[color] || !isComplete(t, color)) fail('Pick a complete set');
      use(g, me, id);
      record(g, { t: 'breaker', seat: seat(g, me), card: id, target: seat(g, t), color });
      log(g, `${mk(g, me)} 💥 → ${mk(g, t)} ${SETS[color].name}`);
      return begin(g, { type: 'dealbreaker', from: me.id, label: 'Deal Breaker', targets: [t.id], amount: 0, color });
    }
  }
}

function moveWild(g: Game, me: Player, msg: any) {
  requireTurn(g, me);
  const pc = me.props.find(x => x.id === Number(msg.cardId)) ?? fail('Not one of your properties');
  const card = CARDS[pc.id];
  const color = msg.color as Color;
  if (card.kind !== 'wild') fail('Only wild cards can be moved');
  if (!card.colors!.includes(color)) fail('That wild cannot be that colour');
  record(g, { t: 'move', seat: seat(g, me), card: pc.id, from: pc.color, to: color });
  pc.color = color;
  log(g, `${mk(g, me)} 🌈 → ${SETS[color].name}`);
}

function endTurn(g: Game, me: Player, msg: any) {
  requireTurn(g, me);
  const excess = me.hand.length - HAND_LIMIT;
  if (excess > 0) {
    const discards = [...new Set<number>((msg.discards ?? []).map(Number))];
    if (discards.length !== excess) fail(`Discard ${excess} card${excess > 1 ? 's' : ''} first`);
    for (const id of discards) if (!me.hand.includes(id)) fail('That card is not in your hand');
    for (const id of discards) { takeFromHand(me, id); toDiscard(g, me, id); }
    record(g, { t: 'discard', seat: seat(g, me), cards: discards });
    log(g, `${mk(g, me)} 🗑 ×${excess}`);
  }
  record(g, { t: 'end', seat: g.turn });
  g.turn = (g.turn + 1) % g.players.length;
  startTurn(g);
}

// ---------- pending actions (Just Say No / payments) ----------

const hasJSN = (p: Player) => p.hand.some(id => CARDS[id].action === 'justsayno');
// Whether this player is asked (and the game waits) before the next step goes ahead.
const asks = (g: Game, p: Player) => hasJSN(p) || (!!g.alwaysAsk && !p.bot);

function useJSN(g: Game, p: Player, against: Player) {
  const id = p.hand.find(id => CARDS[id].action === 'justsayno') ?? fail("You don't have a Just Say No");
  takeFromHand(p, id);
  toDiscard(g, p, id);
  record(g, { t: 'jsn', seat: seat(g, p), card: id, against: seat(g, against) });
}

function begin(g: Game, p: Omit<Pending, 'stages'>) {
  g.pending = { ...p, stages: Object.fromEntries(p.targets.map(id => [id, 'respond'])) };
  advance(g);
}

// This target is finished with — paid, blocked or stolen from.
function done(g: Game, tid: string) {
  const p = g.pending!;
  p.targets = p.targets.filter(id => id !== tid);
  delete p.stages[tid];
}

// A target accepted: either they now owe money, or the steal happens.
function resolve(g: Game, tid: string) {
  const p = g.pending!;
  if (p.type === 'rent' || p.type === 'debt' || p.type === 'birthday') {
    p.stages[tid] = 'pay';
    return;
  }
  const actor = getPlayer(g, p.from), t = getPlayer(g, tid);
  if (p.type === 'slydeal') {
    giveTo(t, actor, p.takeId!);
    record(g, { t: 'take', from: seat(g, t), to: seat(g, actor), card: p.takeId! });
    log(g, `${mk(g, actor)} ← ${mk(g, t)} ${CARDS[p.takeId!].name}`);
  } else if (p.type === 'forceddeal') {
    giveTo(t, actor, p.takeId!);
    record(g, { t: 'take', from: seat(g, t), to: seat(g, actor), card: p.takeId! });
    giveTo(actor, t, p.giveId!);
    record(g, { t: 'take', from: seat(g, actor), to: seat(g, t), card: p.giveId! });
    log(g, `${mk(g, actor)} ⇄ ${mk(g, t)} ${CARDS[p.giveId!].name} ⇄ ${CARDS[p.takeId!].name}`);
  } else if (p.type === 'dealbreaker') {
    const c = p.color!;
    const e: HistoryEvent & { t: 'takeSet' } = { t: 'takeSet', from: seat(g, t), to: seat(g, actor), color: c, cards: [] };
    for (const pc of t.props.filter(x => x.color === c)) { giveTo(t, actor, pc.id); e.cards.push(pc.id); }
    const b = t.buildings[c];
    delete t.buildings[c];
    const mine = (actor.buildings[c] ??= {});
    for (const k of ['house', 'hotel'] as const) {
      if (b?.[k] == null) continue;
      if (mine[k] == null) { mine[k] = b[k]; e[k] = b[k]; }
      else { actor.bank.push(b[k]!); (e.banked ??= []).push(b[k]!); }
    }
    record(g, e);
    log(g, `${mk(g, actor)} ← ${mk(g, t)} ${SETS[c].name} set`);
  }
  done(g, tid);
}

// Skips any step that needs no decision, for every target, stopping where a player has to choose something.
function advance(g: Game) {
  const p = g.pending;
  if (!p) return;
  const actor = getPlayer(g, p.from);
  for (const tid of [...p.targets]) {
    const t = getPlayer(g, tid);
    while (p.targets.includes(tid)) {
      const stage = p.stages[tid];
      if (stage === 'respond') {
        if (asks(g, t)) break;
        resolve(g, tid);
      } else if (stage === 'counter') {
        if (asks(g, actor)) break;
        record(g, { t: 'blocked', seat: seat(g, actor), target: seat(g, t) });
        log(g, `${mk(g, t)} 🚫 ${mk(g, actor)} ${p.label}`);
        done(g, tid);
      } else {
        const avail = payables(t);
        const worth = total(avail);
        if (worth === 0) {
          record(g, { t: 'pay', from: seat(g, t), to: seat(g, actor), cards: [] });
          log(g, `${mk(g, t)} 💷 → ${mk(g, actor)} nothing`);
          done(g, tid);
        } else if (worth <= p.amount) {
          for (const id of avail) giveTo(t, actor, id);
          record(g, { t: 'pay', from: seat(g, t), to: seat(g, actor), cards: avail });
          log(g, `${mk(g, t)} 💷 → ${mk(g, actor)} all ${money(worth)}`);
          done(g, tid);
        } else {
          break;
        }
      }
    }
  }
  if (!p.targets.length) g.pending = null;
}

function respond(g: Game, me: Player, accept: boolean, target: unknown) {
  const p = g.pending ?? fail('Nothing to respond to');
  const actor = getPlayer(g, p.from);
  if (p.stages[me.id] === 'respond') {
    if (accept) {
      record(g, { t: 'accept', seat: seat(g, me), against: seat(g, actor) });
      resolve(g, me.id);
    }
    else {
      useJSN(g, me, actor);
      p.stages[me.id] = 'counter';
      log(g, `${mk(g, me)} 🛑 → ${mk(g, actor)}`);
    }
  } else if (me.id === actor.id) {
    const tid = p.targets.find(id => id === target && p.stages[id] === 'counter')
      ?? p.targets.find(id => p.stages[id] === 'counter')
      ?? fail('Not your decision');
    const t = getPlayer(g, tid);
    if (accept) {
      record(g, { t: 'accept', seat: seat(g, actor), against: seat(g, t) });
      record(g, { t: 'blocked', seat: seat(g, actor), target: seat(g, t) });
      log(g, `${mk(g, t)} 🚫 ${mk(g, actor)} ${p.label}`);
      done(g, tid);
    } else {
      useJSN(g, me, t);
      p.stages[tid] = 'respond';
      log(g, `${mk(g, me)} 🛑 → ${mk(g, t)} again`);
    }
  } else if (p.stages[me.id] === 'pay') {
    fail('Choose cards to pay with');
  } else {
    fail('Not your decision');
  }
  advance(g);
}

// How a paid card reads in the log. Anything that lands in the payee's bank (money, action and rent cards, houses
// and hotels) shows only its value, so the log never names an action card someone gave up; a property shows its
// name and value. Call it before the card moves.
const cardWorth = (payer: Player, id: number) => payer.props.some(x => x.id === id)
  ? `${CARDS[id].name} ${money(CARDS[id].value)}` : money(CARDS[id].value);

function pay(g: Game, me: Player, rawIds: unknown) {
  const p = g.pending ?? fail('Nothing to pay');
  // Paying while you could still Just Say No means you've accepted the charge.
  const accepting = p.stages[me.id] === 'respond' && p.amount > 0;
  if (p.stages[me.id] !== 'pay' && !accepting) fail('Not your turn to pay');
  const ids = [...new Set<number>((Array.isArray(rawIds) ? rawIds : []).map(Number))];
  const avail = new Set(payables(me));
  for (const id of ids) if (!avail.has(id)) fail('You can only pay with your bank and properties');
  const sum = total(ids);
  if (sum < p.amount) fail(`You need to pay at least ${money(p.amount)}`);
  if (ids.length && sum - Math.min(...ids.map(id => CARDS[id].value)) >= p.amount) fail(`That's more than you need — ${money(p.amount)} is covered without every card`);
  const actor = getPlayer(g, p.from);
  if (accepting) {
    record(g, { t: 'accept', seat: seat(g, me), against: seat(g, actor) });
    resolve(g, me.id);
  }
  const worths = ids.map(id => cardWorth(me, id));
  for (const id of ids) giveTo(me, actor, id);
  record(g, { t: 'pay', from: seat(g, me), to: seat(g, actor), cards: ids });
  log(g, `${mk(g, me)} 💷 → ${mk(g, actor)} ${money(sum)} (${worths.join(', ')})`);
  done(g, me.id);
  advance(g);
}

// Games saved before targets were handled in parallel had one shared `stage` for targets[0].
// Games saved before the history existed get an empty one that starts at the current turn.
export function migrate(g: Game) {
  if (g.phase !== 'lobby' && !g.history) {
    g.history = [];
    g.historyFrom = g.turnCount ?? 0;
  }
  const p = g.pending as (Pending & { stage?: Stage }) | null;
  if (!p || p.stages) return;
  p.stages = Object.fromEntries(p.targets.map((id, i) => [id, i === 0 ? p.stage! : 'respond']));
  delete p.stage;
  advance(g);
}

function checkWin(g: Game) {
  if (g.phase !== 'playing') return;
  const w = g.players.find(p => completeColors(p).length >= 3);
  if (!w) return;
  g.winner = w.id;
  g.phase = 'finished';
  g.pending = null;
  record(g, { t: 'win', seat: seat(g, w) });
  log(g, `🏆 ${mk(g, w)} ${w.name} wins with 3 complete sets!`);
}

export function handle(g: Game, pid: string, msg: any) {
  const me = getPlayer(g, pid);
  switch (msg?.type) {
    case 'start':
      if (pid !== g.hostId) fail('Only the host can start the game');
      if (g.phase === 'playing') fail('Already playing');
      if (g.players.length < 2) fail('You need at least 2 players');
      start(g);
      break;
    case 'play': play(g, me, msg); break;
    case 'moveWild': moveWild(g, me, msg); break;
    case 'endTurn': endTurn(g, me, msg); break;
    case 'respond': respond(g, me, !!msg.accept, msg.target); break;
    case 'pay': pay(g, me, msg.cardIds); break;
    default: fail('Unknown action');
  }
  checkWin(g);
}

// The history as one seat saw it: other players' draws show only how many cards they drew.
export function historyFor(g: Game, pid: string): HistoryEvent[] {
  const mine = g.players.findIndex(p => p.id === pid);
  return (g.history ?? []).map(e => e.t === 'draw' && e.seat !== mine && e.cards ? { t: 'draw', seat: e.seat, n: e.n } : e);
}

// What one player is allowed to see. Bots get the whole history; the phones pass `history: false`, since they
// show `log` and the history would make every state message several times bigger (an empty list is sent instead).
export function view(g: Game, pid: string, online: Set<string>, opts: { history?: boolean } = {}) {
  const me = g.players.find(p => p.id === pid);
  return {
    phase: g.phase,
    hostId: g.hostId,
    me: pid,
    turn: g.phase === 'lobby' ? null : current(g)?.id ?? null,
    playsLeft: g.playsLeft,
    deckCount: g.deck.length,
    discardTop: g.discard.at(-1) ?? null,
    discard: g.discard,
    discardBy: g.discardBy ?? null,
    turnCount: g.turnCount ?? 0,
    players: g.players.map(p => ({
      id: p.id, name: p.name, online: online.has(p.id) || !!p.bot, bot: p.bot === true ? 'hard' : p.bot ?? null,
      handCount: p.hand.length, bank: p.bank, props: p.props, buildings: p.buildings,
    })),
    hand: me?.hand ?? [],
    pending: g.pending,
    log: g.log.slice(-40),
    logTotal: g.logTotal ?? g.log.length,
    undo: g.undo ?? null,
    winner: g.winner,
    historyVersion: HISTORY_VERSION,
    historyFrom: g.historyFrom ?? null,
    history: opts.history === false ? [] : historyFor(g, pid),
  };
}

export type View = ReturnType<typeof view>;
