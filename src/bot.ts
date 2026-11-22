import { CARDS, SETS } from './cards';
import {
  HAND_LIMIT, completeColors, countColor, isComplete, payables, rentable, shuffle,
  type Game, type Pending, type Player, type View,
} from './game';

export type Move = { type: string; [key: string]: unknown };
export type Rng = () => number;

// Small, fast, seedable PRNG (mulberry32).
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- whose decision is it, and what can they do ----------

// Players who must act before the game can move on.
export function waitingOn(g: Game): string[] {
  if (g.phase !== 'playing') return [];
  const p = g.pending;
  if (!p) return [g.players[g.turn].id];
  const ids = p.targets.filter(t => p.stages[t] !== 'counter');
  if (p.targets.some(t => p.stages[t] === 'counter')) ids.push(p.from);
  return [...new Set(ids)];
}

// Cards that are interchangeable for a decision share a signature, so we don't list duplicate moves.
function sig(p: Player, id: number): string {
  const c = CARDS[id];
  const where = p.bank.includes(id) ? 'bank' : p.props.find(x => x.id === id)?.color ?? 'other';
  return `${where}|${c.kind}|${c.name}|${c.value}|${c.colors?.join() ?? ''}`;
}

function* combos<T>(items: T[], k: number, from = 0): Generator<T[]> {
  if (k === 0) { yield []; return; }
  for (let i = from; i <= items.length - k; i++) {
    for (const rest of combos(items, k - 1, i + 1)) yield [items[i], ...rest];
  }
}

function distinct(p: Player, sets: Iterable<number[]>, cap: number): number[][] {
  const out = new Map<string, number[]>();
  for (const ids of sets) {
    const key = ids.map(id => sig(p, id)).sort().join('/');
    if (!out.has(key)) out.set(key, ids);
    if (out.size >= cap) break;
  }
  return [...out.values()];
}

// Every minimal way to pay at least `amount` (dropping any card would leave it short).
export function payOptions(p: Player, amount: number, cap = 200): number[][] {
  const groups = new Map<string, number[]>();
  for (const id of payables(p)) {
    const k = sig(p, id);
    groups.set(k, [...(groups.get(k) ?? []), id]);
  }
  const list = [...groups.values()].sort((a, b) => CARDS[b[0]].value - CARDS[a[0]].value);
  const out: number[][] = [];
  // Cards are added largest-first, so stopping as soon as we reach `amount` keeps every option minimal.
  const walk = (gi: number, taken: number, chosen: number[], sum: number) => {
    if (out.length >= cap) return;
    if (sum >= amount) { out.push(chosen); return; }
    if (gi >= list.length) return;
    if (taken < list[gi].length) walk(gi, taken + 1, [...chosen, list[gi][taken]], sum + CARDS[list[gi][taken]].value);
    walk(gi + 1, 0, chosen, sum);
  };
  walk(0, 0, [], 0);
  // An option that hands over the same table cards as another but more bank money is never better
  // (paying £2M with £4M while holding £3M), so keep only the cheapest bank part for each set of table cards.
  const cheapest = new Map<string, { ids: number[]; bank: number }>();
  for (const ids of out) {
    const key = ids.filter(id => !p.bank.includes(id)).map(id => sig(p, id)).sort().join('/');
    const bank = ids.filter(id => p.bank.includes(id)).reduce((t, id) => t + CARDS[id].value, 0);
    const cur = cheapest.get(key);
    if (!cur || bank < cur.bank) cheapest.set(key, { ids, bank });
  }
  return out.filter(ids => {
    const key = ids.filter(id => !p.bank.includes(id)).map(id => sig(p, id)).sort().join('/');
    const bank = ids.filter(id => p.bank.includes(id)).reduce((t, id) => t + CARDS[id].value, 0);
    return bank === cheapest.get(key)!.bank;
  });
}

function pendingMoves(g: Game, me: Player, p: Pending): Move[] {
  const stage = p.stages[me.id];
  if (stage === 'respond') return [{ type: 'respond', accept: true }, { type: 'respond', accept: false }];
  if (stage === 'pay') return payOptions(me, p.amount).map(cardIds => ({ type: 'pay', cardIds }));
  if (p.from === me.id) {
    return p.targets.filter(t => p.stages[t] === 'counter').flatMap(target => [
      { type: 'respond', accept: true, target },
      { type: 'respond', accept: false, target },
    ]);
  }
  return [];
}

