// The hard bot. It gets a View, the same facts a human in that seat has, and nothing more.
// It imagines many deals that fit those facts, plays each one out, and picks what works most often.
import { NO_TRUMP, Suit, cardOf, partnerOf, pointsOf, shuffle, strengthOf, suitOf, teamOf } from '../engine/rules';
import { Action, View, backsSeventh, minBid } from '../engine/state';
import { ASK, Sim } from './sim';
import { simpleMove } from './simple';

// Win chances the bot wants before it commits. Tuned with tests/arena.ts.
// `slip` is the share of card plays made by rule of thumb instead, to keep the bots beatable.
export const TUNING = { slip: 0.75, bid: 0.47, overPartner: 0.8, double: 0.3, redouble: 0.68, single: 0.75 };

const ALL = Array.from({ length: 32 }, (_, i) => i);
const maskOf = (cards: number[]): number => cards.reduce((m, c) => m | (1 << c), 0);

interface TrumpOption {
  mode: 'suit' | 'joker' | 'seventh';
  suit: number;
}

export class Thinker {
  /** Simulated deals so far. */
  rounds = 0;
  /** How many rounds this decision deserves. */
  readonly goal: number;
  private score: Float64Array;
  private cards: number[] = [];
  private trumps: TrumpOption[] = [];
  private hist: Uint32Array[] = [];
  private sim = new Sim();
  private base = new Sim();
  private forced: Action | null = null;

  constructor(private v: View, private rand: () => number, strength = 1, private tune = TUNING) {
    let goal = 0;
    if (v.phase === 'bid') {
      if (minBid(v, v.seat) > 28) this.forced = { t: 'pass' };
      goal = 220;
    } else if (v.phase === 'trump') goal = 400;
    else if (v.phase === 'double' || v.phase === 'redouble') goal = 300;
    else if (v.phase === 'single') {
      goal = 200;
      // A single hand needs the jack of every suit it leads. Skip hopeless hands.
      if (this.myCards().filter((c) => strengthOf(c) === 7).length < 2) this.forced = { t: 'pass' };
    } else if (v.phase === 'play') {
      this.cards = v.legal.slice();
      if (v.canAsk) this.cards.push(ASK);
      if (this.cards.length === 1) this.forced = { t: 'play', card: this.cards[0] };
      else if (rand() < tune.slip) this.forced = simpleMove(v);
      goal = 320;
    }
    if (v.phase === 'bid' || v.phase === 'trump') {
      for (let s = 0; s < 4; s++) if (v.hand.some((c) => suitOf(c) === s)) this.trumps.push({ mode: 'suit', suit: s });
      if (v.rules.joker) this.trumps.push({ mode: 'joker', suit: NO_TRUMP });
      if (v.rules.seventh) this.trumps.push({ mode: 'seventh', suit: 0 });
      this.hist = this.trumps.map(() => new Uint32Array(40));
    }
    this.score = new Float64Array(Math.max(1, this.cards.length));
    this.goal = this.forced ? 0 : Math.max(20, Math.round(goal * strength));
  }

  get done(): boolean {
    return this.rounds >= this.goal;
  }

  /** Imagine one deal and learn from it. */
  step(): void {
    this.rounds++;
    switch (this.v.phase) {
      case 'bid':
      case 'trump':
        return this.stepTrump();
      case 'double':
      case 'redouble':
        return this.stepDouble();
      case 'single':
        return this.stepSingle();
      case 'play':
        return this.stepPlay();
    }
  }

  run(): Action {
    while (!this.done) this.step();
    return this.best();
  }

