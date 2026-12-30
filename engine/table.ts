// One online table, run in the host's browser. It deals, checks every move, plays for bots
// and absent players, and sends each player only their own view. It knows nothing about the network.
import { Rules, Seat, secureRandom } from './rules';
import { Action, State, act, actors, newMatch, viewFor } from './state';
import { Thinker } from '../bots/hard';

export interface Link {
  token: string | null;
  seen: number;
  own?: boolean; // the host's own line, set only by host() in web/net.ts
  send(m: unknown): void;
  close(): void;
}
export interface Bot { name: string; avatar: number }
export interface Saved {
  code: string;
  rules: Rules;
  seats: ({ token: string; name: string } | null)[]; // null is a bot
  game: State | null;
  at: number;
  title?: string;
  bots?: (Bot | null)[]; // one per seat; null or missing is the default
}

export const AVATAR_COUNT = 8;
export const BOTS: Bot[] = ['Asha', 'Bimal', 'Chitra', 'Dev'].map((name, avatar) => ({ name, avatar }));
const BOT_DELAY = 930;
const TRICK_DELAY = 2530; // leaves time to look at a finished trick
const NEWS_DELAY = 2000; // for each moment on the centre screen, see `moments` in web/screen.ts
const AWAY_DELAY = 12_000; // a player who dropped gets this long to come back
export const SILENT = 12_000; // no word from a browser for this long means it is gone

export class Table {
  private links = new Set<Link>();
  private waiting = new Map<Link, { token: string; name: string }>(); // still choosing a seat; their link.token is null
  private host: string | null = null; // the host's token
  private timer: ReturnType<typeof setTimeout> | undefined;
  private turnAt = Date.now();
  private lostAt = 0; // when a player last dropped
  private holdTo = 0; // bots wait until then, so everyone sees what just happened
  private open = true;

  constructor(private r: Saved, private keep: (r: Saved) => void) {
    this.plan();
  }

  message(link: Link, m: any): void {
    if (!this.open || !m || typeof m !== 'object') return;
    link.seen = Date.now();
    this.links.add(link);
    const r = this.r;
    if (m.t === 'hello') return this.hello(link, m);
    const guest = this.waiting.get(link);
    if (guest) {
      if (m.t === 'ping') link.send({ t: 'pong' });
      else if (m.t === 'leave') this.closed(link);
      else if (m.t === 'take' && isSeat(m.seat)) {
        if (r.seats[m.seat]) this.pick(link, true);
        else this.seat(link, m.seat, guest);
      }
      return;
    }
    const seat = link.token ? r.seats.findIndex((p) => p?.token === link.token) : -1;
    if (seat < 0) return;

    if (m.t === 'ping') return link.send({ t: 'pong' });
    if (m.t === 'act' && r.game) {
      if (!this.apply(seat as Seat, m.a)) return this.views(seat);
      this.views();
    } else if (m.t === 'start' && link.own && !r.game) {
      this.deal(Math.floor(secureRandom() * 4) as Seat);
      this.room();
      this.views();
    } else if (m.t === 'again' && r.game?.phase === 'matchEnd') {
      this.deal(((r.game.dealer + 1) & 3) as Seat);
      this.views();
    } else if (m.t === 'sit' && !r.game && isSeat(m.seat) && !r.seats[m.seat]) {
      r.seats[m.seat] = r.seats[seat];
      r.seats[seat] = null;
      this.room();
    } else if (m.t === 'bot' && link.own && !r.game && isSeat(m.seat) && !r.seats[m.seat] && isAvatar(m.avatar)) {
      r.bots ??= [null, null, null, null];
      r.bots[m.seat] = { name: clean(m.name) || BOTS[m.seat].name, avatar: m.avatar };
      this.room();
    } else if (m.t === 'title' && link.own) {
      r.title = clean(m.title, 24) || undefined;
      this.room();
    } else if (m.t === 'name') {
      r.seats[seat]!.name = clean(m.name) || r.seats[seat]!.name;
      this.room();
    } else if (m.t === 'leave') {
      r.seats[seat] = null;
      this.links.delete(link);
      this.room();
    } else return;
    this.plan();
  }

  closed(link: Link): void {
    this.waiting.delete(link);
    if (!this.links.delete(link) || !this.open) return;
    this.lostAt = Date.now();
    this.room();
    this.plan();
  }

  shut(): void {
    this.open = false;
    clearTimeout(this.timer);
    for (const l of this.links) l.send({ t: 'bye', why: 'The host closed the table.' });
  }

  /** How many players other than the host are connected. */
  guests(): number {
    return this.r.seats.filter((p, i) => p && this.here(i)).length - 1;
  }

