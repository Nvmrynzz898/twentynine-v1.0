// The table: draws a View and turns taps into actions. Solo and online games share it.
import {
  DEFAULT_RULES, NO_TRUMP, RANKS, Rules, SUITS, Seat, nameOf, partnerOf, pointsOf, secureRandom,
  strengthOf, suitOf, teamOf, trickWinner,
} from '../engine/rules';
import { Action, State, View, act, actors, minBid, newMatch, viewFor } from '../engine/state';
import { Thinker } from '../bots/hard';
import { BOTS, Saved } from '../engine/table';
import { AVATARS } from './avatars';
import * as pals from './friends';
import { host, join } from '#net'; // web/net.ts, or a stub in the solo page

declare const ONLINE: boolean; // set by the build

interface Player { name: string; bot: boolean; on: boolean; avatar: number | null }
interface Bot { name: string; avatar: number }
interface Session { send(a: Action): void; leave(): void }

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const store = {
  get<T>(k: string): T | null {
    try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; }
  },
  set(k: string, v: unknown): void {
    try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ }
  },
};

// In the Android app the page is a local copy, so links must name the public one.
const PAGE = 'https://nvmrynzz898.github.io/twentynine-v1.0/';
const phone = (window as any).Capacitor;
const inApp = !!phone?.isNativePlatform?.();

const picture = (p: { name: string; avatar: number | null }): string =>
  `<span class="av" aria-hidden="true">${p.avatar === null ? esc([...p.name][0] ?? '?') : AVATARS[p.avatar]?.svg ?? ''}</span>`;

// ---------- Cards ----------
const PATHS = [
  'M12 1C9 6 2 9 2 15a5 5 0 0 0 8.6 3.4L9 23h6l-1.600-4.600A5 5 0 0 0 22 15C22 9 15 6 12 1Z',
  'M12 22C6 16 1.500 12 1.500 7.500A5.500 5.500 0 0 1 12 5a5.500 5.500 0 0 1 10.500 2.500C22.500 12 18 16 12 22Z',
  'M12 1.500a5 5 0 0 0-4.300 7.500A5 5 0 1 0 10.700 17L9 23h6l-1.700-6a5 5 0 1 0 3-8A5 5 0 0 0 12 1.500Z',
  'M12 1 20.500 12 12 23 3.500 12Z',
];
const icon = (s: number): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[s]}"/></svg>`;
const face = (c: number): string => {
  const s = suitOf(c), r = RANKS[strengthOf(c)];
  const middle = 'JQK'.includes(r) ? `<span class="f"><b>${r}</b></span>` : `<span class="m">${icon(s)}</span>`;
  return `<span class="r">${r}</span><span class="s">${icon(s)}</span>${middle}<span class="d">${'<i></i>'.repeat(pointsOf(c))}</span>`;
};
const color = (s: number): string => (s === 1 || s === 3 ? 'red' : '');
const cardHtml = (c: number, cls = ''): string =>
  `<div class="c ${color(suitOf(c))} ${cls}" role="img" aria-label="${nameOf(c)}">${face(c)}</div>`;

// ---------- Drawing ----------
let session: Session | null = null;
let players: Player[] = [];
let shownView: View | null = null;
let busy = false; // a finished trick is on show
let wish = 0; // the bid on the stepper
let toastTimer = 0;
let dealt = false; // new cards just arrived
let flown = ''; // the last card that slid to the table
let peek = 0; // timer while the last hand is on show

function screen(which: 'home' | 'lobby' | 'table'): void {
  $('home').hidden = which !== 'home';
  $('lobby').hidden = which !== 'lobby';
  for (const id of ['top', 'mid', 'me']) $(id).hidden = which !== 'table';
  $('quit').hidden = which !== 'table';
  $('back').hidden = which !== 'lobby';
  if (which !== 'table') $<HTMLDialogElement>('sure').close();
}

function toast(text: string): void {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('on'), 2400);
}

const who = (v: View, seat: number): string => (seat === v.seat ? 'You' : players[seat]?.name ?? 'Player');
const trumpName = (t: number): string => (t === NO_TRUMP ? 'No trump' : SUITS[t]);

// ---------- Centre screen ----------
interface Moment { title: string; sub: string; tone?: 'good' | 'bad'; suit?: number; confetti?: number; ms?: number }
const signed = (n: number): string => `${n < 0 ? '−' : '+'}${Math.abs(n)}`;