  best(): Action {
    if (this.forced) return this.forced;
    const v = this.v;
    const n = Math.max(1, this.rounds);
    if (v.phase === 'bid') {
      const need = minBid(v, v.seat);
      const partnerHolds = v.bidder === partnerOf(v.seat);
      const p = Math.max(...this.trumps.map((_, i) => this.chance(i, need)));
      return p >= (partnerHolds ? this.tune.overPartner : this.tune.bid) ? { t: 'bid', n: need } : { t: 'pass' };
    }
    if (v.phase === 'trump') {
      let pick = 0;
      for (let i = 1; i < this.trumps.length; i++) if (this.chance(i, v.bid) > this.chance(pick, v.bid)) pick = i;
      const o = this.trumps[pick];
      return o.mode === 'suit' ? { t: 'trump', mode: 'suit', suit: o.suit as Suit } : { t: 'trump', mode: o.mode };
    }
    const p = this.score[0] / n;
    if (v.phase === 'double') return p <= this.tune.double ? { t: 'double' } : { t: 'pass' };
    if (v.phase === 'redouble') return p >= this.tune.redouble ? { t: 'double' } : { t: 'pass' };
    if (v.phase === 'single') return p >= this.tune.single ? { t: 'single' } : { t: 'pass' };
    let pick = 0;
    for (let i = 1; i < this.cards.length; i++) if (this.score[i] > this.score[pick]) pick = i;
    return this.cards[pick] === ASK ? { t: 'ask' } : { t: 'play', card: this.cards[pick] };
  }

  private chance(option: number, bid: number): number {
    let won = 0;
    const h = this.hist[option];
    for (let p = Math.min(bid, 39); p < 40; p++) won += h[p];
    return won / Math.max(1, this.rounds);
  }

  private myCards(): number[] {
    return this.v.aside === null ? this.v.hand : [...this.v.hand, this.v.aside];
  }

  private fresh(sim: Sim, bidder: number, trump: number, aside: number): Sim {
    const v = this.v;
    const s = sim;
    s.turn = (v.dealer + 1) & 3;
    s.bidder = bidder;
    s.trump = trump;
    s.aside = aside;
    s.shown = s.must = s.over = s.broke = s.bestTrump = false;
    s.target = v.bid || 16;
    s.single = s.pair = -1;
    s.p0 = s.p1 = s.done = s.n = s.tp = 0;
    s.pairRule = v.rules.pair;
    s.lastRule = v.rules.lastTrick;
    return s;
  }

  // Bidding and trump choice: how many points would I take with each trump?
  private stepTrump(): void {
    const { seat, hand } = this.v;
    const mine = maskOf(hand);
    const pool = shuffle(ALL.filter((c) => !(mine & (1 << c))), this.rand);
    const hands = [0, 0, 0, 0];
    let at = 0;
    for (let i = 0; i < 4; i++) {
      const take = i === seat ? 4 : 8;
      hands[i] = maskOf(pool.slice(at, at + take));
      at += take;
    }
    // My seventh card is the third of the four I just drew.
    const start = pool.slice(seat * 8, seat * 8 + 4);
    const seventh = start[2];
    for (let i = 0; i < this.trumps.length; i++) {
      const o = this.trumps[i];
      // A cancelled hand is a bid not won.
      if (o.mode === 'seventh' && !backsSeventh([...hand, start[0], start[1], start[3]], seventh)) continue;
      const s = this.fresh(this.sim, seat, o.mode === 'seventh' ? suitOf(seventh) : o.suit, o.mode === 'seventh' ? seventh : -1);
      s.h.set(hands);
      s.h[seat] |= mine;
      if (o.mode === 'seventh') s.h[seat] &= ~(1 << seventh);
      s.finish(this.rand);
      let p = s.bidPoints();
      if (s.pair >= 0) p += (s.pair ^ seat) & 1 ? -4 : 4;
      this.hist[i][Math.max(0, Math.min(39, p))]++;
    }
  }

