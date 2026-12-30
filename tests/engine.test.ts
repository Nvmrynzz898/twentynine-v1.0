import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_TRUMP, Seat, cardOf, seeded, suitOf, teamOf } from '../engine/rules';
import { Action, State, act, actors, canPair, legalCards, newMatch, viewFor } from '../engine/state';
import { Sim } from '../bots/sim';

const S = 0, H = 1, C = 2, D = 3;
const R = { 7: 0, 8: 1, Q: 2, K: 3, 10: 4, A: 5, 9: 6, J: 7 } as Record<string, number>;
const c = (suit: number, r: string) => cardOf(suit, R[r]);
const rand = seeded(1);
const ALL_OFF = { pair: false, double: false, seventh: false, single: false, joker: false };

/** A match in the play phase with chosen hands. Seat 0 bid, seat 0 leads. */
function table(hands: number[][], over: Partial<State> = {}, rules = {}): State {
  const s = newMatch({ ...ALL_OFF, pair: true, ...rules }, seeded(5), 3);
  return Object.assign(s, {
    phase: 'play', turn: 0, hands: hands.map((h) => h.slice()), stock: [], bidder: 0, bid: 20, target: 20,
    mode: 'suit', trump: H, ...over,
  });
}
const play = (s: State, seat: number, card: number) => act(s, seat as Seat, { t: 'play', card }, rand);
const throws = (f: () => void) => assert.throws(f, Error);

test('deal: four cards each, then eight', () => {
  const s = newMatch(ALL_OFF, seeded(2));
  assert.deepEqual(s.hands.map((h) => h.length), [4, 4, 4, 4]);
  assert.equal(s.turn, 1);
  act(s, 1, { t: 'bid', n: 16 }, rand);
  for (const p of [2, 3, 0]) act(s, p as Seat, { t: 'pass' }, rand);
  assert.equal(s.phase, 'trump');
  act(s, 1, { t: 'trump', mode: 'suit', suit: 2 }, rand);
  assert.equal(s.phase, 'play');
  assert.deepEqual(s.hands.map((h) => h.length), [8, 8, 8, 8]);
  assert.equal(new Set(s.hands.flat()).size, 32);
});

test('bidding: 16 to 28, always higher, all pass deals again', () => {
  const s = newMatch(ALL_OFF, seeded(2));
  throws(() => act(s, 1, { t: 'bid', n: 15 }, rand));
  throws(() => act(s, 2, { t: 'bid', n: 16 }, rand));
  act(s, 1, { t: 'bid', n: 18 }, rand);
  throws(() => act(s, 2, { t: 'bid', n: 18 }, rand));
  throws(() => act(s, 2, { t: 'bid', n: 29 }, rand));
  act(s, 2, { t: 'bid', n: 28 }, rand);
  assert.equal(s.phase, 'trump');
  assert.equal(s.bidder, 2);
  const p = newMatch(ALL_OFF, seeded(3));
  for (const i of [1, 2, 3, 0]) act(p, i as Seat, { t: 'pass' }, rand);
  assert.equal(p.phase, 'bid');
  assert.equal(p.dealer, 1);
  assert.equal(p.handNo, 1);
});

test('must follow suit; card order is J 9 A 10 K Q 8 7', () => {
  const s = table([[c(S, 'A'), c(H, '7')], [c(S, '9'), c(D, 'J')], [c(S, 'K'), c(D, '7')], [c(S, 'J'), c(D, '8')]]);
  play(s, 0, c(S, 'A'));
  throws(() => play(s, 1, c(D, 'J')));
  play(s, 1, c(S, '9'));
  play(s, 2, c(S, 'K'));
  play(s, 3, c(S, 'J'));
  assert.equal(s.turn, 3);
  assert.deepEqual(s.points, [0, 6]);
});

test('hidden trump has no power until someone asks', () => {
  const s = table([[c(S, 'A'), c(D, '7')], [c(H, '7'), c(D, 'J')], [c(S, 'K'), c(D, '8')], [c(S, '8'), c(D, '9')]]);
  play(s, 0, c(S, 'A'));
  play(s, 1, c(H, '7')); // discards a heart without asking
  play(s, 2, c(S, 'K'));
  play(s, 3, c(S, '8'));
  assert.equal(s.turn, 0);
});