/** What the centre screen has to say about the step from one view to the next. */
function moments(old: View | null, v: View): Moment[] {
  if (!old || old.handNo !== v.handNo) return [];
  const list: Moment[] = [];
  const mine = teamOf(v.seat);
  if (v.single !== null && old.single === null) list.push({ title: 'Single hand', sub: `${who(v, v.single)} ${v.single === v.seat ? 'play' : 'plays'} alone` });
  else if (v.phase === 'play' && v.shown && !old.shown) list.push({ title: trumpName(v.trump!), sub: 'Trump revealed', suit: v.trump! });
  if (v.stake > old.stake) list.push(v.stake === 4 ? { title: 'Redoubled', sub: 'This set is worth 4' } : { title: 'Doubled', sub: `${who(v, v.doubler!)} doubled. This set is worth 2` });
  if (v.pair !== null && old.pair === null) {
    const up = teamOf(v.pair) !== teamOf(v.bidder!);
    const change = v.target - old.target;
    list.push({
      title: `Pair ${change ? signed(change) : up ? '+0' : '−0'}`, tone: teamOf(v.pair) === mine ? 'good' : 'bad',
      sub: `${who(v, v.pair)} ${v.pair === v.seat ? 'have' : 'has'} king and queen. ${teamOf(v.bidder!) === mine ? 'We' : 'They'} now need ${v.target}`,
    });
  }
  const over = (p: string): boolean => p === 'handEnd' || p === 'matchEnd';
  if (over(v.phase) && !over(old.phase)) {
    const r = v.result!;
    const good = r.won === (r.team === mine);
    const score = `${r.team === mine ? 'Us' : 'Them'} ${signed(r.won ? r.value : -r.value)}`;
    if (v.phase === 'matchEnd') {
      const won = v.winner === mine;
      list.push({ title: won ? 'Match won' : 'Match lost', sub: `${r.full ? 'Full hand. ' : ''}${score}`, tone: won ? 'good' : 'bad', confetti: won ? 220 : 0, ms: 3200 });
    } else list.push({ title: good ? 'Set won' : 'Set lost', sub: `${r.full ? 'Full hand! ' : ''}${score}`, tone: good ? 'good' : 'bad', confetti: good ? 90 : 0, ms: 2200 });
  }
  return list;
}

let cut: () => void = () => {}; // ends the moment on show
/** Show moments one after another. A tap anywhere moves on, and never waits for the screen. */
async function flash(list: Moment[], g: number): Promise<void> {
  for (const m of list) {
    if (g !== game) return;
    $('board').className = `on ${m.tone ?? ''}`;
    $('boardTitle').innerHTML = `${m.suit !== undefined && m.suit < 4 ? icon(m.suit) : ''}<span>${esc(m.title)}</span>`;
    $('boardSub').textContent = m.sub;
    if (m.confetti) confetti(m.confetti);
    await new Promise<void>((r) => {
      cut = r;
      setTimeout(r, m.ms ?? 1500);
    });
    $('board').className = '';
  }
}

let party = 0;
function confetti(count: number): void {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const el = $<HTMLCanvasElement>('confetti');
  const w = (el.width = el.clientWidth), h = (el.height = el.clientHeight);
  const c = el.getContext('2d')!;
  const colors = ['#f0bf4c', '#fffdf5', '#c3202f', '#3fb488', '#4a90e2'];
  const bits = Array.from({ length: count }, (_, i) => ({
    x: w / 2, y: h * 0.42, vx: (Math.random() - 0.5) * w * 1.5, vy: -(0.35 + Math.random() * 0.75) * h, turn: Math.random() * 6, size: 5 + Math.random() * 6, color: colors[i % 5],
  }));
  const start = performance.now();
  cancelAnimationFrame(party);
  const frame = (now: number): void => {
    const t = Math.max(0, now - start) / 1000;
    c.clearRect(0, 0, w, h);
    if (t > 2.6) return;
    c.globalAlpha = Math.min(1, (2.6 - t) * 2);
    for (const b of bits) {
      c.save();
      c.translate(b.x + b.vx * t * (1 - t * 0.15), b.y + b.vy * t + h * 0.62 * t * t);
      c.rotate(b.turn + t * 5);
      c.fillStyle = b.color;
      c.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2);
      c.restore();
    }
    party = requestAnimationFrame(frame);
  };
  party = requestAnimationFrame(frame);
}

function sixes(id: string, label: string, n: number): void {
  const pips = Array.from({ length: 6 }, (_, i) => `<i class="${i < Math.abs(n) ? (n > 0 ? 'up' : 'dn') : ''}"></i>`).join('');
  $(id).innerHTML = `<span class="pips" aria-hidden="true">${pips}</span><span>${label}<b>${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}</b></span>`;
}

