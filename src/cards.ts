export type Color =
  | 'brown' | 'lightblue' | 'pink' | 'orange' | 'red'
  | 'yellow' | 'green' | 'darkblue' | 'station' | 'utility';

export const COLORS: Color[] = [
  'brown', 'lightblue', 'pink', 'orange', 'red',
  'yellow', 'green', 'darkblue', 'station', 'utility',
];

export interface SetInfo {
  name: string;
  size: number;
  rent: number[];
  hex: string;
  buildable: boolean;
}

export const SETS: Record<Color, SetInfo> = {
  brown:     { name: 'Brown',      size: 2, rent: [1, 2],       hex: '#8b5a2b', buildable: true },
  lightblue: { name: 'Light Blue', size: 3, rent: [1, 2, 3],    hex: '#7cc8ec', buildable: true },
  pink:      { name: 'Pink',       size: 3, rent: [1, 2, 4],    hex: '#d6409f', buildable: true },
  orange:    { name: 'Orange',     size: 3, rent: [1, 3, 5],    hex: '#f08c00', buildable: true },
  red:       { name: 'Red',        size: 3, rent: [2, 3, 6],    hex: '#e03131', buildable: true },
  yellow:    { name: 'Yellow',     size: 3, rent: [2, 4, 6],    hex: '#f2c300', buildable: true },
  green:     { name: 'Green',      size: 3, rent: [2, 4, 7],    hex: '#2f9e44', buildable: true },
  darkblue:  { name: 'Dark Blue',  size: 2, rent: [3, 8],       hex: '#1c3faa', buildable: true },
  station:   { name: 'Stations',   size: 4, rent: [1, 2, 3, 4], hex: '#2b2b2b', buildable: false },
  utility:   { name: 'Utilities',  size: 2, rent: [1, 2],       hex: '#8fa37a', buildable: false },
};

const STREETS: Record<Color, string[]> = {
  brown:     ['Fair Acres Gardens', 'Bridle Road'],
  lightblue: ['Masons Hill', 'Ringers Road', 'East Street'],
  pink:      ['Tweedy Road', 'Westmoreland Road', 'Hayes Lane'],
  orange:    ['Burnt Ash Lane', 'Plaistow Lane', 'Southborough Road'],
  red:       ['Widmore Road', 'London Road', 'College Road'],
  yellow:    ['Market Square', 'The Glades', 'Elmfield Road'],
  green:     ['High Street', 'Bickley Road', 'Sundridge Avenue'],
  darkblue:  ['Bickley Park Road', 'Winchester Road'],
  station:   ['Bromley South', 'Shortlands', 'Ravensbourne', 'Beckenham Junction'],
  utility:   ['Thames Water', 'Electric Co.'],
};

const PROPERTY_VALUE: Record<Color, number> = {
  brown: 1, lightblue: 1, pink: 2, orange: 2, red: 3,
  yellow: 3, green: 4, darkblue: 4, station: 2, utility: 2,
};

export type ActionType =
  | 'dealbreaker' | 'justsayno' | 'slydeal' | 'forceddeal' | 'debtcollector'
  | 'birthday' | 'passgo' | 'house' | 'hotel' | 'doublerent';

export interface Card {
  id: number;
  kind: 'money' | 'property' | 'wild' | 'rent' | 'action';
  name: string;
  value: number;
  color?: Color;      // property
  colors?: Color[];   // wild / rent
  any?: boolean;      // multicolour wild / wild rent
  action?: ActionType;
  text?: string;
}

const list: Omit<Card, 'id'>[] = [];
const add = (n: number, c: Omit<Card, 'id'>) => { for (let i = 0; i < n; i++) list.push({ ...c }); };

for (const [value, qty] of [[1, 6], [2, 5], [3, 3], [4, 3], [5, 2], [10, 1]]) {
  add(qty, { kind: 'money', name: `£${value}M`, value });
}

for (const color of COLORS) {
  for (const name of STREETS[color]) add(1, { kind: 'property', name, value: PROPERTY_VALUE[color], color });
}

const wilds: [Color[], number, number][] = [
  [['darkblue', 'green'], 4, 1],
  [['green', 'station'], 4, 1],
  [['utility', 'station'], 2, 1],
  [['lightblue', 'station'], 4, 1],
  [['lightblue', 'brown'], 1, 1],
  [['pink', 'orange'], 2, 2],
  [['red', 'yellow'], 3, 2],
];
for (const [colors, value, qty] of wilds) {
  add(qty, { kind: 'wild', name: 'Wild Property', value, colors, text: colors.map(c => SETS[c].name).join(' / ') });
}
add(2, { kind: 'wild', name: 'Rainbow Wild', value: 0, colors: COLORS, any: true, text: 'Any colour. No cash value.' });

const rents: Color[][] = [
  ['lightblue', 'brown'], ['pink', 'orange'], ['red', 'yellow'], ['darkblue', 'green'], ['station', 'utility'],
];
for (const colors of rents) {
  add(2, { kind: 'rent', name: 'Rent', value: 1, colors, text: `${colors.map(c => SETS[c].name).join(' / ')} — all players pay` });
}
add(3, { kind: 'rent', name: 'Wild Rent', value: 3, colors: COLORS, any: true, text: 'Any colour — one player pays' });

const actions: [ActionType, string, number, number, string][] = [
  ['dealbreaker', 'Deal Breaker', 5, 2, 'Steal a complete set'],
  ['justsayno', 'Just Say No!', 4, 3, 'Cancel an action against you'],
  ['slydeal', 'Sly Deal', 3, 3, 'Steal one property (not from a full set)'],
  ['forceddeal', 'Forced Deal', 3, 3, 'Swap a property with someone'],
  ['debtcollector', 'Debt Collector', 3, 3, 'One player pays you £5M'],
  ['birthday', "It's My Birthday", 2, 3, 'Everyone pays you £2M'],
  ['passgo', 'Pass Go', 1, 10, 'Draw 2 cards'],
  ['house', 'House', 3, 3, '+£3M rent on a full set'],
  ['hotel', 'Hotel', 4, 2, '+£4M rent on a set with a house'],
  ['doublerent', 'Double the Rent', 1, 2, 'Play with a rent card'],
];
for (const [action, name, value, qty, text] of actions) add(qty, { kind: 'action', name, value, action, text });

export const CARDS: Card[] = list.map((c, id) => ({ ...c, id }));
