// A readable rule-based bot. It scores every legal move with a few plain rules and plays the best one.
// Read it top to bottom, then change the numbers or add a rule: that is how most bots start.
import { CARDS, SETS } from '../src/cards';
import { determinize, legalMoves, seeded } from '../src/bot';
import { countColor, total, type Game, type Player } from '../src/game';
import type { CreateBot, Move } from '../src/types';

// How much a move is worth. Higher is better. Moves that aren't mentioned score the default of 1.
function score(g: Game, me: Player, m: Move): number {
  // Answering an action aimed at us. Say no only if we actually hold a Just Say No.
  if (m.type === 'respond') {
    const hasJsn = me.hand.some(id => CARDS[id].action === 'justsayno');
    return (m.accept ? 1 : 0) === (hasJsn ? 0 : 1) ? 10 : 0;
  }
  // Paying: give up as little value as possible, and keep properties (they win the game).
  if (m.type === 'pay') {
    const ids = m.cardIds as number[];
    const props = ids.filter(id => me.props.some(p => p.id === id)).length;
    return 100 - total(ids) - props * 5;
  }
  if (m.type === 'endTurn') {
    // When we must discard, throw away the least valuable cards.
    const discards = (m.discards as number[] | undefined) ?? [];
    return 1 - total(discards) * 0.1;
  }
  if (m.type === 'moveWild') return 0.5;

  const card = CARDS[m.cardId as number];
  if (m.as === 'bank') return card.kind === 'money' ? 2 + card.value * 0.3 : 0.8;   // action cards are better played than banked
  if (card.kind === 'money') return 2 + card.value * 0.3;

  if (card.kind === 'property' || card.kind === 'wild') {
    const color = (m.color as typeof card.color) ?? card.color!;
    const have = countColor(me, color), need = SETS[color].size;
    return 6 + (have + 1 === need ? 6 : have);        // completing a set is best; adding to a set is good
  }
  if (card.kind === 'rent') {
    // Rent is only worth playing when it collects something.
    const owed = SETS[m.color as keyof typeof SETS].rent[Math.min(countColor(me, m.color as never), SETS[m.color as keyof typeof SETS].size) - 1] ?? 0;
    return 3 + owed * ((m.doubles as number[]).length + 1);
  }
  switch (card.action) {
    case 'dealbreaker': return 14;                     // steals a complete set
    case 'passgo': return 7;                           // more cards, as early as possible
    case 'slydeal': return 8;
    case 'forceddeal': return 4;
    case 'debtcollector': return 5;
    case 'birthday': return 5;
    case 'house': case 'hotel': return 4;
    default: return 1;
  }
}

const createBot: CreateBot = seed => {
  const rng = seeded(seed);
  return {
    name: 'rules',
    decide(view) {
      const game = determinize(view, rng);
      const me = game.players.find(p => p.id === view.me)!;
      let best: Move | undefined, bestScore = -Infinity;
      for (const m of legalMoves(game, view.me)) {
        const s = score(game, me, m) + rng() * 0.01;     // tiny noise breaks ties; it comes from the seed, so it replays
        if (s > bestScore) { best = m; bestScore = s; }
      }
      return best!;
    },
  };
};
export default createBot;