function draw(v: View, trickOverride?: View['lastTrick']): void {
  const mine = teamOf(v.seat);
  sixes('them', 'Them', v.scores[mine ? 0 : 1]);
  sixes('us', 'Us', v.scores[mine]);

  // Contract
  let deal = '<b>Bidding</b>';
  if (v.phase === 'bid') deal += v.bid ? `High bid ${v.bid}` : 'Starts at 16';
  else if (v.single !== null) deal = `<b>Single hand</b>${esc(who(v, v.single))}`;
  else {
    const t = v.trump === null ? 'trump hidden' : v.trump === NO_TRUMP ? 'no trump' : `${icon(v.trump)} ${SUITS[v.trump]}${v.shown ? '' : ' (hidden)'}`;
    const [us, them] = [v.points[mine], v.points[mine ? 0 : 1]];
    deal = `<b role="img" aria-label="Points this hand: them ${them}, us ${us}"><span>${them}</span><i>pts</i><span>${us}</span></b>${teamOf(v.bidder!) === mine ? 'We' : 'They'} need ${v.target}<br>${t}${v.stake > 1 ? `, ×${v.stake}` : ''}`;
  }
  $('deal').innerHTML = deal;

  // Seats. The next player sits on the right, so play runs anticlockwise.
  const showing = trickOverride ? -1 : v.turn;
  const live = v.phase !== 'handEnd' && v.phase !== 'matchEnd' && v.phase !== 'single';
  for (const [id, off] of [['e', 1], ['n', 2], ['w', 3]] as const) {
    const s = (v.seat + off) & 3;
    const p = players[s];
    let say = v.phase === 'bid' ? (v.passed[s] ? 'Pass' : v.bids[s] ? `Bid ${v.bids[s]}` : '') : s === v.bidder && v.single === null ? `Bid ${v.bid}` : '';
    if (v.single !== null) say = s === v.single ? 'Alone' : s === partnerOf(v.single) ? 'Sits out' : '';
    if (off === 2 && !say) say = 'Your partner';
    if (p && !p.bot && !p.on) say = 'Away';
    const el = $(id);
    el.className = `seat${live && showing === s ? ' on' : ''}`;
    el.innerHTML = `<span class="who">${p ? picture(p) : ''}${esc(p?.name ?? '')}</span><span class="minis" aria-label="${v.counts[s]} cards">${'<i></i>'.repeat(v.counts[s])}</span><span class="say">${say}</span>`;
  }

  // Trick
  const last = !trickOverride && peek ? v.lastTrick : null; // looking back at the last hand
  const plays = (trickOverride ?? last)?.plays ?? v.trick;
  const card = `${v.handNo} ${v.dealer} ${v.history.length}`;
  const fresh = !last && card !== flown;
  if (!last) flown = card;
  const best = trickOverride ?? last ? (trickOverride ?? last)!.winner : plays.length ? trickWinner(plays) : -1;
  $('pile').className = trickOverride ? `sweep${(best - v.seat + 4) & 3}` : last ? 'old' : '';
  $('pile').innerHTML = plays.map((p, i) =>
    cardHtml(p.card, `p${(p.seat - v.seat + 4) & 3}${fresh && i === plays.length - 1 ? ' new' : ''}${p.seat === best && (trickOverride || plays.length > 1) ? ' win' : ''}`)).join('');

  drawHand(v, !!trickOverride);
  drawPanel(v, !!trickOverride);
  if (last) {
    $('say').textContent = `Last hand: ${who(v, last.winner)} won, ${last.points} point${last.points === 1 ? '' : 's'}`;
    $('say').className = '';
  }
  $('last').hidden = !v.lastTrick || !!trickOverride;
  $('last').setAttribute('aria-pressed', String(!!last));
  $('skip').hidden = !v.canSkip || !!trickOverride;
}
/** Look back at the last hand for three seconds, or stop looking. */
function look(on: boolean): void {
  clearTimeout(peek);
  peek = on ? window.setTimeout(() => look(false), 3000) : 0;
  if (shownView && !busy) draw(shownView);
}

function drawHand(v: View, locked: boolean): void {
  const hand = v.hand.slice().sort((a, b) => suitOf(a) - suitOf(b) || b - a);
  const myTurn = v.phase === 'play' && v.turn === v.seat && !locked;
  const out = v.single !== null && v.seat === partnerOf(v.single);
  const html = hand.map((c) => {
    const ok = myTurn && v.legal.includes(c);
    return `<span class="slot"><button class="c ${color(suitOf(c))}${(myTurn && !ok) || out ? ' off' : ''}" data-card="${c}" aria-label="${nameOf(c)}" ${ok ? '' : 'aria-disabled="true"'}>${face(c)}</button></span>`;
  });
  if (v.aside !== null) html.push(`<span class="slot aside" title="Your seventh card">${cardHtml(v.aside, 'off')}</span>`);
  const el = $('hand');
  const focused = (document.activeElement as HTMLElement | null)?.dataset?.card;
  el.className = dealt ? 'deal' : '';
  el.innerHTML = html.join('');
  if (focused) el.querySelector<HTMLElement>(`[data-card="${focused}"]`)?.focus();
}
const button = (a: Action | string, label: string, cls = ''): string =>
  `<button class="${cls}" data-act='${typeof a === 'string' ? a : JSON.stringify(a)}'>${label}</button>`;

const bidWord = (v: View): string => (wish === v.bid ? 'Match' : 'Bid');