test('asking shows the trump, and the asker must trump if able', () => {
  const s = table([[c(S, 'A'), c(D, '7')], [c(H, '7'), c(D, 'J')], [c(S, 'K'), c(D, '8')], [c(S, '8'), c(D, '9')]]);
  throws(() => act(s, 0, { t: 'ask' }, rand));
  play(s, 0, c(S, 'A'));
  act(s, 1, { t: 'ask' }, rand);
  assert.equal(s.shown, true);
  throws(() => play(s, 1, c(D, 'J')));
  play(s, 1, c(H, '7'));
  throws(() => act(s, 2, { t: 'ask' }, rand));
  play(s, 2, c(S, 'K'));
  play(s, 3, c(S, '8'));
  assert.equal(s.turn, 1);
});

test('cannot ask while able to follow suit', () => {
  const s = table([[c(S, 'A')], [c(S, '7')], [c(S, 'K')], [c(S, '8')]]);
  play(s, 0, c(S, 'A'));
  throws(() => act(s, 1, { t: 'ask' }, rand));
});

// Pair: seat 0 (bidder) holds K and Q of hearts.
const pairHands = () => [
  [c(H, 'K'), c(H, 'Q'), c(S, '7')],
  [c(S, 'K'), c(D, '7'), c(D, '8')],
  [c(S, '8'), c(D, 'K'), c(D, 'Q')],
  [c(S, 'Q'), c(C, '7'), c(C, '8')],
];

test('pair: refused until the team has at least 1 point', () => {
  // The team wins this trick, but it holds no points.
  const s = table(pairHands(), { shown: true, turn: 2 });
  play(s, 2, c(D, 'K'));
  play(s, 3, c(C, '7'));
  act(s, 0, { t: 'play', card: c(S, '7') }, rand);
  play(s, 1, c(D, '7'));
  assert.equal(s.lastTrick!.winner, 2);
  assert.deepEqual(s.points, [0, 0]);
  assert.equal(canPair(s, 0), false);
  throws(() => act(s, 0, { t: 'pair' }, rand));
});

test('pair: allowed with exactly 1 point, only on your own team', () => {
  const h = pairHands();
  h[2][1] = c(D, 'A'); // the ace is worth exactly 1 point
  const s = table(h, { shown: true, turn: 2 });
  play(s, 2, c(D, 'A'));
  play(s, 3, c(C, '7'));
  play(s, 0, c(S, '7'));
  play(s, 1, c(D, '7'));
  assert.deepEqual(s.points, [1, 0]);
  assert.equal(canPair(s, 0), true);
  throws(() => act(s, 1, { t: 'pair' }, rand));
  act(s, 0, { t: 'pair' }, rand);
  assert.equal(s.target, 16);
  throws(() => act(s, 0, { t: 'pair' }, rand));
});

test('pair: the other team having points does not help', () => {
  const s = table(pairHands(), { shown: true, turn: 2, points: [0, 5] });
  play(s, 2, c(D, 'K'));
  play(s, 3, c(C, '7'));
  play(s, 0, c(S, '7'));
  play(s, 1, c(D, '7'));
  assert.equal(canPair(s, 0), false);
});

test('pair: needs a shown trump and a trick just won by the team', () => {
  const s = table(pairHands(), { shown: false, turn: 2, points: [3, 0] });
  play(s, 2, c(D, 'K'));
  play(s, 3, c(C, '7'));
  play(s, 0, c(S, '7'));
  play(s, 1, c(D, '7'));
  assert.equal(canPair(s, 0), false);
  const t = table(pairHands(), { shown: true, turn: 1, points: [3, 0] });
  play(t, 1, c(S, 'K'));
  play(t, 2, c(S, '8'));
  play(t, 3, c(S, 'Q'));
  play(t, 0, c(S, '7'));
  assert.equal(t.lastTrick!.winner, 1);
  assert.equal(canPair(t, 0), false);
});

test('pair: raises the target for defenders, within 16 to 28', () => {
  for (const [bidder, bid, want] of [[1, 20, 24], [1, 27, 28], [0, 20, 16], [0, 18, 16], [2, 25, 21]]) {
    const s = table(pairHands(), { shown: true, bidder: bidder as Seat, bid, target: bid, points: [2, 0], pairOpen: [true, false, true, false] });
    act(s, 0, { t: 'pair' }, rand);
    assert.equal(s.target, want);
  }
});

test('pair: gone once the king or queen is played, and off without the rule', () => {
  const open = { shown: true, points: [2, 0] as [number, number], pairOpen: [true, false, true, false] };
  const s = table(pairHands(), open);
  assert.equal(canPair(s, 0), true);
  play(s, 0, c(H, 'K'));
  assert.equal(canPair(s, 0), false);
  assert.equal(canPair(table(pairHands(), open, { pair: false }), 0), false);
  assert.equal(canPair(table(pairHands(), { ...open, trump: NO_TRUMP, mode: 'joker' }), 0), false);
});

