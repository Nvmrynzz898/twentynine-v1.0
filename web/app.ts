// The table: draws a View and turns taps into actions. Solo and online games share it.
import {
  DEFAULT_RULES, NO_TRUMP, RANKS, Rules, SUITS, Seat, nameOf, partnerOf, pointsOf, secureRandom,
  strengthOf, suitOf, teamOf, trickWinner,
} from '../engine/rules';
import { Action, State, View, act, actors, canPair, minBid, newMatch, viewFor } from '../engine/state';
import { Thinker } from '../bots/hard';
import type { Saved } from '../engine/table';
import { host, join } from '#net'; // web/net.ts, or a stub in the solo page

declare const ONLINE: boolean; // set by the build

interface Player { name: string; bot: boolean; on: boolean }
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

function screen(which: 'home' | 'lobby' | 'table'): void {
  $('home').hidden = which !== 'home';
  $('lobby').hidden = which !== 'lobby';
  for (const id of ['top', 'mid', 'me']) $(id).hidden = which !== 'table';
  $('quit').hidden = which === 'home';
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

function announce(old: View | null, v: View): void {
  if (!old || old.handNo !== v.handNo) {
    if (v.phase === 'bid') toast(`Hand ${v.handNo}. ${who(v, v.dealer)} dealt.`);
    return;
  }
  if (v.pair !== null && old.pair === null) toast(`${who(v, v.pair)} declared a pair. Target is now ${v.target}.`);
  else if (v.single !== null && old.single === null) toast(`${who(v, v.single)} ${v.single === v.seat ? 'play' : 'plays'} a single hand.`);
  else if (v.stake > old.stake) toast(v.stake === 4 ? 'Redoubled. This hand is worth 4.' : `${who(v, v.doubler!)} doubled. This hand is worth 2.`);
  else if (v.shown && !old.shown && v.phase === 'play') toast(`Trump is shown: ${trumpName(v.trump!)}`);
}

function sixes(id: string, label: string, n: number): void {
  const pips = Array.from({ length: 6 }, (_, i) => `<i class="${i < Math.abs(n) ? (n > 0 ? 'up' : 'dn') : ''}"></i>`).join('');
  $(id).innerHTML = `<span class="pips" aria-hidden="true">${pips}</span><span>${label}<b>${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}</b></span>`;
}

function draw(v: View, trickOverride?: View['lastTrick']): void {
  const mine = teamOf(v.seat);
  sixes('us', 'Us', v.scores[mine]);
  sixes('them', 'Them', v.scores[mine ? 0 : 1]);

  // Contract
  let deal = '<b>Bidding</b>';
  if (v.phase === 'bid') deal += v.bid ? `High bid ${v.bid}` : 'Starts at 16';
  else if (v.single !== null) deal = `<b>Single hand</b>${esc(who(v, v.single))}`;
  else {
    const side = teamOf(v.bidder!) === mine ? 'Us' : 'Them';
    const got = v.points[teamOf(v.bidder!)];
    const t = v.trump === null ? 'trump hidden' : v.trump === NO_TRUMP ? 'no trump' : `${icon(v.trump)} ${SUITS[v.trump]}${v.shown ? '' : ' (hidden)'}`;
    deal = `<b>${side}: ${got} of ${v.target}</b>${t}${v.stake > 1 ? `, ×${v.stake}` : ''}`;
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
    el.innerHTML = `<span class="who">${esc(p?.name ?? '')}</span><span class="minis" aria-label="${v.counts[s]} cards">${'<i></i>'.repeat(v.counts[s])}</span><span class="say">${say}</span>`;
  }

  // Trick
  const plays = trickOverride?.plays ?? v.trick;
  const best = trickOverride ? trickOverride.winner : plays.length ? trickWinner(plays) : -1;
  $('pile').innerHTML = plays.map((p, i) =>
    cardHtml(p.card, `p${(p.seat - v.seat + 4) & 3}${i === plays.length - 1 && !(trickOverride && i < 2) ? ' new' : ''}${p.seat === best && (trickOverride || plays.length > 1) ? ' win' : ''}`)).join('');

  drawHand(v, !!trickOverride);
  drawPanel(v, !!trickOverride);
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
  el.innerHTML = html.join('');
  if (focused) el.querySelector<HTMLElement>(`[data-card="${focused}"]`)?.focus();
}
const button = (a: Action | string, label: string, cls = ''): string =>
  `<button class="${cls}" data-act='${typeof a === 'string' ? a : JSON.stringify(a)}'>${label}</button>`;

function drawPanel(v: View, locked: boolean): void {
  const myTurn = v.turn === v.seat;
  let say = '';
  let html = '';
  let mine = myTurn;
  if (v.phase === 'bid') {
    if (myTurn) {
      const low = minBid(v);
      wish = Math.min(28, Math.max(wish, low));
      say = v.bid ? `Your bid. ${who(v, v.bidder!)} ${v.bidder === v.seat ? 'have' : 'has'} ${v.bid}.` : 'Your bid';
      html = `${button('less', '−')}<output>${wish}</output>${button('more', '+')}${button('bid', 'Bid', 'go')}${button({ t: 'pass' }, 'Pass')}`;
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
      if (v.canPair) html += button({ t: 'pair' }, 'Declare pair', 'go');
    }
  } else {
    const r = v.result!;
    const ours = r.team === teamOf(v.seat);
    const good = r.won === ours;
    const side = ours ? 'We' : 'They';
    const text = r.kind === 'single' ? `${side} ${r.won ? 'won all eight tricks alone' : 'lost a trick in a single hand'}.` : `${side} needed ${r.target} and took ${r.points[r.team]}.`;
    const over = v.phase === 'matchEnd';
    const title = over ? (v.winner === teamOf(v.seat) ? 'We won the match' : 'They won the match') : good ? 'Good hand' : 'Lost that one';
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
    announce(old, v);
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
    draw(v);
  }));
}