  private hello(link: Link, m: any): void {
    const r = this.r;
    if (typeof m.token !== 'string' || m.token.length < 20 || m.token.length > 64) return;
    for (const old of [...this.links]) if (old !== link && (old.token ?? this.waiting.get(old)?.token) === m.token) {
      this.links.delete(old);
      this.waiting.delete(old);
      old.close();
    }
    if (link.own) this.host = m.token;
    const who = { token: m.token, name: clean(m.name) };
    const known = r.seats.findIndex((p) => p?.token === m.token);
    if (known >= 0) return this.seat(link, known, r.seats[known]!);
    const free = r.seats.indexOf(null); // seat 0, unless someone already sits there
    if (link.own && free >= 0) return this.seat(link, free, who);
    link.token = null;
    this.waiting.set(link, who);
    this.pick(link);
  }

  /** Seat a player, even in place of a bot in the middle of a match. */
  private seat(link: Link, seat: number, who: { token: string; name: string }): void {
    const { seats } = this.r;
    seats[seat] = { token: who.token, name: who.name || `Player ${seats.filter(Boolean).length + 1}` };
    this.waiting.delete(link);
    link.token = who.token;
    this.room();
    this.views(seat);
    this.plan();
  }

  private deal(dealer: Seat): void {
    this.r.game = newMatch(this.r.rules, secureRandom, dealer);
    this.turnAt = Date.now();
  }

  /** Apply a move from a player or a bot. False when the rules refuse it. */
  private apply(seat: Seat, a: Action): boolean {
    const g = this.r.game!;
    const { lastTrick, shown, pair, stake, single, phase } = g;
    try {
      this.r.game = act(this.r.game!, seat, a, secureRandom);
    } catch {
      return false;
    }
    this.turnAt = Date.now();
    const news = g.phase === 'bid' ? Number(phase !== 'bid' && phase !== 'handEnd') // a cancelled hand
      : g.phase === 'handEnd' || g.phase === 'matchEnd' ? 0
      : g.single !== single ? 1 : Number(g.shown && !shown) + Number(g.pair !== pair) + Number(g.stake > stake);
    this.holdTo = Date.now() + (g.lastTrick && g.lastTrick !== lastTrick ? TRICK_DELAY : 0) + news * NEWS_DELAY;
    return true;
  }

  private here(seat: number): boolean {
    const t = this.r.seats[seat]?.token;
    return !!t && [...this.links].some((l) => l.token === t);
  }

  /** The next move the table should make for someone, and when. */
  private due(): { seat: Seat; at: number } | null {
    const s = this.r.game;
    if (!s || s.phase === 'matchEnd') return null;
    if (s.phase === 'handEnd') return { seat: 0, at: this.turnAt + 20_000 };
    const base = Math.max(this.turnAt + BOT_DELAY, this.holdTo);
    let next: { seat: Seat; at: number } | null = null;
    for (const seat of actors(s)) {
      if (this.here(seat)) continue; // no hurry for a player who is here
      const at = !this.r.seats[seat] ? base : Math.max(base, this.lostAt) + AWAY_DELAY;
      if (!next || at < next.at) next = { seat, at };
    }
    return next;
  }

  private plan(): void {
    this.r.at = Date.now();
    this.keep(this.r);
    clearTimeout(this.timer);
    const d = this.due();
    if (!d || !this.open) return;
    this.timer = setTimeout(() => {
      const s = this.r.game!;
      this.apply(d.seat, s.phase === 'handEnd' ? { t: 'next' } : new Thinker(viewFor(s, d.seat), Math.random).run());
      this.views();
      this.plan();
    }, Math.max(0, d.at - Date.now()));
  }

  private each(f: (l: Link, seat: Seat) => void): void {
    for (const l of [...this.links]) {
      const seat = this.r.seats.findIndex((p) => p && p.token === l.token);
      if (seat >= 0) f(l, seat as Seat);
    }
  }

  private room(): void {
    const about = this.about();
    this.each((l, you) => l.send({ t: 'room', ...about, host: !!l.own, you }));
    for (const l of [...this.waiting.keys()]) this.pick(l);
  }

  /** Offer the free seats to someone who has none yet. */
  private pick(link: Link, taken?: boolean): void {
    if (this.r.seats.includes(null)) return link.send({ t: 'pick', ...this.about(), ...(taken && { taken }) });
    this.waiting.delete(link);
    this.links.delete(link);
    link.send({ t: 'bye', why: 'That table is full.' });
  }

  private about() {
    const { seats, code, game, title, bots } = this.r;
    const host = seats.find((p) => p && p.token === this.host);
    const players = seats.map((p, i) => {
      const bot = bots?.[i] ?? BOTS[i];
      return { name: p?.name ?? bot.name, bot: !p, on: !p || this.here(i), avatar: p ? null : bot.avatar };
    });
    return { code, title: title || (host ? `${host.name}'s table` : 'Table'), started: !!game, players };
  }

  private views(only?: number): void {
    const g = this.r.game;
    if (g) this.each((l, seat) => (only === undefined || only === seat) && l.send({ t: 'view', view: viewFor(g, seat) }));
  }
}

const isSeat = (x: unknown): x is Seat => [0, 1, 2, 3].includes(x as number);
export const isAvatar = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) < AVATAR_COUNT;

function clean(name: unknown, max = 14): string {
  return typeof name === 'string' ? name.replace(/\p{C}/gu, '').trim().slice(0, max) : '';
}
