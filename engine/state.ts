// The full game: one plain-JSON state, one `act` function, and a per-seat view that hides secrets.
import {
  Card, DEFAULT_RULES, K, MATCH, MAX_BID, MIN_BID, NO_TRUMP, Play, Q, Rules, SINGLE_VALUE, Seat, Suit,
  cardOf, fullDeck, nextSeat, pairTarget, partnerOf, pointsOf, shuffle, suitOf, teamOf, trickWinner,
} from './rules';

export type Phase = 'bid' | 'trump' | 'double' | 'redouble' | 'single' | 'play' | 'handEnd' | 'matchEnd';
export type TrumpMode = 'suit' | 'joker' | 'seventh';

export type Action =
  | { t: 'bid'; n: number }
  | { t: 'pass' } // no bid, no double, no redouble, no single hand
  | { t: 'trump'; mode: TrumpMode; suit?: Suit }
  | { t: 'double' }
  | { t: 'single' }
  | { t: 'ask' } // ask to see the trump
  | { t: 'skip' } // end a hand whose score can no longer change
  | { t: 'play'; card: Card }
  | { t: 'next' };

export interface HandResult {
  kind: 'bid' | 'single';
  won: boolean; // from the bidding (or single) team's side
  team: 0 | 1;
  value: number;
  points: [number, number];
  target: number;
  full?: boolean; // the bidders took all eight tricks
}

export interface State {
  rules: Rules;
  scores: [number, number];
  handNo: number;
  dealer: Seat;
  phase: Phase;
  turn: Seat;
  hands: Card[][];
  /** Cards not dealt yet, only during the bidding. */
  stock: Card[];
  // Bidding
  passed: boolean[];
  bids: (number | null)[]; // last bid of each seat
  bid: number;
  bidder: Seat | null;
  // Trump
  mode: TrumpMode | null;
  trump: number | null;
  shown: boolean;
  aside: Card | null; // the seventh card, while it is out of play
  mustTrump: boolean; // the player to act has just asked for the trump
  target: number;
  stake: 1 | 2 | 4;
  doubler: Seat | null;
  // Single hand
  singleSaid: (boolean | null)[];
  single: Seat | null;
  // Play
  trick: Play[];
  lastTrick: { plays: Play[]; winner: Seat; points: number } | null;
  tricks: [number, number];
  points: [number, number];
  pair: Seat | null;
  history: Play[];
  /** Cards the whole table has seen in someone's hand (seventh card, declared pair). */
  known: { seat: Seat; card: Card }[];
  voids: boolean[][]; // voids[seat][suit]
  result: HandResult | null;
  winner: 0 | 1 | null;
}

export interface View extends Omit<State, 'hands' | 'stock' | 'aside' | 'singleSaid'> {
  seat: Seat;
  hand: Card[];
  counts: number[];
  /** The seventh card if this seat may see it. */
  aside: Card | null;
  asideOut: boolean;
  saidSingle: boolean;
  legal: Card[];
  canAsk: boolean;
  canSkip: boolean;
}

export class IllegalAction extends Error {}
const no = (why: string): never => {
  throw new IllegalAction(why);
};

export function newMatch(rules: Partial<Rules>, rand: () => number, dealer: Seat = 0): State {
  const s = {
    rules: { ...DEFAULT_RULES, ...rules },
    scores: [0, 0],
    handNo: 0,
    dealer,
    winner: null,
  } as unknown as State;
  return deal(s, rand);
}

function deal(s: State, rand: () => number): State {
  const deck = shuffle(fullDeck(), rand);
  const first = nextSeat(s.dealer);
  Object.assign(s, {
    handNo: s.handNo + 1,
    phase: 'bid',
    turn: first,
    hands: [0, 1, 2, 3].map((i) => deck.slice(i * 4, i * 4 + 4)),
    stock: deck.slice(16),
    passed: [false, false, false, false],
    bids: [null, null, null, null],
    bid: 0,
    bidder: null,
    mode: null,
    trump: null,
    shown: false,
    aside: null,
    mustTrump: false,
    target: 0,
    stake: 1,
    doubler: null,
    singleSaid: [null, null, null, null],
    single: null,
    trick: [],
    lastTrick: null,
    tricks: [0, 0],
    points: [0, 0],
    pair: null,
    history: [],
    known: [],
    voids: [0, 1, 2, 3].map(() => [false, false, false, false]),
    result: null,
  } satisfies Partial<State>);
  return s;
}