export function legalMoves(g: Game, pid: string): Move[] {
  if (g.phase !== 'playing') return [];
  const me = g.players.find(p => p.id === pid);
  if (!me) return [];
  if (g.pending) return pendingMoves(g, me, g.pending);
  if (g.players[g.turn].id !== pid) return [];

  const moves: Move[] = [];
  const opps = g.players.filter(o => o.id !== pid);
  const seen = new Set<string>();

  if (g.playsLeft > 0) for (const id of me.hand) {
    const c = CARDS[id];
    const key = sig(me, id);
    if (seen.has(key)) continue;
    seen.add(key);
    const play = (extra: Record<string, unknown> = {}) => moves.push({ type: 'play', cardId: id, ...extra });

    if (c.kind === 'money' || c.kind === 'property') { play(); continue; }
    if (c.kind === 'wild') { for (const color of c.colors!) play({ color }); continue; }
    play({ as: 'bank' });

    if (c.kind === 'rent') {
      const doubles = me.hand.filter(d => CARDS[d].action === 'doublerent');
      for (const color of c.colors!) {
        if (!rentable(me, color)) continue;
        for (let n = 0; n <= Math.min(doubles.length, g.playsLeft - 1); n++) {
          const extra = { color, doubles: doubles.slice(0, n) };
          if (c.any) for (const o of opps) play({ ...extra, target: o.id });
          else play(extra);
        }
      }
      continue;
    }

    const stealable = (o: Player) => o.props.filter(pc => !isComplete(o, pc.color));
    switch (c.action) {
      case 'passgo': case 'birthday': play(); break;
      case 'house': case 'hotel':
        for (const color of completeColors(me)) {
          const b = me.buildings[color];
          if (!SETS[color].buildable) continue;
          if (c.action === 'house' ? b?.house == null : b?.house != null && b.hotel == null) play({ color });
        }
        break;
      case 'debtcollector': for (const o of opps) play({ target: o.id }); break;
      case 'slydeal':
        for (const o of opps) for (const pc of stealable(o)) play({ target: o.id, takeId: pc.id });
        break;
      case 'forceddeal':
        for (const o of opps) for (const pc of stealable(o)) for (const mine of me.props) {
          play({ target: o.id, takeId: pc.id, giveId: mine.id });
        }
        break;
      case 'dealbreaker':
        for (const o of opps) for (const color of completeColors(o)) play({ target: o.id, color });
        break;
    }
  }

  for (const pc of me.props) {
    const c = CARDS[pc.id];
    if (c.kind !== 'wild') continue;
    for (const color of c.colors!) if (color !== pc.color) moves.push({ type: 'moveWild', cardId: pc.id, color });
  }

  const excess = me.hand.length - HAND_LIMIT;
  if (excess > 0) for (const discards of distinct(me, combos(me.hand, excess), 100)) moves.push({ type: 'endTurn', discards });
  else moves.push({ type: 'endTurn' });
  return moves;
}

// ---------- seeing only what a player could see ----------

export function cloneGame(g: Game): Game {
  return {
    ...g,
    players: g.players.map(p => ({
      ...p, hand: [...p.hand], bank: [...p.bank], props: p.props.map(x => ({ ...x })),
      buildings: Object.fromEntries(Object.entries(p.buildings).map(([c, b]) => [c, { ...b }])),
    })),
    deck: [...g.deck],
    discard: [...g.discard],
    discardBy: undefined,
    history: undefined,  // simulations don't record (and must never write into a real game's history)
    pending: g.pending && { ...g.pending, targets: [...g.pending.targets], stages: { ...g.pending.stages } },
    log: [],
  };
}

// A full game consistent with one player's view: hidden hands and the deck are filled with a random
// guess from the cards that player hasn't seen, so a bot can simulate moves without cheating.
export function determinize(v: View, rng: Rng): Game {
  const seen = new Set<number>(v.hand);
  for (const p of v.players) {
    for (const id of p.bank) seen.add(id);
    for (const pc of p.props) seen.add(pc.id);
    for (const b of Object.values(p.buildings)) {
      if (b?.house != null) seen.add(b.house);
      if (b?.hotel != null) seen.add(b.hotel);
    }
  }
  const discard = v.discard ? [...v.discard] : v.discardTop != null ? [v.discardTop] : [];
  for (const id of discard) seen.add(id);
  const unseen = shuffle(CARDS.map(c => c.id).filter(id => !seen.has(id)), rng);
  const players: Player[] = v.players.map(p => ({
    id: p.id, token: '', name: p.name, bot: p.bot ?? undefined,
    hand: p.id === v.me ? [...v.hand] : unseen.splice(0, p.handCount),
    bank: [...p.bank],
    props: p.props.map(x => ({ ...x })),
    buildings: Object.fromEntries(Object.entries(p.buildings).map(([c, b]) => [c, { ...b }])),
  }));
  const deck = unseen.splice(0, v.deckCount);
  // Only reachable with an old view lacking the full discard pile.
  discard.unshift(...unseen);
  return {
    phase: v.phase, hostId: v.hostId, players, deck, discard,
    turn: Math.max(0, v.players.findIndex(p => p.id === v.turn)),
    turnCount: v.turnCount,
    playsLeft: v.playsLeft,
    pending: v.pending && { ...v.pending, targets: [...v.pending.targets], stages: { ...v.pending.stages } },
    log: [], winner: v.winner,
  };
}

// ---------- bots ----------

export interface Bot {
  name: string;
  decide(v: View): Move;
}

// Picks uniformly among legal moves (never shuffles wilds). A baseline to beat.
export function randomBot(seed = 1, name = 'random'): Bot {
  const rng = seeded(seed);
  return {
    name,
    decide(v) {
      const g = determinize(v, rng);
      const moves = legalMoves(g, v.me).filter(m => m.type !== 'moveWild');
      return moves[Math.floor(rng() * moves.length)];
    },
  };
}