  // Doubling: how often does the bid come home?
  private stepDouble(): void {
    const v = this.v;
    const bidder = v.bidder!;
    const mine = maskOf(v.hand);
    const pool = shuffle(ALL.filter((c) => !(mine & (1 << c))), this.rand);
    let first: number[];
    let trump: number;
    if (bidder === v.seat) {
      first = v.hand;
      trump = v.trump ?? -1;
    } else {
      // A player who bid has a better hand than average: take the best of a few random ones.
      let bestAt = 0;
      let bestValue = -1;
      let bestSuit = 0;
      for (let k = 0; k < 4; k++) {
        const [value, suit] = openingStrength(pool.slice(k * 4, k * 4 + 4));
        if (value > bestValue) [bestValue, bestSuit, bestAt] = [value, suit, k * 4];
      }
      first = pool.splice(bestAt, 4);
      trump = v.mode === 'seventh' ? -1 : bestSuit;
    }
    const hands = [0, 0, 0, 0];
    let at = 0;
    let seventh = -1;
    for (let i = 0; i < 4; i++) {
      const has = i === v.seat ? v.hand : i === bidder ? first : [];
      const drew = pool.slice(at, at + 8 - has.length);
      at += drew.length;
      if (i === bidder && v.mode === 'seventh') {
        seventh = drew.splice(2, 1)[0];
        // That hand would be cancelled, so it says nothing about doubling: imagine another.
        if (!backsSeventh([...has, ...drew], seventh)) {
          this.rounds--;
          return;
        }
        trump = suitOf(seventh);
      }
      hands[i] = maskOf(has) | maskOf(drew);
    }
    const s = this.fresh(this.sim, bidder, trump, seventh);
    s.h.set(hands);
    s.finish(this.rand);
    if (s.bidPoints() >= s.target) this.score[0]++;
  }

  // Single hand: can I win all eight tricks with nothing but top cards?
  private stepSingle(): void {
    const mine = this.myCards();
    const m = maskOf(mine);
    const pool = shuffle(ALL.filter((c) => !(m & (1 << c))), this.rand);
    // The partner's eight cards are out of play. The other sixteen sit with the opponents.
    for (const foe of [pool.slice(0, 8), pool.slice(8, 16)]) {
      for (let s = 0; s < 4; s++) {
        const a = mine.filter((c) => suitOf(c) === s).sort((x, y) => y - x);
        const b = foe.filter((c) => suitOf(c) === s).sort((x, y) => y - x);
        // They keep their best card and follow with the smallest ones.
        for (let i = 0; i < a.length && i < b.length; i++) if (b[0] > a[i]) return;
      }
    }
    this.score[0]++;
  }

  // Play: try every legal move in the same imagined deal.
  private stepPlay(): void {
    const v = this.v;
    const s = this.base;
    this.imagine(s);
    const team = teamOf(v.seat);
    for (let i = 0; i < this.cards.length; i++) {
      const t = this.sim.copy(s);
      if (this.cards[i] === ASK) t.ask();
      else t.play(this.cards[i]);
      t.finish(this.rand);
      let good: number;
      if (t.single >= 0) {
        good = (t.broke ? 0 : 1) + t.done * 0.02;
        if (teamOf(t.single) !== team) good = -good;
      } else if (!t.shown) {
        good = teamOf(t.bidder) === team ? 0.5 : -0.5; // trump never opened: the hand is cancelled
      } else {
        const margin = t.bidPoints() - t.target;
        good = (margin >= 0 ? 1 : 0) + margin * 0.012;
        if (teamOf(t.bidder) !== team) good = -good;
      }
      this.score[i] += good;
    }
  }

