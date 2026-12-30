// A plain rule-of-thumb player. Only used as a yardstick for the hard bot in tests/arena.ts.
import { NO_TRUMP, Suit, pointsOf, strengthOf, suitOf, teamOf, trickWinner } from '../engine/rules';
import { Action, View, minBid } from '../engine/state';

export function simpleMove(v: View): Action {
  if (v.canPair) return { t: 'pair' };
  if (v.phase === 'bid') {
    const longest = Math.max(...[0, 1, 2, 3].map((s) => v.hand.filter((c) => suitOf(c) === s).length));
    const pts = v.hand.reduce((n, c) => n + pointsOf(c), 0);
    const limit = 12 + pts + (longest - 1) * 1.5;
    return minBid(v) <= Math.min(28, limit) ? { t: 'bid', n: minBid(v) } : { t: 'pass' };
  }
  if (v.phase === 'trump') {
    let best = 0;
    let suit = 0;
    for (let s = 0; s < 4; s++) {
      const e = v.hand.filter((c) => suitOf(c) === s).reduce((n, c) => n + 2 + pointsOf(c), 0);
      if (e > best) [best, suit] = [e, s];
    }
    return { t: 'trump', mode: 'suit', suit: suit as Suit };
  }
  if (v.phase !== 'play') return { t: 'pass' };

  const L = v.legal.slice().sort((a, b) => strengthOf(a) - strengthOf(b));
  const low = L[0];
  if (!v.trick.length) {
    const jack = L.find((c) => strengthOf(c) === 7);
    return { t: 'play', card: jack ?? low };
  }
  const led = suitOf(v.trick[0].card);
  const mate = teamOf(trickWinner(v.trick)) === teamOf(v.seat);
  const pot = v.trick.reduce((n, p) => n + pointsOf(p.card), 0);
  if (v.canAsk && !mate && pot > 0) return { t: 'ask' };
  if (mate) return { t: 'play', card: L.slice().sort((a, b) => pointsOf(b) - pointsOf(a))[0] };
  const wins = L.filter(
    (c) => trickWinner([...v.trick, { seat: v.seat, card: c, trump: v.shown && suitOf(c) === v.trump && v.trump !== NO_TRUMP }]) === v.seat,
  );
  if (wins.length && (suitOf(wins[0]) === led || pot > 0)) return { t: 'play', card: wins[wins.length - 1] };
  return { t: 'play', card: low };
}
