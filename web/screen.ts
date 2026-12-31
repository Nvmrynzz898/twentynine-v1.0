// The centre screen: an LED sign that announces the big moments of a game, with confetti for wins.
import { NO_TRUMP, SUITS, teamOf } from '../engine/rules';
import { View } from '../engine/state';
import { $, esc, icon } from './dom';

export interface Moment {
  title: string;
  sub: string;
  suit?: number;
  tone?: 'good' | 'bad';
  confetti?: number; // pieces
  ms?: number; // time on show
}

const SHOW = 2000; // bots wait as long for each moment: NEWS_DELAY in engine/table.ts
const signed = (n: number): string => `${n < 0 ? '−' : '+'}${Math.abs(n)}`;
const ended = (v: View): boolean => v.phase === 'handEnd' || v.phase === 'matchEnd';

/** What there is to announce about the step from one view to the next. `who` names a seat. */
export function moments(old: View | null, v: View, who: (seat: number) => string): Moment[] {
  if (!old || old.handNo !== v.handNo) return [];
  if (v.phase === 'bid') return old.phase === 'bid' ? [] : [{ title: 'Redeal', sub: old.phase === 'play' ? 'Trump was never opened. Bid again' : 'Seventh card needs two more of its suit. Bid again', tone: 'bad' }];
  const list: Moment[] = [];
  if (v.single !== null && old.single === null) {
    list.push({ title: 'Single hand', sub: `${who(v.single)} ${v.single === v.seat ? 'play' : 'plays'} alone` });
  } else if (v.phase === 'play' && v.shown && !old.shown) {
    list.push({ title: v.trump === NO_TRUMP ? 'No trump' : SUITS[v.trump!], sub: 'Trump revealed', suit: v.trump! });
  }
  if (v.stake > old.stake) {
    list.push(v.stake === 4
      ? { title: 'Redoubled', sub: 'This set is worth 4' }
      : { title: 'Doubled', sub: `${who(v.doubler!)} doubled. This set is worth 2` });
  }
  if (v.pair !== null && old.pair === null) list.push(pairMoment(old, v, who(v.pair)));
  if (ended(v) && !ended(old)) list.push(endMoment(v));
  return list;
}

function pairMoment(old: View, v: View, name: string): Moment {
  const change = v.target - old.target; // 0 when the target is already at its limit
  const none = teamOf(v.pair!) === teamOf(v.bidder!) ? '−0' : '+0';
  const side = teamOf(v.bidder!) === teamOf(v.seat) ? 'We' : 'They';
  return {
    title: `Pair ${change ? signed(change) : none}`,
    sub: `${name} ${v.pair === v.seat ? 'have' : 'has'} king and queen. ${side} now need ${v.target}`,
    tone: teamOf(v.pair!) === teamOf(v.seat) ? 'good' : 'bad',
  };
}

function endMoment(v: View): Moment {
  const r = v.result!;
  const mine = teamOf(v.seat);
  const match = v.phase === 'matchEnd';
  const won = match ? v.winner === mine : r.won === (r.team === mine);
  const score = `${r.team === mine ? 'Us' : 'Them'} ${signed(r.won ? r.value : -r.value)}`;
  return {
    title: `${match ? 'Match' : 'Set'} ${won ? 'won' : 'lost'}`,
    sub: r.full ? `Full hand! ${score}` : score,
    tone: won ? 'good' : 'bad',
    confetti: won ? (match ? 220 : 90) : 0,
    ms: match ? 4250 : 2900,
  };
}

/** Ends the moment on show, if there is one. */
export let cut: () => void = () => {};

/** Show moments one after another, for as long as the same game is on. */
export async function flash(list: Moment[], same: () => boolean): Promise<void> {
  for (const m of list) {
    if (!same()) return;
    $('board').className = `on ${m.tone ?? ''}`;
    $('boardTitle').innerHTML = `${m.suit !== undefined && m.suit !== NO_TRUMP ? icon(m.suit) : ''}<span>${esc(m.title)}</span>`;
    $('boardSub').textContent = m.sub;
    if (m.confetti) confetti(m.confetti);
    await new Promise<void>((done) => {
      cut = done;
      setTimeout(done, m.ms ?? SHOW);
    });
    $('board').className = '';
  }
}

const COLORS = ['#f0bf4c', '#fffdf5', '#c3202f', '#3fb488', '#4a90e2'];
const FALL = 2.6; // in units of 1.33 seconds
let falling = 0;

function confetti(count: number): void {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const el = $<HTMLCanvasElement>('confetti');
  const w = (el.width = el.clientWidth);
  const h = (el.height = el.clientHeight);
  const c = el.getContext('2d')!;
  // Every piece bursts out from the sign, then falls.
  const bits = Array.from({ length: count }, (_, i) => ({
    vx: (Math.random() - 0.5) * w * 1.5,
    vy: -(0.35 + Math.random() * 0.75) * h,
    turn: Math.random() * 6,
    size: 5 + Math.random() * 6,
    color: COLORS[i % COLORS.length],
  }));
  const start = performance.now();
  const frame = (now: number): void => {
    const t = Math.max(0, now - start) / 1330;
    c.clearRect(0, 0, w, h);
    if (t > FALL) return;
    c.globalAlpha = Math.min(1, (FALL - t) * 2);
    for (const b of bits) {
      c.save();
      c.translate(w / 2 + b.vx * t * (1 - t * 0.15), h * 0.42 + b.vy * t + h * 0.62 * t * t);
      c.rotate(b.turn + t * 5);
      c.fillStyle = b.color;
      c.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2);
      c.restore();
    }
    falling = requestAnimationFrame(frame);
  };
  cancelAnimationFrame(falling);
  falling = requestAnimationFrame(frame);
}
