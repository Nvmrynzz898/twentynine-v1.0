// Bot-only matches. Usage: npx tsx tests/arena.ts [matches] [hard|simple] [strength] [team 1 tuning] [team 0 tuning]
// Team 0 is always the hard bot. The second argument picks team 1.
import { seeded, teamOf } from '../engine/rules';
import { act, actors, newMatch, viewFor } from '../engine/state';
import { Thinker, TUNING } from '../bots/hard';
import { simpleMove } from '../bots/simple';

const matches = Number(process.argv[2] ?? 200);
const foe = process.argv[3] ?? 'simple';
const strength = Number(process.argv[4] ?? 1);
// Optional: tuning for team 1 as JSON, to compare two settings of the hard bot.
const other = { ...TUNING, ...JSON.parse(process.argv[5] ?? '{}') };
const mine = { ...TUNING, ...JSON.parse(process.argv[6] ?? '{}') };

let wins = 0;
let hands = 0;
let made = 0;
let singles = 0;
let singlesMade = 0;
let worst = 0;
let spent = 0;
let moves = 0;
const stakes: Record<number, number> = { 1: 0, 2: 0, 4: 0 };
const modes: Record<string, number> = {};
const madeAt: Record<number, [number, number]> = {};
let redeals = 0;
let pairs = 0;
let full = 0;

for (let g = 0; g < matches; g++) {
  const rand = seeded(1000 + g);
  const s = newMatch({}, rand, (g % 4) as 0);
  let guard = 0;
  while (s.phase !== 'matchEnd') {
    if (++guard > 20000) throw new Error('stuck');
    if (s.phase === 'handEnd') {
      act(s, 0, { t: 'next' }, rand);
      continue;
    }
    const seat = actors(s)[0];
    const v = viewFor(s, seat);
    let a;
    if (teamOf(seat) === 0 || foe === 'hard') {
      const t0 = performance.now();
      a = new Thinker(v, rand, strength, teamOf(seat) ? other : mine).run();
      const ms = performance.now() - t0;
      worst = Math.max(worst, ms);
      spent += ms;
      moves++;
    } else a = simpleMove(v);
    const dealer = s.dealer;
    act(s, seat, a, rand); // throws on any illegal move
    if (a.t === 'pass' && s.dealer !== dealer) redeals++;
    if (s.result && s.phase !== 'play') {
      hands++;
      if (s.pair !== null) pairs++;
      if (s.result.full) full++;
      if (s.result.kind === 'single') {
        singles++;
        if (s.result.won) singlesMade++;
      } else {
        stakes[s.stake]++;
        modes[s.mode!] = (modes[s.mode!] ?? 0) + 1;
        const m = (madeAt[s.bid] ??= [0, 0]);
        m[1]++;
        if (s.result.won) {
          m[0]++;
          made++;
        }
      }
    }
  }
  if (s.winner === 0) wins++;
}
console.log(`hard vs ${foe}: ${wins}/${matches} matches won (${((100 * wins) / matches).toFixed(1)}%)`);
console.log({ hands, bidsMade: `${((100 * made) / (hands - singles)).toFixed(0)}%`, singles, singlesMade, redeals, pairs, full, stakes, modes });
console.log('made by bid:', Object.entries(madeAt).map(([b, [m, n]]) => `${b}: ${m}/${n}`).join('  '));
console.log(`time per move: average ${(spent / moves).toFixed(1)} ms, worst ${worst.toFixed(0)} ms`);