function toDouble(rules = {}): State {
  const s = newMatch({ ...ALL_OFF, double: true, ...rules }, seeded(9), 3);
  act(s, 0, { t: 'bid', n: 17 }, rand);
  for (const p of [1, 2, 3]) act(s, p as Seat, { t: 'pass' }, rand);
  return act(s, 0, { t: 'trump', mode: 'suit', suit: 0 }, rand);
}

test('double and redouble: right players, right stakes, before the second deal', () => {
  const s = toDouble();
  assert.equal(s.phase, 'double');
  throws(() => act(s, 0, { t: 'double' }, rand));
  act(s, 1, { t: 'pass' }, rand);
  assert.equal(s.turn, 3);
  act(s, 3, { t: 'double' }, rand);
  assert.equal(s.stake, 2);
  assert.equal(s.hands[0].length, 4);
  act(s, 0, { t: 'pass' }, rand);
  assert.equal(s.turn, 2);
  act(s, 2, { t: 'double' }, rand);
  assert.equal(s.stake, 4);
  assert.equal(s.phase, 'play');
  const quiet = toDouble();
  act(quiet, 1, { t: 'pass' }, rand);
  act(quiet, 3, { t: 'pass' }, rand);
  assert.equal(quiet.stake, 1);
  assert.equal(quiet.phase, 'play');
});

test('seventh card: sets trump, stays out of play, comes back when shown', () => {
  const s = newMatch({ ...ALL_OFF, seventh: true }, seeded(12), 3);
  const seventh = s.stock[2];
  act(s, 0, { t: 'bid', n: 16 }, rand);
  for (const p of [1, 2, 3]) act(s, p as Seat, { t: 'pass' }, rand);
  act(s, 0, { t: 'trump', mode: 'seventh' }, rand);
  assert.equal(s.aside, seventh);
  assert.equal(s.trump, suitOf(seventh));
  assert.equal(s.hands[0].length, 7);
  throws(() => play(s, 0, seventh));
  assert.equal(viewFor(s, 0).aside, seventh);
  for (const p of [1, 2, 3]) {
    const v = viewFor(s, p as Seat);
    assert.equal(v.aside, null);
    assert.equal(v.trump, null);
    assert.equal(v.asideOut, true);
  }
});

test('seventh card: comes up by itself when it is the last card', () => {
  const s = table([[c(S, '7')], [c(D, '7'), c(D, '8')], [c(C, '7'), c(C, '8')], [c(S, 'J'), c(C, 'J')]],
    { mode: 'seventh', aside: c(H, '7'), tricks: [6, 0] });
  play(s, 0, c(S, '7'));
  play(s, 1, c(D, '7'));
  play(s, 2, c(C, '7'));
  play(s, 3, c(S, 'J'));
  play(s, 3, c(C, 'J'));
  assert.equal(s.shown, true);
  assert.deepEqual(legalCards(s, 0), [c(H, '7')]);
  play(s, 0, c(H, '7'));
  play(s, 1, c(D, '8'));
  play(s, 2, c(C, '8'));
  assert.equal(s.lastTrick!.winner, 0); // a live trump beats the jack
});

test('joker trump: no trump and no forced card after asking', () => {
  const s = table([[c(S, '7'), c(C, '7')], [c(H, '7'), c(D, 'J')], [c(S, 'K')], [c(S, '8')]], { mode: 'joker', trump: NO_TRUMP });
  play(s, 0, c(S, '7'));
  act(s, 1, { t: 'ask' }, rand);
  assert.equal(legalCards(s, 1).length, 2);
  play(s, 1, c(D, 'J'));
  play(s, 2, c(S, 'K'));
  play(s, 3, c(S, '8'));
  assert.equal(s.turn, 2);
});

function toSingle(): State {
  const s = newMatch({ ...ALL_OFF, single: true }, seeded(4), 3);
  act(s, 0, { t: 'bid', n: 16 }, rand);
  for (const p of [1, 2, 3]) act(s, p as Seat, { t: 'pass' }, rand);
  return act(s, 0, { t: 'trump', mode: 'suit', suit: 0 }, rand);
}