/** Seats that may act right now. Skipping a decided hand is separate: see `settled`. */
export function actors(s: State): Seat[] {
  if (s.phase === 'handEnd' || s.phase === 'matchEnd') return [];
  if (s.phase === 'single') return ([0, 1, 2, 3] as Seat[]).filter((i) => s.singleSaid[i] === null);
  return [s.turn];
}

/**
 * The lowest bid a seat may make. Bidding is one against one: the player who comes later in the deal
 * may match the bid and then holds it, and the earlier one has to go higher.
 */
export function minBid(s: Pick<State, 'bid' | 'bidder' | 'dealer'>, seat: Seat): number {
  if (s.bidder === null) return MIN_BID;
  const place = (x: number): number => (x - s.dealer + 3) & 3;
  return place(seat) > place(s.bidder) ? s.bid : s.bid + 1;
}

export function legalCards(s: State, seat: Seat): Card[] {
  if (s.phase !== 'play' || s.turn !== seat) return [];
  const hand = s.hands[seat];
  if (!s.trick.length) return hand.slice();
  const led = suitOf(s.trick[0].card);
  const follow = hand.filter((c) => suitOf(c) === led);
  if (follow.length) return follow;
  if (s.mustTrump) {
    const trumps = hand.filter((c) => suitOf(c) === s.trump);
    if (trumps.length) return trumps;
  }
  return hand.slice();
}

export function canAsk(s: State, seat: Seat): boolean {
  return (
    s.phase === 'play' && s.turn === seat && !s.shown && s.single === null && s.trick.length > 0 &&
    !s.hands[seat].some((c) => suitOf(c) === suitOf(s.trick[0].card))
  );
}

/**
 * Whether the bidders are sure to win (true) or lose (false) this hand, or null while it is open.
 * It uses only what the whole table knows, so offering a skip never gives away a hidden trump or pair.
 */
export function settled(s: State): boolean | null {
  // A hand whose trump is never opened is cancelled, so nothing is sure before that.
  if (s.phase !== 'play' || s.single !== null || !s.shown) return null;
  const us = teamOf(s.bidder!);
  const got = s.points[us];
  const theirs = s.points[us ? 0 : 1];
  const left = (s.rules.lastTrick ? 29 : 28) - got - theirs;
  // Can a pair still move the target? Once trump is shown, a team with points would have declared it.
  const gone = (r: number): boolean => s.history.some((p) => p.card === cardOf(s.trump!, r));
  const alive = s.rules.pair && s.pair === null && !(s.shown && (s.trump === NO_TRUMP || gone(K) || gone(Q)));
  const low = alive && (!s.shown || !got) ? pairTarget(s.target, true) : s.target;
  const high = alive && (!s.shown || !theirs) ? pairTarget(s.target, false) : s.target;
  if (got + left < low) return false;
  // Until the defenders take a trick, a full hand is still on.
  return got >= high && s.tricks[us ? 0 : 1] > 0 ? true : null;
}

/** A pair counts by itself: when trump is shown, or as soon after that as its team has a point. */
function settlePair(s: State): void {
  if (!s.rules.pair || !s.shown || s.pair !== null || s.single !== null || s.trump === null || s.trump === NO_TRUMP) return;
  const k = cardOf(s.trump, K);
  const q = cardOf(s.trump, Q);
  const seat = s.hands.findIndex((h) => h.includes(k) && h.includes(q));
  if (seat < 0 || s.points[teamOf(seat)] < 1) return;
  s.pair = seat as Seat;
  s.target = pairTarget(s.target, teamOf(seat) === teamOf(s.bidder!));
  s.known = s.known.filter((x) => x.card !== k && x.card !== q);
  s.known.push({ seat: s.pair, card: k }, { seat: s.pair, card: q });
}

/** Apply one action. Throws IllegalAction and leaves `s` unchanged when it is not allowed. */
export function act(s: State, seat: Seat, a: Action, rand: () => number): State {
  if (a.t === 'next') {
    if (s.phase !== 'handEnd') no('The hand is not over.');
    s.dealer = nextSeat(s.dealer);
    return deal(s, rand);
  }
  if (a.t === 'skip') {
    const won = settled(s);
    if (won === null) return no('This hand is not decided yet.');
    s.trick = [];
    return endHand(s, won);
  }
  if (!actors(s).includes(seat)) no('It is not your turn.');

  switch (s.phase) {
    case 'bid':
      return bidStep(s, seat, a, rand);
    case 'trump':
      return trumpStep(s, a, rand);
    case 'double':
    case 'redouble':
      return doubleStep(s, seat, a, rand);
    case 'single':
      return singleStep(s, seat, a);
    case 'play':
      return playStep(s, seat, a, rand);
  }
  return no('Nothing to do now.');
}

