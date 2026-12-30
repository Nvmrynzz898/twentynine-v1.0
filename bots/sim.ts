// A small, fast copy of the play phase for simulations. Hands are 32-bit masks, one bit per card.
// tests/engine.test.ts checks it move by move against the real engine.
import { K, NO_TRUMP, POINTS, Q } from '../engine/rules';

const suitMask = (s: number): number => (s > 3 ? 0 : 255 << (s * 8));
const top = (m: number): number => 31 - Math.clz32(m);
const low = (m: number): number => 31 - Math.clz32(m & -m);
const count = (m: number): number => {
  m -= (m >>> 1) & 0x55555555;
  m = (m & 0x33333333) + ((m >>> 2) & 0x33333333);
  return Math.imul((m + (m >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
};
const pts = (c: number): number => POINTS[c & 7];

export const ASK = -1;

export class Sim {
  h = new Int32Array(4);
  turn = 0;
  trump = NO_TRUMP; // the real trump in this imagined deal
  shown = false;
  aside = -1;
  bidder = 0;
  target = 16;
  single = -1;
  must = false;
  p0 = 0;
  p1 = 0;
  done = 0; // finished tricks
  open = 0; // bit per seat: may declare a pair
  pair = -1;
  pairRule = true;
  lastRule = false;
  over = false;
  broke = false; // the single player lost a trick
  // Trick on the table
  n = 0;
  led = 0;
  best = 0;
  bestTrump = false;
  winner = 0;
  tp = 0;

  copy(o: Sim): this {
    this.h.set(o.h);
    this.turn = o.turn; this.trump = o.trump; this.shown = o.shown; this.aside = o.aside;
    this.bidder = o.bidder; this.target = o.target; this.single = o.single; this.must = o.must;
    this.p0 = o.p0; this.p1 = o.p1; this.done = o.done; this.open = o.open; this.pair = o.pair;
    this.pairRule = o.pairRule; this.lastRule = o.lastRule; this.over = o.over; this.broke = o.broke;
    this.n = o.n; this.led = o.led; this.best = o.best; this.bestTrump = o.bestTrump;
    this.winner = o.winner; this.tp = o.tp;
    return this;
  }

  legal(): number {
    const h = this.h[this.turn];
    if (!this.n) return h;
    const f = h & suitMask(this.led);
    if (f) return f;
    if (this.must) return h & suitMask(this.trump) || h;
    return h;
  }

  mayAsk(): boolean {
    return !this.shown && this.n > 0 && !(this.h[this.turn] & suitMask(this.led));
  }

  ask(): void {
    this.reveal();
    this.must = true;
  }

  private reveal(): void {
    this.shown = true;
    if (this.aside >= 0) {
      this.h[this.bidder] |= 1 << this.aside;
      this.aside = -1;
    }
  }

  /** Bring up the seventh card if it is all the bidder has left. */
  settle(): void {
    if (this.aside >= 0 && this.turn === this.bidder && !this.h[this.turn]) this.reveal();
  }

  play(c: number): void {
    const seat = this.turn;
    this.h[seat] &= ~(1 << c);
    const suit = c >> 3;
    const live = this.shown && suit === this.trump;
    if (!this.n) {
      this.led = suit;
      this.best = c;
      this.bestTrump = live;
      this.winner = seat;
      this.tp = 0;
    } else if (live !== this.bestTrump ? live : suit === this.best >> 3 && c > this.best) {
      this.best = c;
      this.bestTrump = live;
      this.winner = seat;
    }
    this.tp += pts(c);
    this.must = false;
    this.open &= ~(1 << seat);
    this.n++;
    if (this.n < (this.single < 0 ? 4 : 3)) {
      this.turn = (seat + 1) & 3;
      if (this.single >= 0 && this.turn === ((this.single + 2) & 3)) this.turn = (this.turn + 1) & 3;
      this.settle();
      return;
    }
    const w = this.winner;
    this.done++;
    if (this.done === 8 && this.lastRule && this.single < 0) this.tp++;
    if (w & 1) this.p1 += this.tp;
    else this.p0 += this.tp;
    this.n = 0;
    this.turn = w;
    if (this.single >= 0) {
      if (w !== this.single) this.over = this.broke = true;
      else if (this.done === 8) this.over = true;
      return;
    }
    this.open = this.shown ? (w & 1 ? 0b1010 : 0b0101) : 0;
    if (this.done === 8) this.over = true;
    else {
      this.settle();
      this.autoPair();
    }
  }

  /** Declaring always helps, so simulated players do it as soon as they can. */
  autoPair(): void {
    if (!this.open || this.pair >= 0 || !this.pairRule || !this.shown || this.trump > 3) return;
    const kq = (1 << (this.trump * 8 + K)) | (1 << (this.trump * 8 + Q));
    for (let s = 0; s < 4; s++) {
      if (this.open & (1 << s) && (this.h[s] & kq) === kq && (s & 1 ? this.p1 : this.p0) > 0) {
        this.pair = s;
        this.target = (s ^ this.bidder) & 1 ? Math.min(28, this.target + 4) : Math.max(16, this.target - 4);
        return;
      }
    }
  }

  /** True when nobody else still holds a higher card of the suit. */
  private master(c: number): boolean {
    const higher = suitMask(c >> 3) & ~((2 << c) - 1);
    const out = (this.h[0] | this.h[1] | this.h[2] | this.h[3]) & ~this.h[this.turn];
    return !(out & (c === 31 ? 0 : higher)) && !(this.aside > c && this.aside >> 3 === c >> 3);
  }

  /** A quick, sensible move. Returns a card, or ASK. */
  policy(rand: () => number): number {
    const L = this.legal();
    if (!(L & (L - 1)) && !(this.n && this.mayAsk())) return top(L);
    if (this.single >= 0) return this.singlePolicy(L);
    if (!this.n) return this.leadPolicy(L, rand);

    const me = this.turn;
    const mate = ((this.winner ^ me) & 1) === 0;
    const last = this.n === 3;
    const follow = (L & suitMask(this.led)) !== 0;
    const safe = last || (this.bestTrump ? this.masterOnTable() : this.masterOnTable() && rand() < 0.8);

    if (follow) {
      if (mate && safe) return this.richest(L);
      const hi = top(L);
      const trumpSuit = this.shown && this.led === this.trump;
      const wins = this.bestTrump === trumpSuit && hi > this.best;
      if (wins) {
        if (last) return this.richest(L & ~((2 << this.best) - 1) || 1 << hi);
        if (this.master(hi)) return hi;
        if (!mate && this.tp > 1 && rand() < 0.4) return hi;
      }
      return low(L);
    }

    if (!this.shown) {
      const worth = this.tp + (3 - this.n) * 0.5;
      if (!mate && worth >= 1 && rand() < 0.85) return ASK;
      return mate && safe ? this.richest(L) : this.throwaway(L);
    }
    const trumps = L & suitMask(this.trump);
    if (trumps && (!mate || this.must || (!safe && this.tp > 1))) {
      const over = this.bestTrump ? (this.best === 31 ? 0 : trumps & ~((2 << this.best) - 1)) : trumps;
      if (over && (this.tp > 0 || !last || this.must)) return last ? this.richest(over) : low(over);
    }
    const rest = L & ~suitMask(this.trump) || L;
    return mate && safe ? this.richest(rest) : this.throwaway(rest);
  }

  private masterOnTable(): boolean {
    const c = this.best;
    const higher = c === 31 ? 0 : suitMask(c >> 3) & ~((2 << c) - 1);
    return !((this.h[0] | this.h[1] | this.h[2] | this.h[3]) & higher);
  }

  private leadPolicy(L: number, rand: () => number): number {
    let pick = -1;
    let bestScore = -99;
    const out = (this.h[0] | this.h[1] | this.h[2] | this.h[3]) & ~this.h[this.turn];
    for (let m = L; m; m &= m - 1) {
      const c = low(m);
      const s = c >> 3;
      const others = count(out & suitMask(s));
      let v = rand();
      if (this.master(c)) {
        const mine = this.shown && s === this.trump;
        v += 2 + pts(c) + (mine || others >= 4 ? 2 : others >= 3 ? 0 : -4);
        if (mine && ((this.turn ^ this.bidder) & 1) === 0) v += 1;
      } else v -= pts(c) * 2.5 + (c & 7) * 0.1;
      if (v > bestScore) {
        bestScore = v;
        pick = c;
      }
    }
    return pick;
  }

  private singlePolicy(L: number): number {
    if (!this.n) {
      // Cash winners first, from the suit where the winner is strongest.
      let pick = -1;
      for (let m = L; m; m &= m - 1) {
        const c = low(m);
        if (this.master(c) && (pick < 0 || (c & 7) > (pick & 7))) pick = c;
      }
      if (pick >= 0) return pick;
      for (let m = L; m; m &= m - 1) if (pick < 0 || (low(m) & 7) > (pick & 7)) pick = low(m);
      return pick;
    }
    if (L & suitMask(this.led)) {
      const over = this.best === 31 ? 0 : L & suitMask(this.led) & ~((2 << this.best) - 1);
      return over ? low(over) : low(L);
    }
    return this.throwaway(L);
  }

  private richest(m: number): number {
    let pick = -1;
    for (; m; m &= m - 1) {
      const c = low(m);
      if (pick < 0 || pts(c) > pts(pick) || (pts(c) === pts(pick) && (c & 7) < (pick & 7))) pick = c;
    }
    return pick;
  }

  private throwaway(m: number): number {
    let pick = -1;
    for (; m; m &= m - 1) {
      const c = low(m);
      if (pick < 0 || (c & 7) < (pick & 7)) pick = c;
    }
    return pick;
  }

  step(rand: () => number): void {
    const c = this.policy(rand);
    if (c === ASK) this.ask();
    else this.play(c);
  }

  finish(rand: () => number): this {
    while (!this.over) this.step(rand);
    return this;
  }

  /** Points the bidding team took. */
  bidPoints(): number {
    return this.bidder & 1 ? this.p1 : this.p0;
  }
}