test('single hand: plays alone, leads, no trump, worth 3', () => {
  const s = toSingle();
  assert.equal(s.phase, 'single');
  assert.equal(actors(s).length, 4);
  for (const p of [0, 1, 3]) act(s, p as Seat, { t: 'pass' }, rand);
  act(s, 2, { t: 'single' }, rand);
  assert.equal(s.single, 2);
  assert.equal(s.turn, 2);
  assert.equal(s.trump, NO_TRUMP);
  // Seat 2 gets all the top cards. Its partner, seat 0, never plays.
  const top = [S, H, C, D].flatMap((x) => [c(x, 'J'), c(x, '9')]);
  s.hands = [[], [S, H].flatMap((x) => ['7', '8', 'Q', 'K'].map((r) => c(x, r))), top, [C, D].flatMap((x) => ['7', '8', 'Q', 'K'].map((r) => c(x, r)))];
  while ((s.phase as string) === 'play') {
    assert.notEqual(s.turn, 0);
    play(s, s.turn, s.turn === 2 ? s.hands[2][0] : legalCards(s, s.turn)[0]);
  }
  assert.deepEqual(s.scores, [3, 0]);
  assert.equal(s.result!.kind, 'single');
});

test('single hand: one lost trick ends it at minus 3', () => {
  const s = toSingle();
  act(s, 2, { t: 'single' }, rand);
  act(s, 1, { t: 'single' }, rand);
  for (const p of [0, 3]) act(s, p as Seat, { t: 'pass' }, rand);
  assert.equal(s.single, 1); // earlier in playing order
  s.hands = [[c(S, 'J')], [c(S, '7')], [c(S, '8')], []];
  play(s, 1, c(S, '7'));
  play(s, 2, c(S, '8'));
  play(s, 0, c(S, 'J'));
  assert.deepEqual(s.scores, [0, -3]);
  assert.equal(s.phase, 'handEnd');
});

test('scoring: only the bidding team scores; match ends at +6 or -6', () => {
  const end = (scores: [number, number], points: [number, number], stake: 1 | 2 | 4) => {
    const s = table([[c(S, 'J')], [c(S, '7')], [c(S, '8')], [c(S, 'Q')]], { scores, points, stake, tricks: [4, 3] });
    play(s, 0, c(S, 'J'));
    play(s, 1, c(S, '7'));
    play(s, 2, c(S, '8'));
    play(s, 3, c(S, 'Q'));
    return s;
  };
  assert.deepEqual(end([0, 0], [17, 8], 1).scores, [1, 0]); // 17 + 3 meets 20 exactly
  assert.deepEqual(end([0, 0], [16, 9], 2).scores, [-2, 0]);
  const won = end([2, 0], [20, 5], 4);
  assert.equal(won.phase, 'matchEnd');
  assert.equal(won.winner, 0);
  assert.equal(end([-5, 0], [10, 15], 1).winner, 1);
});

test('last-trick point is only counted when the rule is on', () => {
  for (const [lastTrick, want] of [[false, 28], [true, 29]] as const) {
    const s = table([[c(S, 'J')], [c(S, '7')], [c(S, '8')], [c(S, 'Q')]], { points: [20, 5], tricks: [4, 3] }, { lastTrick });
    play(s, 0, c(S, 'J'));
    play(s, 1, c(S, '7'));
    play(s, 2, c(S, '8'));
    play(s, 3, c(S, 'Q'));
    assert.equal(s.points[0] + s.points[1], want);
  }
});

test('a view never holds another player\'s cards or a hidden trump', () => {
  const r = seeded(77);
  let checked = 0;
  for (let g = 0; g < 150; g++) {
    const s = newMatch({}, r);
    for (let i = 0; i < 400 && s.phase !== 'matchEnd'; i++) {
      for (const seat of [0, 1, 2, 3] as Seat[]) {
        const v = viewFor(s, seat);
        const { hand, aside, legal, history, trick, known, lastTrick, ...rest } = v;
        assert.ok(!('hands' in rest) && !('stock' in rest) && !('singleSaid' in rest));
        const inPlay = new Set(known.map((k) => k.card));
        for (const o of [0, 1, 2, 3]) if (o !== seat) for (const x of s.hands[o]) {
          assert.ok(!hand.includes(x) && !legal.includes(x) && aside !== x);
          assert.ok(!history.some((p) => p.card === x) && !trick.some((p) => p.card === x));
          assert.ok(!lastTrick || !lastTrick.plays.some((p) => p.card === x));
        }
        for (const x of inPlay) assert.ok(s.shown, `card ${x} is known before trump is shown`);
        if (!s.shown && seat !== s.bidder && s.mode) {
          assert.equal(v.trump, null);
          if (s.mode !== 'seventh') assert.equal(v.mode, null);
        }
        checked++;
      }
      randomMove(s, r);
    }
  }
  assert.ok(checked > 10000);
});