function begin(s: Session): void {
  game++;
  queue = Promise.resolve();
  shownView = null;
  busy = false;
  session = s;
}

function home(): void {
  session?.leave();
  session = null;
  game++;
  $('resume').hidden = !store.get('29-solo');
  screen('home');
}

// ---------- Solo ----------
function solo(saved: State | null): void {
  let s = saved ?? newMatch(readRules(), secureRandom, Math.floor(secureRandom() * 4) as Seat);
  let alive = true;
  let running = false;
  players = ['You', 'Asha', 'Bimal', 'Chitra'].map((name, i) => ({ name, bot: i > 0, on: true }));

  async function loop(): Promise<void> {
    if (running) return;
    running = true;
    while (alive) {
      store.set('29-solo', s.phase === 'matchEnd' ? null : s);
      await show(viewFor(s, 0));
      if (!alive) break;
      const pairBot = ([1, 2, 3] as Seat[]).find((i) => canPair(s, i));
      const bot = pairBot ?? actors(s).find((i) => i !== 0);
      if (bot === undefined) break;
      const quick = s.phase === 'single' || pairBot !== undefined;
      const [a] = await Promise.all([think(viewFor(s, bot)), wait(quick ? 60 : 620)]);
      if (!alive) break;
      s = act(s, bot, a, secureRandom);
    }
    running = false;
  }
  begin({
    send(a) {
      try { s = act(s, 0, a, secureRandom); } catch { return; }
      if (running) void show(viewFor(s, 0)); // a pair, declared while a bot is thinking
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
interface Room { t: 'room'; code: string; you: Seat; started: boolean; players: Player[] }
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
        if (!m.started) { screen('lobby'); lobby(); }
        else if (shownView && !busy) draw(shownView);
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

function lobby(): void {
  const r = room!;
  if ((document.activeElement as HTMLElement | null)?.id === 'name' && $('seats')) return void ($('seats').innerHTML = seatList(r));
  $('lobby').innerHTML = `<h2 class="big" style="font-size:36px">Your table is open</h2>
    <p>Send the link. One tap puts a friend at the table. The game runs on the host’s phone or computer, so the host must keep this page open.</p>
    <div class="row"><button class="go" data-lobby="share">Share link</button><button data-lobby="start">Start game</button></div>
    <div class="seats" id="seats">${seatList(r)}</div>
    <label>Your name <input type="text" id="name" maxlength="14" autocomplete="nickname" value="${esc(r.players[r.you].name)}"></label>`;
}
function seatList(r: Room): string {
  // Partners share a column.
  return [0, 1, 2, 3].map((s) => {
    const p = r.players[s];
    const side = teamOf(s) === teamOf(r.you) ? 'Your team' : 'Other team';
    return p.bot ? `<button data-sit="${s}">Free seat<small>${side}. Tap to move here</small></button>`
      : `<div>${esc(p.name)}<small>${s === r.you ? 'You' : side}</small></div>`;
  }).join('');
}

async function share(b: HTMLElement): Promise<void> {
  const url = location.href;
  try {
    if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ title: 'Join my 29 table', url });
    else {
      await navigator.clipboard.writeText(url);
      b.textContent = 'Link copied';
    }
  } catch (e) {
    if ((e as Error).name !== 'AbortError') b.textContent = url;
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
  $('how').onclick = $('menu').onclick = () => help.showModal();
  $('closeHelp').onclick = () => help.close();
  $('quit').onclick = () => { help.close(); home(); };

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
      wish = Math.max(minBid(shownView), Math.min(28, wish + (a === 'more' ? 1 : -1)));
      $('panel').querySelector('output')!.textContent = String(wish);
    } else if (a === 'bid') session?.send({ t: 'bid', n: wish });
    else if (a === 'again') room ? session?.send({ t: 'next' }) : solo(null);
    else session?.send(JSON.parse(a));
  };
  $('lobby').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    if (b.dataset.sit) lobbyTell({ t: 'sit', seat: Number(b.dataset.sit) });
    else if (b.dataset.lobby === 'start') lobbyTell({ t: 'start' });
    else if (b.dataset.lobby === 'share') void share(b);
  };
  $('lobby').onchange = (e) => {
    const name = (e.target as HTMLInputElement).value.trim();
    store.set('29-name', name);
    lobbyTell({ t: 'name', name });
  };

  $('resume').hidden = !store.get('29-solo');
  if (ONLINE) {
    $('friends').hidden = false;
    $('friends').onclick = () => {
      const code = newCode();
      const table: Saved = { code, rules: readRules(), seats: [null, null, null, null], game: null, at: Date.now() };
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
    follow();
  }
}
