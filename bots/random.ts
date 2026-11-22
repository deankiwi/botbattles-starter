// The smallest useful bot: pick a random legal move. A baseline to beat, and the shape every bot has.
import { determinize, legalMoves, seeded } from '../src/bot';
import type { CreateBot } from '../src/types';

const createBot: CreateBot = seed => {
  const rng = seeded(seed);
  return {
    name: 'random-legal',
    decide(view) {
      // The view hides other players' hands. determinize() deals them a plausible hidden hand so the engine's
      // legalMoves() can list what you may do; your own hand and everything on the table are exactly as they are.
      const game = determinize(view, rng);
      const moves = legalMoves(game, view.me).filter(m => m.type !== 'moveWild');
      return moves[Math.floor(rng() * moves.length)];
    },
  };
};
export default createBot;