/** The hand does not count: the next player deals a new one and bidding starts again. */
function redeal(s: State, rand: () => number): State {
  s.dealer = nextSeat(s.dealer);
  s.handNo--;
  return deal(s, rand);
}

/** A seventh card needs at least two more of its suit in the bidder's other seven cards. */
export const backsSeventh = (others: Card[], seventh: Card): boolean =>
  others.filter((c) => suitOf(c) === suitOf(seventh)).length > 1;

function bidStep(s: State, seat: Seat, a: Action, rand: () => number): State {
  if (a.t === 'bid') {
    if (!Number.isInteger(a.n) || a.n < minBid(s, seat) || a.n > MAX_BID) no('That bid is too low or too high.');
    s.bid = a.n;
    s.bidder = seat;
    s.bids[seat] = a.n;
  } else if (a.t === 'pass') {
    s.passed[seat] = true;
  } else no('Bid or pass.');

  const live = ([0, 1, 2, 3] as Seat[]).filter((i) => !s.passed[i]);
  if (!live.length) {
    return redeal(s, rand); // everyone passed
  }
  // The holder of the bid faces one player at a time, in deal order, until one of the two passes.
  const next = [1, 2, 3, 4].map((i) => ((s.dealer + i) & 3) as Seat)
    .find((i) => !s.passed[i] && i !== s.bidder && minBid(s, i) <= MAX_BID);
  if (next === undefined) {
    s.phase = 'trump';
    s.turn = s.bidder!;
    s.target = s.bid;
  } else s.turn = next;
  return s;
}

function trumpStep(s: State, a: Action, rand: () => number): State {
  if (a.t !== 'trump') return no('Choose the trump.');
  if (a.mode === 'suit') {
    if (!Number.isInteger(a.suit) || a.suit! < 0 || a.suit! > 3) no('Choose a suit.');
    s.trump = a.suit!;
  } else if (a.mode === 'joker') {
    if (!s.rules.joker) no('Joker trump is off.');
    s.trump = NO_TRUMP;
  } else if (a.mode === 'seventh') {
    if (!s.rules.seventh) no('Seventh-card trump is off.');
  } else no('Choose the trump.');
  s.mode = a.mode;
  if (s.rules.double) {
    s.phase = 'double';
    s.turn = nextSeat(s.bidder!);
    return s;
  }
  return dealRest(s, rand);
}

function doubleStep(s: State, seat: Seat, a: Action, rand: () => number): State {
  if (a.t !== 'double' && a.t !== 'pass') return no('Double or pass.');
  const lastAsked = s.phase === 'double' ? partnerOf(nextSeat(s.bidder!)) : partnerOf(s.bidder!);
  if (a.t === 'double') {
    if (s.phase === 'redouble') {
      s.stake = 4;
      return dealRest(s, rand);
    }
    s.stake = 2;
    s.doubler = seat;
    s.phase = 'redouble';
    s.turn = s.bidder!;
    return s;
  }
  if (seat === lastAsked) return dealRest(s, rand);
  s.turn = partnerOf(seat);
  return s;
}

function dealRest(s: State, rand: () => number): State {
  for (let i = 0; i < 4; i++) s.hands[i].push(...s.stock.slice(i * 4, i * 4 + 4));
  s.stock = [];
  if (s.mode === 'seventh') {
    // The third card of the second deal is the bidder's seventh card.
    s.aside = s.hands[s.bidder!].splice(6, 1)[0];
    if (!backsSeventh(s.hands[s.bidder!], s.aside)) return redeal(s, rand);
    s.trump = suitOf(s.aside);
  }
  if (s.rules.single) {
    s.phase = 'single';
    s.turn = nextSeat(s.dealer);
    return s;
  }
  return startPlay(s);
}

function singleStep(s: State, seat: Seat, a: Action): State {
  if (a.t !== 'single' && a.t !== 'pass') return no('Say yes or no to a single hand.');
  s.singleSaid[seat] = a.t === 'single';
  if (s.singleSaid.some((x) => x === null)) return s;
  // If two players want it, the one who sits earlier in playing order gets it.
  let q = nextSeat(s.dealer);
  for (let i = 0; i < 4; i++, q = nextSeat(q)) {
    if (s.singleSaid[q]) {
      s.single = q;
      if (s.aside !== null) {
        s.hands[s.bidder!].push(s.aside);
        s.aside = null;
      }
      s.trump = NO_TRUMP;
      s.shown = true;
      s.stake = 1;
      break;
    }
  }
  return startPlay(s);
}

