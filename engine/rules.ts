// Card facts and small rule helpers for 29. No game state lives here.
//
// A card is a number from 0 to 31: suit * 8 + strength.
// Strength runs 7, 8, Q, K, 10, A, 9, J, so a bigger number always beats a smaller one in a suit.

export type Card = number;
export type Seat = 0 | 1 | 2 | 3;
export type Suit = 0 | 1 | 2 | 3;

export const SUITS = ['Spades', 'Hearts', 'Clubs', 'Diamonds'] as const;
export const RANKS = ['7', '8', 'Q', 'K', '10', 'A', '9', 'J'] as const;
export const POINTS = [0, 0, 0, 0, 1, 1, 2, 3] as const;
export const Q = 2;
export const K = 3;

/** Trump value for a joker hand or a single hand: no suit is trump. */
export const NO_TRUMP = 4;

export const MIN_BID = 16;
export const MAX_BID = 28;
export const MATCH = 6;
export const SINGLE_VALUE = 3;

export interface Rules {
  pair: boolean;
  double: boolean;
  seventh: boolean;
  single: boolean;
  joker: boolean;
  lastTrick: boolean;
}

export const DEFAULT_RULES: Rules = {
  pair: true,
  double: true,
  seventh: true,
  single: true,
  joker: true,
  lastTrick: false,
};

export const suitOf = (c: Card): number => c >> 3;
export const strengthOf = (c: Card): number => c & 7;
export const pointsOf = (c: Card): number => POINTS[c & 7];
export const cardOf = (suit: number, strength: number): Card => suit * 8 + strength;
export const nameOf = (c: Card): string => `${RANKS[c & 7]} of ${SUITS[c >> 3]}`;
export const teamOf = (seat: number): 0 | 1 => (seat & 1) as 0 | 1;
export const partnerOf = (seat: number): Seat => ((seat + 2) & 3) as Seat;
export const nextSeat = (seat: number): Seat => ((seat + 1) & 3) as Seat;

export interface Play {
  seat: Seat;
  card: Card;
  /** True when this card was played as a live trump: the trump was already shown. */
  trump: boolean;
}

/** Seat that is winning the trick so far. The first card sets the suit to follow. */
export function trickWinner(plays: Play[]): Seat {
  let best = plays[0];
  for (let i = 1; i < plays.length; i++) {
    const p = plays[i];
    // Within one suit the higher card wins, even if trump was opened between the two.
    if (p.trump !== best.trump && suitOf(p.card) !== suitOf(best.card)) {
      if (p.trump) best = p;
    } else if (suitOf(p.card) === suitOf(best.card) && p.card > best.card) {
      best = p;
    }
  }
  return best.seat;
}

export function fullDeck(): Card[] {
  return Array.from({ length: 32 }, (_, i) => i);
}

/** Fisher-Yates. `rand` returns a number in [0, 1). */
export function shuffle<T>(a: T[], rand: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Unpredictable random numbers for real deals. */
export function secureRandom(): number {
  const b = new Uint32Array(1);
  crypto.getRandomValues(b);
  return b[0] / 4294967296;
}

/** Repeatable random numbers for tests and simulations. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The target after a declared pair, kept inside the bidding range. */
export function pairTarget(target: number, declaredByBidders: boolean): number {
  return declaredByBidders ? Math.max(MIN_BID, target - 4) : Math.min(MAX_BID, target + 4);
}
