// A reference replay of a seat's history (docs/bot-protocol.md): rebuilds every bank, table and the discard
// pile, plus the seat's own hand and everyone's hand size, from the events alone. Used by the tests to check the
// history is complete; bot authors can copy it.
import { CARDS, type Color } from './cards';
import type { HistoryEvent } from './game';

export interface SeatState {
  handCount: number;
  bank: number[];
  props: { id: number; color: Color }[];
  buildings: Partial<Record<Color, { house?: number; hotel?: number }>>;
}
export interface Replayed { seats: SeatState[]; hand: number[]; discard: number[]; turn: number; turnCount: number; winner: number | null }

export function replay(history: HistoryEvent[], me: number): Replayed {
  const r: Replayed = { seats: [], hand: [], discard: [], turn: -1, turnCount: 0, winner: null };
  const fromHand = (seat: number, ids: number[], toDiscard: boolean) => {
    for (const id of ids) {
      r.seats[seat].handCount--;
      if (seat === me) {
        const i = r.hand.indexOf(id);
        if (i < 0) throw new Error(`replay: card ${id} not in my hand`);
        r.hand.splice(i, 1);
      }
      if (toDiscard) r.discard.push(id);
    }
  };
  // Where a card goes when it changes hands on the table: bank to bank, property to property (same colour),
  // building to the receiver's bank.
  const give = (from: number, to: number, id: number) => {
    const a = r.seats[from], b = r.seats[to];
    const bi = a.bank.indexOf(id);
    if (bi >= 0) { a.bank.splice(bi, 1); b.bank.push(id); return; }
    const pi = a.props.findIndex(x => x.id === id);
    if (pi >= 0) { b.props.push(...a.props.splice(pi, 1)); return; }
    for (const bl of Object.values(a.buildings)) {
      if (bl?.house === id) { delete bl.house; b.bank.push(id); return; }
      if (bl?.hotel === id) { delete bl.hotel; b.bank.push(id); return; }
    }
    throw new Error(`replay: card ${id} not on seat ${from}'s table`);
  };
  for (const e of history) {
    switch (e.t) {
      case 'start':
        r.seats = Array.from({ length: e.players }, () => ({ handCount: 0, bank: [], props: [], buildings: {} }));
        r.hand = []; r.discard = []; r.winner = null;
        break;
      case 'turn': r.turn = e.seat; r.turnCount = e.n; break;
      case 'draw':
        r.seats[e.seat].handCount += e.n;
        if (e.seat === me) r.hand.push(...e.cards!);
        break;
      case 'reshuffle': r.discard = []; break;
      case 'bank': fromHand(e.seat, [e.card], false); r.seats[e.seat].bank.push(e.card); break;
      case 'prop': fromHand(e.seat, [e.card], false); r.seats[e.seat].props.push({ id: e.card, color: e.color }); break;
      case 'move': r.seats[e.seat].props.find(x => x.id === e.card)!.color = e.to; break;
      case 'build': {
        fromHand(e.seat, [e.card], false);
        const b = (r.seats[e.seat].buildings[e.color] ??= {});
        b[CARDS[e.card].action === 'hotel' ? 'hotel' : 'house'] = e.card;
        break;
      }
      case 'rent': fromHand(e.seat, [e.card, ...e.doubles], true); break;
      case 'passgo': case 'debt': case 'birthday': case 'sly': case 'forced': case 'breaker': case 'jsn':
        fromHand(e.seat, [e.card], true);
        break;
      case 'take': give(e.from, e.to, e.card); break;
      case 'takeSet': {
        const a = r.seats[e.from], b = r.seats[e.to];
        for (const id of e.cards) b.props.push(...a.props.splice(a.props.findIndex(x => x.id === id), 1));
        delete a.buildings[e.color];
        const mine = (b.buildings[e.color] ??= {});
        if (e.house != null) mine.house = e.house;
        if (e.hotel != null) mine.hotel = e.hotel;
        b.bank.push(...(e.banked ?? []));
        break;
      }
      case 'pay': for (const id of e.cards) give(e.from, e.to, id); break;
      case 'discard': fromHand(e.seat, e.cards, true); break;
      case 'accept': case 'blocked': case 'end': break;
      case 'win': r.winner = e.seat; break;
      default: throw new Error(`replay: unknown event ${JSON.stringify(e)}`);
    }
  }
  return r;
}

// Buildings with nothing on them are left behind by the engine; drop them so tables compare equal.
export const tidy = (b: SeatState['buildings']) =>
  Object.fromEntries(Object.entries(b).filter(([, x]) => x && (x.house != null || x.hotel != null)).sort(([a], [c]) => a < c ? -1 : 1));
