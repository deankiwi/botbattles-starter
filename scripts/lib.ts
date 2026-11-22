// Shared by `npm run play` and `npm run validate`: loading bots and playing games on the real engine.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { legalMoves, seeded, waitingOn, type Move } from '../src/bot';
import { GameError, handle, join, newGame, setRandom, view, type Game, type View } from '../src/game';
import type { CreateBot } from '../src/types';

export const MAX_TURNS = 300;          // a game that goes past this many turns is stopped with no winner
export const DECISION_LIMIT_MS = 2000; // production replaces a slower decision with a fallback move

// Same as production: 32-bit FNV-1a of "<gameId>:<seat>:<n>", so a decision can be replayed exactly.
export function decisionSeed(gameId: string, seat: number, n: number): number {
  let h = 0x811c9dc5;
  for (const ch of `${gameId}:${seat}:${n}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** Loads a bot from a .ts or .js file whose default export is `createBot(seed)`. */
export async function loadBot(file: string): Promise<{ name: string; create: CreateBot }> {
  const path = resolve(file);
  if (!existsSync(path)) throw new Error(`No such file: ${file}`);
  const mod = await import(pathToFileURL(path).href);
  const create = mod.default ?? mod.createBot;
  if (typeof create !== 'function') throw new Error(`${file} has no default export createBot(seed)`);
  return { name: file.replace(/^.*\//, '').replace(/\.[jt]s$/, ''), create };
}

/** Asks one bot for one decision. Returns the move, or throws. */
export type Decider = (view: View, seed: number) => Promise<Move> | Move;

export interface SeatStats { decisions: number; ms: number; maxMs: number; fallbacks: number; problems: string[] }
export interface GameResult { winner: number | null; turns: number; seats: SeatStats[]; ranOver: boolean }

// Is `move` something this player may do now? The engine, run on a copy, is the judge.
export function checkMove(g: Game, pid: string, move: unknown): string | null {
  if (!move || typeof move !== 'object' || Array.isArray(move)) return 'move is not an object';
  try { handle(structuredClone(g), pid, move); } catch (e) { return `illegal move: ${e instanceof GameError ? e.message : String(e)}`; }
  return null;
}

/**
 * Plays one game. `deciders[i]` plays seat i. A throw, an illegal move or a decision over the time limit is
 * replaced by a random legal move (production uses the built-in Medium bot) and counted as a fallback.
 */
export async function playGame(deciders: Decider[], seed: number): Promise<GameResult> {
  setRandom(seeded(seed));
  const g = newGame();
  deciders.forEach((_, i) => join(g, `P${i + 1}`, `seat-${i}`));
  handle(g, g.hostId!, { type: 'start' });
  const ids = g.players.map(p => p.id);
  const seats: SeatStats[] = deciders.map(() => ({ decisions: 0, ms: 0, maxMs: 0, fallbacks: 0, problems: [] }));
  const fallbackRng = seeded(seed ^ 0x9e3779b9);
  let n = 0;
  while (g.phase === 'playing' && (g.turnCount ?? 0) <= MAX_TURNS) {
    const pid = waitingOn(g)[0];
    const seat = ids.indexOf(pid), st = seats[seat];
    const v = view(g, pid, new Set());
    const t0 = performance.now();
    let move: unknown, problem: string | null = null;
    try { move = await deciders[seat](JSON.parse(JSON.stringify(v)), decisionSeed(`game-${seed}`, seat, ++n)); }
    catch (e) { problem = `threw: ${String((e as Error)?.message ?? e).split('\n')[0].slice(0, 200)}`; }
    const ms = performance.now() - t0;
    st.decisions++; st.ms += ms; st.maxMs = Math.max(st.maxMs, ms);
    if (!problem && ms > DECISION_LIMIT_MS) problem = `took ${Math.round(ms)} ms (limit ${DECISION_LIMIT_MS})`;
    if (!problem) problem = checkMove(g, pid, move);
    if (problem) {
      st.fallbacks++;
      if (st.problems.length < 5) st.problems.push(`turn ${g.turnCount}: ${problem}`);
      const legal = legalMoves(g, pid).filter(m => m.type !== 'moveWild');
      move = legal[Math.floor(fallbackRng() * legal.length)];
    }
    handle(g, pid, move);
  }
  const w = g.winner ? ids.indexOf(g.winner) : -1;
  return { winner: w >= 0 ? w : null, turns: g.turnCount ?? 0, seats, ranOver: g.phase === 'playing' };
}

export const flag = (args: string[], name: string, def: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
export const positional = (args: string[]): string[] => {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) { if (args[i].startsWith('--')) i++; else out.push(args[i]); }
  return out;
};