function drawPanel(v: View, locked: boolean): void {
  const myTurn = v.turn === v.seat;
  let say = '';
  let html = '';
  let mine = myTurn;
  if (v.phase === 'bid') {
    if (myTurn) {
      const low = minBid(v, v.seat);
      wish = Math.min(28, Math.max(wish, low));
      say = v.bid ? `${who(v, v.bidder!)} has ${v.bid}. ${low === v.bid ? 'Match it, go higher' : 'Go higher'} or pass.` : 'Your bid';
      html = `${button('less', '−')}<output>${wish}</output>${button('more', '+')}${button('bid', bidWord(v), 'go')}${button({ t: 'pass' }, 'Pass')}`;
    } else say = `${who(v, v.turn)} is bidding`;
  } else if (v.phase === 'trump') {
    if (myTurn) {
      say = `You won the bid at ${v.bid}. Pick the hidden trump.`;
      html = [0, 1, 2, 3].map((s) => button({ t: 'trump', mode: 'suit', suit: s as 0 }, `${icon(s)} ${SUITS[s]}`, `st ${color(s)}`)).join('');
      if (v.rules.seventh) html += button({ t: 'trump', mode: 'seventh' }, 'Seventh card');
      if (v.rules.joker) html += button({ t: 'trump', mode: 'joker' }, 'Joker (no trump)');
    } else say = `${who(v, v.turn)} is picking the trump`;
  } else if (v.phase === 'double' || v.phase === 'redouble') {
    const re = v.phase === 'redouble';
    if (myTurn) {
      say = re ? `They doubled your ${v.bid}. Redouble?` : `${who(v, v.bidder!)} bid ${v.bid}. Double it?`;
      html = button({ t: 'pass' }, re ? 'No redouble' : 'No double', 'go') + button({ t: 'double' }, re ? 'Redouble' : 'Double');
    } else say = `${who(v, v.turn)} is deciding on a ${v.phase}`;
  } else if (v.phase === 'single') {
    mine = !v.saidSingle;
    if (mine) {
      say = 'Could you win all eight tricks alone?';
      html = button({ t: 'pass' }, 'Play normally', 'go') + button({ t: 'single' }, 'Single hand');
    } else say = 'Waiting for the others';
  } else if (v.phase === 'play') {
    if (locked) {
      const t = v.lastTrick!;
      say = `${who(v, t.winner)} won the trick${t.points ? `: ${t.points} point${t.points > 1 ? 's' : ''}` : ''}`;
      mine = false;
    } else {
      say = myTurn ? (v.mustTrump && v.trump! < 4 ? `Trump is ${SUITS[v.trump!]}. Play your card.` : v.trick.length ? 'Your turn' : 'You lead') : `${who(v, v.turn)} to play`;
      if (v.canAsk) html += button({ t: 'ask' }, 'Show trump', 'go');
    }
  } else {
    const r = v.result!;
    const ours = r.team === teamOf(v.seat);
    const good = r.won === ours;
    const side = ours ? 'We' : 'They';
    const text = r.kind === 'single' ? `${side} ${r.won ? 'won all eight tricks alone' : 'lost a trick in a single hand'}.` : `${side} needed ${r.target} and took ${r.points[r.team]}.`;
    const over = v.phase === 'matchEnd';
    const title = over ? (v.winner === teamOf(v.seat) ? 'We won the match' : 'They won the match') : r.full ? 'Full hand' : good ? 'Good hand' : 'Lost that one';
    html = `<div class="end"><h2>${title}</h2><p>${text} ${ours ? 'Us' : 'Them'} ${r.won ? '+' : '−'}${r.value}.</p>${over ? button('again', 'New match', 'go') : button({ t: 'next' }, 'Next hand', 'go')}</div>`;
    mine = false;
  }
  $('say').textContent = say;
  $('say').className = mine ? 'mine' : '';
  $('panel').innerHTML = html;
}

// Views queue up, so a finished trick always stays visible for a moment.
let queue: Promise<void> = Promise.resolve();
let game = 0;
function show(v: View): Promise<void> {
  const g = game;
  return (queue = queue.then(async () => {
    if (g !== game) return;
    const old = shownView;
    if (v.phase === 'bid' && old?.handNo !== v.handNo) toast(`Hand ${v.handNo}. ${who(v, v.dealer)} dealt.`);
    clearTimeout(peek);
    peek = 0;
    const n = v.tricks[0] + v.tricks[1];
    if (old && old.handNo === v.handNo && n > old.tricks[0] + old.tricks[1]) {
      busy = true;
      draw({ ...v, phase: 'play' }, v.lastTrick);
      await wait(1150);
      busy = false;
      if (g !== game) return;
    }
    if (v.phase !== 'bid' || old?.handNo !== v.handNo) wish = 0;
    shownView = v;
    dealt = !old || old.handNo !== v.handNo || old.dealer !== v.dealer || v.hand.length > old.hand.length + 1;
    draw(v);
    dealt = false;
    await flash(moments(old, v), g);
  }));
}

function begin(s: Session): void {
  game++;
  cut();
  queue = Promise.resolve();
  shownView = null;
  busy = false;
  session = s;
}