  /** Fill `s` with one full deal that fits everything this seat knows. */
  private imagine(s: Sim): void {
    const v = this.v;
    this.fresh(s, v.bidder!, NO_TRUMP, -1);
    s.turn = v.turn;
    s.target = v.target;
    s.shown = v.shown;
    s.single = v.single ?? -1;
    s.pair = v.pair ?? -1;
    s.must = v.mustTrump;
    [s.p0, s.p1] = v.points;
    s.done = v.tricks[0] + v.tricks[1];

    const asideHidden = v.asideOut && v.seat !== v.bidder;
    let gone = maskOf(v.history.map((p) => p.card)) | maskOf(this.myCards());
    const need = v.counts.slice();
    need[v.seat] = 0;
    s.h.fill(0);
    for (const k of v.known) {
      if (k.seat === v.seat || gone & (1 << k.card)) continue;
      s.h[k.seat] |= 1 << k.card;
      gone |= 1 << k.card;
      need[k.seat]--;
    }
    const pool = ALL.filter((c) => !(gone & (1 << c)));
    const held = [s.h[0], s.h[1], s.h[2], s.h[3]];
    let aside = -1;
    for (let attempt = 0; attempt < 25; attempt++) {
      const strict = attempt < 24;
      shuffle(pool, this.rand);
      const cap = need.slice();
      const got = held.slice();
      let from = 0;
      aside = -1;
      if (asideHidden) aside = pool[from++];
      const rest = pool.slice(from);
      // Place the cards with the fewest possible homes first.
      const homes = (c: number): number => {
        let n = 0;
        for (let i = 0; i < 4; i++) if (need[i] && !v.voids[i][suitOf(c)]) n++;
        return n;
      };
      rest.sort((a, b) => homes(a) - homes(b));
      let ok = true;
      for (const c of rest) {
        let total = 0;
        const w = [0, 0, 0, 0];
        for (let i = 0; i < 4; i++) {
          if (!cap[i] || (strict && v.voids[i][suitOf(c)])) continue;
          w[i] = cap[i];
          // The bidder tends to hold the trumps.
          if (i === v.bidder && v.mode === 'suit' && suitOf(c) === v.trump) w[i] *= 1.7;
          total += w[i];
        }
        if (!total) {
          ok = false;
          break;
        }
        let r = this.rand() * total;
        let to = 0;
        while (to < 3 && (r -= w[to]) >= 0) to++;
        while (!w[to]) to = (to + 3) & 3;
        cap[to]--;
        got[to] |= 1 << c;
      }
      if (ok) {
        s.h.set(got);
        break;
      }
    }
    s.h[v.seat] = maskOf(v.hand);
    s.aside = v.seat === v.bidder ? v.aside ?? -1 : aside;

    if (v.trump !== null) s.trump = v.trump;
    else if (s.aside >= 0) s.trump = suitOf(s.aside);
    else s.trump = this.guessTrump(s.h[v.bidder!]);

    if (v.trick.length) {
      s.n = v.trick.length;
      s.led = suitOf(v.trick[0].card);
      let best = v.trick[0];
      for (const p of v.trick) {
        s.tp += pointsOf(p.card);
        if (p.trump !== best.trump ? p.trump : suitOf(p.card) === suitOf(best.card) && p.card > best.card) best = p;
      }
      s.best = best.card;
      s.bestTrump = best.trump;
      s.winner = best.seat;
    }
  }

  /** Pick a trump for the bidder, favouring long and strong suits. */
  private guessTrump(held: number): number {
    const v = this.v;
    let m = held;
    for (const p of v.history) if (p.seat === v.bidder) m |= 1 << p.card;
    const w = [0, 0, 0, 0, v.rules.joker ? 1.5 : 0];
    let total = w[4];
    for (let s = 0; s < 4; s++) {
      let e = 0;
      for (let r = 0; r < 8; r++) if (m & (1 << cardOf(s, r))) e += r === 7 ? 1.6 : r === 6 ? 1.2 : 0.85;
      w[s] = e ? Math.exp(e) : 0;
      total += w[s];
    }
    let r = this.rand() * total;
    for (let s = 0; s < 5; s++) if (w[s] && (r -= w[s]) < 0) return s;
    return NO_TRUMP;
  }
}

function openingStrength(cards: number[]): [number, number] {
  let best = 0;
  let suit = suitOf(cards[0]);
  for (let s = 0; s < 4; s++) {
    let e = 0;
    for (const c of cards) if (suitOf(c) === s) e += 1.2 + pointsOf(c) * 0.6;
    if (e > best) [best, suit] = [e, s];
  }
  return [best + cards.reduce((n, c) => n + pointsOf(c), 0) * 0.35, suit];
}