export function randomMove(s: State, r: () => number): Action {
  if (s.phase === 'handEnd') {
    act(s, 0, { t: 'next' }, r);
    return { t: 'next' };
  }
  const pick = <T,>(a: T[]): T => a[Math.floor(r() * a.length)];
  for (const seat of [0, 1, 2, 3] as Seat[]) if (canPair(s, seat) && r() < 0.7) act(s, seat, { t: 'pair' }, r);
  const seat = pick(actors(s));
  let a: Action;
  switch (s.phase) {
    case 'bid': a = r() < 0.4 && s.bid < 28 ? { t: 'bid', n: Math.max(16, s.bid + 1) } : { t: 'pass' }; break;
    case 'trump': a = pick<Action>([{ t: 'trump', mode: 'suit', suit: pick([0, 1, 2, 3]) as 0 }, { t: 'trump', mode: 'joker' }, { t: 'trump', mode: 'seventh' }]); break;
    case 'double': case 'redouble': a = r() < 0.3 ? { t: 'double' } : { t: 'pass' }; break;
    case 'single': a = r() < 0.04 ? { t: 'single' } : { t: 'pass' }; break;
    default: a = viewFor(s, seat).canAsk && r() < 0.4 ? { t: 'ask' } : { t: 'play', card: pick(legalCards(s, seat)) };
  }
  act(s, seat, a, r);
  return a;
}

test('3000 random matches: totals add up and nothing gets stuck', () => {
  const r = seeded(123);
  let hands = 0;
  const seen = new Set<string>();
  for (let g = 0; g < 3000; g++) {
    const s = newMatch({ lastTrick: g % 2 === 0 }, r, (g % 4) as Seat);
    let steps = 0;
    while (s.phase !== 'matchEnd') {
      const before = s.phase;
      randomMove(s, r);
      if (s.pair !== null) seen.add('pair');
      if (s.single !== null) seen.add('single');
      if (s.mode) seen.add(s.mode + s.stake);
      if (before === 'play' && (s.phase === 'handEnd' || (s.phase as string) === 'matchEnd')) {
        hands++;
        if (s.single === null) {
          assert.equal(s.points[0] + s.points[1], s.rules.lastTrick ? 29 : 28);
          assert.equal(s.result!.won, s.points[teamOf(s.bidder!)] >= s.target);
        }
        assert.ok(s.target >= 16 && s.target <= 28);
      }
      assert.ok(++steps < 20000, 'stuck');
    }
    assert.ok(Math.max(...s.scores.map(Math.abs)) >= 6);
  }
  assert.ok(hands > 9000);
  for (const k of ['pair', 'single', 'suit1', 'suit2', 'suit4', 'joker1', 'seventh1', 'seventh4']) assert.ok(seen.has(k), k);
});

test('the fast simulator matches the engine move for move', () => {
  const r = seeded(321);
  const mask = (h: number[]) => h.reduce((m, x) => m | (1 << x), 0);
  let compared = 0;
  for (let g = 0; g < 800; g++) {
    const s = newMatch({ lastTrick: g % 3 === 0 }, r);
    let sim: Sim | null = null;
    while (s.phase !== 'matchEnd') {
      if (s.phase !== 'play') {
        sim = null;
        randomMove(s, r);
        continue;
      }
      if (!sim) {
        sim = new Sim();
        s.hands.forEach((h, i) => (sim!.h[i] = mask(h)));
        Object.assign(sim, { turn: s.turn, trump: s.trump, shown: s.shown, aside: s.aside ?? -1, bidder: s.bidder, target: s.target, single: s.single ?? -1, lastRule: s.rules.lastTrick });
      }
      const seat = s.turn;
      const legal = legalCards(s, seat);
      assert.equal(sim.legal(), mask(legal));
      const ask = viewFor(s, seat).canAsk;
      assert.equal(sim.mayAsk(), ask);
      if (ask && r() < 0.5) {
        act(s, seat, { t: 'ask' }, r);
        sim.ask();
        continue;
      }
      const card = legal[Math.floor(r() * legal.length)];
      act(s, seat, { t: 'play', card }, r);
      sim.play(card);
      for (const p of [0, 1, 2, 3] as Seat[]) if (s.phase === 'play' && !s.trick.length && canPair(s, p)) act(s, p, { t: 'pair' }, r);
      assert.deepEqual([sim.p0, sim.p1], s.points);
      assert.equal(sim.target, s.target);
      assert.equal(sim.over, s.phase !== 'play');
      if (!sim.over) assert.equal(sim.turn, s.turn);
      compared++;
    }
  }
  assert.ok(compared > 50000);
});
