// The types a bot works with. Give this file and docs/bot-protocol.md to your AI assistant.
//
// `View` is what `decide` receives; `Move` is what it returns; `HistoryEvent` is one entry of `view.history`.
// The engine (game.ts, cards.ts) is the source of truth: these are re-exported from it, with the Move shapes
// written out so they are easy to read.
import type { Color } from './cards';
import type { Move } from './bot';
import type { View } from './game';
export type { View, HistoryEvent, Game, Player, PropCard, Buildings, Pending, PendingType, Stage } from './game';
export type { Bot, Move, Rng } from './bot';
export type { Card, Color } from './cards';
export { CARDS, SETS, COLORS } from './cards';
export { legalMoves, determinize, seeded } from './bot';

/** What your bundle's default export must be: called fresh for every decision. */
export type CreateBot = (seed: number) => { name: string; decide(view: View): Move | Promise<Move> };

/**
 * The shapes of a Move, written out for reading. The engine's own `Move` (re-exported above) is the looser
 * `{ type: string; [key: string]: unknown }`, so bots can build moves without fighting the union.
 * Card ids index `CARDS`. `as: 'bank'` banks any money, rent or action card.
 */
export type MoveShape =
  | { type: 'play'; cardId: number; as?: 'bank' }                                   // money, property, Pass Go, It's My Birthday
  | { type: 'play'; cardId: number; color: Color }                                  // a wild (as that colour), a House or Hotel
  | { type: 'play'; cardId: number; color: Color; doubles: number[]; target?: string } // rent; target only for Wild Rent
  | { type: 'play'; cardId: number; target: string }                                // Debt Collector
  | { type: 'play'; cardId: number; target: string; takeId: number }                // Sly Deal
  | { type: 'play'; cardId: number; target: string; takeId: number; giveId: number } // Forced Deal
  | { type: 'play'; cardId: number; target: string; color: Color }                  // Deal Breaker
  | { type: 'moveWild'; cardId: number; color: Color }                              // free, your turn only
  | { type: 'endTurn'; discards?: number[] }                                        // over 7 cards: discard exactly the excess
  | { type: 'respond'; accept: boolean; target?: string }                           // accept:false plays Just Say No
  | { type: 'pay'; cardIds: number[] };                                             // at least the amount owed, no card you don't need