function home(): void {
  session?.leave();
  session = null;
  game++;
  cut();
  $('resume').hidden = !store.get('29-solo');
  screen('home');
  drawLive();
}

// ---------- Solo ----------
function solo(saved: State | null): void {
  let s = saved ?? newMatch(readRules(), secureRandom, Math.floor(secureRandom() * 4) as Seat);
  let alive = true;
  let running = false;
  let moves = 0; // mine, so a bot never acts on a table that has changed
  const save = (): void => store.set('29-solo', s.phase === 'matchEnd' ? null : s);
  players = myBots().map((b, i) => (i ? { ...b, bot: true, on: true } : { name: 'You', avatar: null, bot: false, on: true }));

  async function loop(): Promise<void> {
    if (running) return;
    running = true;
    while (alive) {
      save();
      await show(viewFor(s, 0));
      if (!alive) break;
      const bot = actors(s).find((i) => i !== 0);
      if (bot === undefined) break;
      const at = moves;
      const [a] = await Promise.all([think(viewFor(s, bot)), wait(s.phase === 'single' ? 60 : 620)]);
      if (!alive) break;
      if (at !== moves) continue; // I skipped while it was thinking
      s = act(s, bot, a, secureRandom);
    }
    running = false;
  }
  begin({
    send(a) {
      try { s = act(s, 0, a, secureRandom); } catch { return; }
      moves++;
      save();
      if (running) void show(viewFor(s, 0)); // the loop is still showing something, or a bot is thinking
      else void loop();
    },
    leave() { alive = false; },
  });
  screen('table');
  void loop();
}

/** Think in small slices, so the page never freezes. */
async function think(v: View): Promise<Action> {
  const t = new Thinker(v, Math.random);
  while (!t.done) {
    const stop = performance.now() + 8;
    while (!t.done && performance.now() < stop) t.step();
    if (!t.done) await wait(0);
  }
  return t.best();
}