function startPlay(s: State): State {
  s.phase = 'play';
  s.turn = s.single ?? nextSeat(s.dealer);
  autoShow(s);
  return s;
}

function show(s: State): void {
  s.shown = true;
  if (s.aside !== null) {
    s.hands[s.bidder!].push(s.aside);
    s.known.push({ seat: s.bidder!, card: s.aside });
    s.aside = null;
  }
  settlePair(s);
}

/** If the seventh card is the bidder's only card left, it has to come up. */
function autoShow(s: State): void {
  if (s.phase === 'play' && s.aside !== null && s.turn === s.bidder && !s.hands[s.turn].length) show(s);
}

function playStep(s: State, seat: Seat, a: Action, rand: () => number): State {
  if (a.t === 'ask') {
    if (!canAsk(s, seat)) no('You can only ask when you cannot follow suit.');
    s.voids[seat][suitOf(s.trick[0].card)] = true;
    show(s);
    s.mustTrump = true;
    return s;
  }
  if (a.t !== 'play') return no('Play a card.');
  if (!legalCards(s, seat).includes(a.card)) no('You cannot play that card.');

  s.hands[seat].splice(s.hands[seat].indexOf(a.card), 1);
  s.known = s.known.filter((k) => k.card !== a.card);
  const suit = suitOf(a.card);
  if (s.trick.length && suit !== suitOf(s.trick[0].card)) s.voids[seat][suitOf(s.trick[0].card)] = true;
  const p: Play = { seat, card: a.card, trump: s.shown && suit === s.trump };
  s.trick.push(p);
  s.history.push(p);
  s.mustTrump = false;

  if (s.trick.length < (s.single === null ? 4 : 3)) {
    s.turn = nextSeat(seat);
    if (s.single !== null && s.turn === partnerOf(s.single)) s.turn = nextSeat(s.turn);
    autoShow(s);
    return s;
  }
  return endTrick(s, rand);
}

function endTrick(s: State, rand: () => number): State {
  const w = trickWinner(s.trick);
  const team = teamOf(w);
  s.tricks[team]++;
  let pts = s.trick.reduce((n, p) => n + pointsOf(p.card), 0);
  const last = s.tricks[0] + s.tricks[1] === 8;
  if (last && s.rules.lastTrick && s.single === null) pts++;
  s.points[team] += pts;
  s.lastTrick = { plays: s.trick, winner: w, points: pts };
  s.trick = [];
  s.turn = w;

  if (s.single !== null) {
    if (w !== s.single) return endHand(s, false);
    return last ? endHand(s, true) : s;
  }
  if (last && !s.shown) return redeal(s, rand); // trump was never opened
  if (last) return endHand(s, s.points[teamOf(s.bidder!)] >= s.target);
  settlePair(s);
  autoShow(s);
  return s;
}

function endHand(s: State, won: boolean): State {
  const single = s.single !== null;
  const team = teamOf(single ? s.single! : s.bidder!);
  const full = !single && won && s.tricks[team] === 8;
  const value = single ? SINGLE_VALUE : s.stake + (full ? 1 : 0);
  s.shown = true;
  s.result = { kind: single ? 'single' : 'bid', won, team, value, points: [...s.points], target: s.target, ...(full && { full }) };
  s.scores[team] += won ? value : -value;
  if (s.scores[team] >= MATCH) s.winner = team;
  else if (s.scores[team] <= -MATCH) s.winner = team ? 0 : 1;
  s.phase = s.winner === null ? 'handEnd' : 'matchEnd';
  return s;
}

/** What one seat is allowed to know. This is the only thing sent to a player or a bot. */
export function viewFor(s: State, seat: Seat): View {
  const { hands, stock: _stock, aside, singleSaid, ...open } = s;
  const mine = seat === s.bidder;
  const v: View = {
    ...open,
    seat,
    hand: hands[seat].slice(),
    counts: hands.map((h) => h.length),
    trump: s.shown || mine ? s.trump : null,
    // Everyone sees a card set aside. Nobody else learns whether it is a suit or a joker.
    mode: s.shown || mine || s.mode === 'seventh' ? s.mode : null,
    aside: mine ? aside : null,
    asideOut: aside !== null,
    saidSingle: singleSaid[seat] !== null,
    turn: s.turn,
    legal: legalCards(s, seat),
    canAsk: canAsk(s, seat),
    canSkip: settled(s) !== null,
  };
  return structuredClone(v);
}