// ---------- Online ----------
interface Room { t: 'room'; code: string; title: string; host: boolean; you: Seat; started: boolean; players: Player[] }
interface Pick { t: 'pick'; code: string; title: string; started: boolean; players: Player[]; taken?: boolean }
let room: Room | null = null;

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = (): string => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => LETTERS[b & 31]).join('');
const codeInLink = (): string | null => location.hash.toUpperCase().match(/^#([A-Z2-9]{8})$/)?.[1] ?? null;

/** Open the table named in the link: as its host if it was opened here, as a friend otherwise. */
function online(code: string): void {
  // The secret that lets this browser come back to its seat.
  const token = store.get<string>('29-me') ?? crypto.randomUUID();
  store.set('29-me', token);
  const me = { token, name: store.get<string>('29-name') ?? '' };
  const own = store.get<Saved>('29-table');
  let ended = false;
  const handlers = {
    message(m: any): void {
      if (ended) return;
      if (m.t === 'room') {
        room = m;
        players = m.players;
        if (m.host) pals.announce({ code: m.code, title: m.title, seats: players.map((p) => (p.bot ? null : p.name)) });
        pals.sitAt(m.code);
        if (!m.started) { screen('lobby'); lobby(); }
        else if (shownView && !busy) draw(shownView);
      } else if (m.t === 'pick') {
        screen('lobby');
        pickSeat(m);
      } else if (m.t === 'view') {
        screen('table');
        void show(m.view);
      } else if (m.t === 'bye') {
        gone(m.why);
      }
    },
    status(text: string): void {
      if (ended) return;
      $('net').textContent = text;
      $('net').hidden = !text;
    },
    keep: (r: Saved | null) => store.set('29-table', r),
  };
  let line: { tell(m: unknown): void; leave(): void } | null = null;
  begin({
    send: (a) => line?.tell(a.t === 'next' && shownView?.phase === 'matchEnd' ? { t: 'again' } : { t: 'act', a }),
    leave() {
      ended = true;
      line?.leave();
      room = null;
      editing = null;
      pals.announce(null);
      pals.sitAt(null);
      $('net').hidden = true;
      history.replaceState(null, '', location.pathname);
    },
  });
  lobbyTell = (m) => line?.tell(m);
  screen('lobby');
  $('lobby').innerHTML = '<h2>Joining the table…</h2>';
  line = own?.code === code ? host(own, me, handlers) : join(code, me, handlers);
}
let lobbyTell: (m: unknown) => void = () => {};

function gone(why: string): void {
  home();
  $('note').textContent = why;
}

/** A friend who opened the table chooses where to sit. */
function pickSeat(m: Pick): void {
  const typed = $<HTMLInputElement>('name')?.value ?? store.get<string>('29-name') ?? '';
  $('lobby').innerHTML = `<h2 class="big" style="font-size:36px">${esc(m.title)}</h2>
    <p>${m.taken ? 'That seat was just taken. Pick another.' : `Pick a free seat. Partners share a column.${m.started ? ' The match is on, and you take over from a bot.' : ''}`}</p>
    <label>Your name <input type="text" id="name" maxlength="14" autocomplete="nickname" value="${esc(typed)}"></label>
    <div class="seats" id="pick">${m.players.map((p, s) => p.bot
      ? `<button data-take="${s}">Free seat<small>Sit here</small></button>`
      : `<div>${picture(p)}<span>${esc(p.name)}</span></div>`).join('')}</div>`;
}

function lobby(): void {
  const r = room!;
  if (!$('seats')) {
    $('lobby').innerHTML = `<h2 class="big" style="font-size:36px" id="titled"></h2>
      <p>${r.host ? 'Friends see this table in their app, or send them the link. Keep this page open: the game runs here.' : 'The host starts the game.'}</p>
      ${r.host ? `<label>Table name <input type="text" id="title" maxlength="24" autocomplete="off" value="${esc(r.title)}"></label>` : ''}
      <div class="row">${r.host ? '<button class="go" data-lobby="start">Start game</button>' : ''}<button data-lobby="share">Share link</button></div>
      <div class="seats" id="seats"></div><div id="edit"></div>
      <label>Your name <input type="text" id="name" maxlength="14" autocomplete="nickname" value="${esc(r.players[r.you].name)}"></label>`;
  }
  $('titled').textContent = r.title;
  $('seats').innerHTML = seatList(r);
  if (editing !== null && !r.players[editing].bot) edit(null, 'edit'); // someone sat there
}
function seatList(r: Room): string {
  // Partners share a column.
  return r.players.map((p, s) => {
    const side = s === r.you ? 'You' : teamOf(s) === teamOf(r.you) ? 'Your team' : 'Other team';
    const tools = p.bot ? `${r.host ? `<button class="small" data-edit="${s}">Edit</button>` : ''}<button class="small" data-sit="${s}">Sit</button>`
      : s === r.you ? '' : bondButton(p.name);
    return `<div${p.bot ? '' : ' data-who'}>${picture(p)}<span>${esc(p.name)}</span><small>${p.bot ? `Bot. ${side}` : side}</small><span class="row">${tools}</span></div>`;
  }).join('');
}

// ---------- Bots ----------
let editing: number | null = null; // seat of the bot in the edit box
let editPic = 0;
/** My own bots, by seat. They fill solo games and new tables. */
function myBots(): Bot[] {
  const own = store.get<(Bot | null)[]>('29-bots');
  return BOTS.map((b, i) => own?.[i] ?? b);
}
/** Open the edit box for one bot in the element `box`, or close it. */
function edit(seat: number | null, box: string, b?: Bot): void {
  editing = seat;
  if (seat === null || !b) return void ($(box).innerHTML = '');
  editPic = b.avatar;
  $(box).innerHTML = `<div class="edit"><label>Bot’s name <input type="text" id="botName" maxlength="14" autocomplete="off" value="${esc(b.name)}"></label>
    <div class="avs">${AVATARS.map((a, i) => `<button data-pic="${i}" aria-label="${a.name}" aria-pressed="${i === editPic}">${a.svg}</button>`).join('')}</div>
    <div class="row"><button class="go" data-save>Save</button></div></div>`;
  $(box).scrollIntoView({ block: 'nearest' });
}
/** Handle a tap in the edit box. True when it was one. */
function editTap(b: HTMLElement, box: string, save: (seat: number, bot: Bot) => void): boolean {
  if (b.dataset.pic) {
    editPic = Number(b.dataset.pic);
    for (const x of $(box).querySelectorAll<HTMLElement>('[data-pic]')) x.setAttribute('aria-pressed', String(x === b));
  } else if (b.dataset.save !== undefined && editing !== null) {
    save(editing, { name: $<HTMLInputElement>('botName').value.trim(), avatar: editPic });
    edit(null, box);
  } else return false;
  return true;
}
function drawBots(): void {
  $('bots').innerHTML = myBots().map((b, s) => (s ? `<button data-edit="${s}">${picture(b)}<span>${esc(b.name)}</span></button>` : '')).join('');
}

// ---------- Friends ----------
const LABEL = { add: 'Add friend', accept: 'Accept friend', sent: 'Request sent', friend: 'Friend' };
function bondButton(name: string): string {
  const b = pals.bond(name);
  if (b === 'add' || b === 'accept') return `<button class="small" data-bond="${b === 'add' ? 'ask' : 'accept'}" data-name="${esc(name)}">${LABEL[b]}</button>`;
  return b ? `<small>${LABEL[b]}</small>` : '';
}
const row = (title: string, small: string, tools: string): string => `<div><span><b>${esc(title)}</b>${small && `<small>${esc(small)}</small>`}</span>${tools}</div>`;
const bondTool = (t: string, name: string, label: string): string => `<button class="small" data-bond="${t}" data-name="${esc(name)}">${label}</button>`;

/** The home screen's list: requests, open tables, friends. */
function drawLive(): void {
  if (!pals.hasServer) return;
  const k = pals.known;
  const open = $('live').querySelector('details')?.open;
  $('live').innerHTML = !k ? `<p>${pals.trouble || (store.get('29-name') ? '' : 'Enter your name to see your friends’ tables.')}</p>` : `<div class="live">
    ${k.asks.map((n) => row(n, 'Wants to be friends', bondTool('accept', n, 'Accept') + bondTool('refuse', n, 'No'))).join('')}
    ${k.tables.map((t) => row(t.title, '', t.seats.includes(null) || t.seats.includes(k.name) ? `<button class="go" data-table="${esc(t.code)}">Join</button>` : '<small>Full</small>')).join('')}</div>
    ${k.tables.length ? '' : `<p>${k.friends.length ? 'No live tables right now.' : 'Add friends when you share a table. Their live tables then show here.'}</p>`}
    ${k.friends.length ? `<details${open ? ' open' : ''}><summary>Friends</summary><div class="live">${k.friends.map((f) => row(f.name, f.on ? 'Online' : '', bondTool('drop', f.name, 'Remove'))).join('')}</div></details>` : ''}`;
}
/** Others at my table, in the menu during play. */
function drawFolk(): void {
  const names = room ? room.players.filter((p, i) => !p.bot && i !== room!.you && pals.bond(p.name)).map((p) => p.name) : [];
  $('folk').innerHTML = names.length ? `<h3>At this table</h3><div class="live">${names.map((n) => row(n, '', bondButton(n))).join('')}</div>` : '';
}
function bondTap(b: HTMLElement): boolean {
  const t = b.dataset.bond as 'ask' | 'accept' | 'refuse' | 'drop' | undefined;
  if (!t) return false;
  if (t !== 'drop' || confirm(`Remove ${b.dataset.name} from your friends?`)) pals.tell({ t, name: b.dataset.name! });
  return true;
}
/** One name everywhere: at the table and in the friends list. */
function rename(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim();
  store.set('29-name', name);
  $<HTMLInputElement>('myname').value = name;
  const key = store.get<string>('29-key') ?? crypto.randomUUID();
  store.set('29-key', key);
  pals.signIn(name, key);
  return name;
}

async function share(b: HTMLElement): Promise<void> {
  const url = inApp ? `${PAGE}#${room!.code}` : location.href;
  try {
    if (inApp) await phone.Plugins.Share.share({ title: 'Join my 29 table', url });
    else if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ title: 'Join my 29 table', url });
    else {
      await navigator.clipboard.writeText(url);
      b.textContent = 'Link copied';
    }
  } catch (e) {
    if ((e as Error).name !== 'AbortError' && !/cancel/i.test((e as Error).message)) b.textContent = url;
  }
}

// ---------- Rules ----------
const RULE_TEXT: [keyof Rules, string][] = [
  ['pair', 'Pair (king and queen)'], ['double', 'Double and redouble'], ['seventh', 'Seventh-card trump'],
  ['joker', 'Joker, no trump'], ['single', 'Single hand'], ['lastTrick', 'Last trick is worth 1 point'],
];
function readRules(): Rules {
  const r = { ...DEFAULT_RULES };
  for (const [k] of RULE_TEXT) r[k] = $<HTMLInputElement>(`rule-${k}`).checked;
  store.set('29-rules', r);
  return r;
}

// ---------- Start ----------
{
  const saved = { ...DEFAULT_RULES, ...(store.get<Partial<Rules>>('29-rules') ?? {}) };
  $('rules').innerHTML = RULE_TEXT.map(([k, text]) => `<label class="sw">${text}<input type="checkbox" role="switch" id="rule-${k}" ${saved[k] ? 'checked' : ''}></label>`).join('');
  $('fan').innerHTML = [7, 14, 21, 31].map((c) => cardHtml(c)).join('');
  $('solo').onclick = () => solo(null);
  $('resume').onclick = () => solo(store.get<State>('29-solo'));
  const help = $<HTMLDialogElement>('help');
  $('how').onclick = $('menu').onclick = () => { drawFolk(); help.showModal(); };
  $('closeHelp').onclick = () => help.close();
  const sure = $<HTMLDialogElement>('sure');
  /** Leaving a match asks first. A finished one has nothing to lose. */
  const leave = (): void => {
    help.close();
    if (shownView?.phase === 'matchEnd') return home();
    $('sureText').textContent = !room ? 'You can resume this match later.'
      : room.host ? 'You are the host, so this ends the game for everyone.' : 'A bot takes your seat. The link lets you back in if a seat is free.';
    sure.showModal();
  };
  $('quit').onclick = $('leave').onclick = leave;
  $('back').onclick = home;
  $('stay').onclick = () => sure.close();
  $('go').onclick = () => { sure.close(); home(); };

  $('hand').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-card]');
    if (!b || busy || !shownView) return;
    const card = Number(b.dataset.card);
    if (shownView.legal.includes(card)) session?.send({ t: 'play', card });
    else if (shownView.phase === 'play' && shownView.turn === shownView.seat) toast(shownView.mustTrump ? 'You must play a trump.' : 'You must follow suit.');
  };
  $('panel').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-act]');
    if (!b || !shownView) return;
    const a = b.dataset.act!;
    if (a === 'less' || a === 'more') {
      wish = Math.max(minBid(shownView, shownView.seat), Math.min(28, wish + (a === 'more' ? 1 : -1)));
      $('panel').querySelector('[data-act=bid]')!.textContent = bidWord(shownView);
      $('panel').querySelector('output')!.textContent = String(wish);
    } else if (a === 'bid') session?.send({ t: 'bid', n: wish });
    else if (a === 'again') room ? session?.send({ t: 'next' }) : solo(null);
    else session?.send(JSON.parse(a));
  };
  $('skip').onclick = () => session?.send({ t: 'skip' });
  $('last').onclick = () => look(!peek);
  // End only the moment that was on show, and only once the tap is handled: a redraw before that would lose it.
  $('felt').addEventListener('click', () => setTimeout(cut), true);
  $('lobby').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b || bondTap(b) || editTap(b, 'edit', (seat, bot) => lobbyTell({ t: 'bot', seat, ...bot }))) return;
    const { sit, take, lobby: what, edit: seat } = b.dataset;
    if (take) {
      const name = rename($<HTMLInputElement>('name').value);
      lobbyTell({ t: 'take', seat: Number(take) });
      if (name) lobbyTell({ t: 'name', name });
    } else if (sit) lobbyTell({ t: 'sit', seat: Number(sit) });
    else if (seat) edit(Number(seat), 'edit', room!.players[Number(seat)] as Bot);
    else if (what === 'start') lobbyTell({ t: 'start' });
    else if (what === 'share') void share(b);
  };
  $('lobby').onchange = (e) => {
    const { id, value } = e.target as HTMLInputElement;
    if (id === 'name') {
      const name = rename(value);
      if (room) lobbyTell({ t: 'name', name });
    } else if (id === 'title') lobbyTell({ t: 'title', title: value });
  };

  $('home').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b || bondTap(b)) return;
    if (editTap(b, 'botEdit', (seat, bot) => {
      const own = store.get<(Bot | null)[]>('29-bots') ?? [null, null, null, null];
      own[seat] = { name: bot.name || BOTS[seat].name, avatar: bot.avatar };
      store.set('29-bots', own);
      drawBots();
    })) return;
    if (b.dataset.edit) edit(Number(b.dataset.edit), 'botEdit', myBots()[Number(b.dataset.edit)]);
    else if (b.dataset.table) location.hash = b.dataset.table;
    else if (b.dataset.theme !== undefined) paint(b.dataset.theme);
  });
  $('folk').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (b) bondTap(b);
  };
  function paint(theme: string): void {
    store.set('29-theme', theme);
    document.documentElement.dataset.theme = theme;
    $('themes').innerHTML = [['green', 'Green'], ['blue', 'Blue']].map(([t, name]) => `<button class="swatch" data-theme="${t}" aria-pressed="${t === theme}">${name}</button>`).join('');
  }
  paint(store.get<string>('29-theme') ?? 'green');
  drawBots();
  phone?.Plugins?.App?.addListener('backButton', () => {
    if (sure.open) sure.close();
    else if (help.open) help.close();
    else if (!$('lobby').hidden) home();
    else if (!$('top').hidden) leave();
    else phone.Plugins.App.exitApp();
  });

  $('resume').hidden = !store.get('29-solo');
  if (ONLINE) {
    $('friends').hidden = false;
    $('friends').onclick = () => {
      const code = newCode();
      const table: Saved = { code, rules: readRules(), seats: [null, null, null, null], game: null, at: Date.now(), bots: myBots() };
      store.set('29-table', table);
      history.replaceState(null, '', `#${code}`);
      online(code);
    };
    const follow = (): void => {
      const code = codeInLink();
      if (!code || code === room?.code) return;
      session?.leave();
      history.replaceState(null, '', `#${code}`);
      online(code);
    };
    window.addEventListener('hashchange', follow);
    $('who').hidden = $('live').hidden = !pals.hasServer;
    $('paste').hidden = !inApp;
    $('enter').onclick = () => {
      const code = $<HTMLInputElement>('code').value.toUpperCase().match(/([A-Z2-9]{8})\s*$/)?.[1];
      if (code) location.hash = code;
      else $('note').textContent = 'That is not a table link.';
    };
    $('myname').onchange = () => rename($<HTMLInputElement>('myname').value);
    pals.onChange(() => {
      drawLive();
      drawFolk();
      if (room && !room.started && $('seats')) $('seats').innerHTML = seatList(room);
    });
    rename(store.get<string>('29-name') ?? '');
    drawLive();
    follow();
  }
}
