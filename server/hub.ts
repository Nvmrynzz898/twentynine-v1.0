// Names, friendships and open tables. Everything here is free of Cloudflare, so tests can run it in Node.
import { CODE, NAME, FromServer, LiveTable, ToServer } from './protocol';

export interface Store { all(sql: string, ...params: (string | number)[]): Record<string, unknown>[] }

type Table = Omit<LiveTable, 'host'>;
/** What must outlive the hub's memory. Kept on the socket, never sent. */
export interface Mine { ip: string; user?: number; at?: string; table?: Table }
export interface Conn { send(text: string): void; close(): void; save(mine: Mine): void }
interface Live extends Mine { last?: string; from: number; count: number; queue: Promise<void> }

const KEY = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MAX_LENGTH = 2048;
const MESSAGES = 60, PER = 10_000; // a connection over this is closed
const FRIENDS = 100, PENDING = 20;
const SIGNUPS = 10; // per address and window. Phones on one mobile network can share an address.
export const WINDOW = 3_600_000;

async function hash(text: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** One home owns a whole IPv6 /64, so only that half counts. */
function network(ip: string) {
  if (!ip.includes(':')) return ip;
  const [left, right] = ip.split('::').map((s) => (s ? s.split(':') : []));
  const gap = Array(Math.max(0, 8 - left.length - (right?.length ?? 0))).fill('0');
  return [...left, ...gap, ...(right ?? [])].slice(0, 4).join(':');
}
export const hashIp = (ip: string) => hash(network(ip));

/** Names that look the same count as the same. */
const fold = (name: string) => name.normalize('NFKC').toLowerCase().normalize('NFKC').replace(/ +/g, ' ');

const clean = (s: string) => s.replace(/\p{C}/gu, '').trim();
const size = (s: string) => [...s].length;

function readTable(m: { code?: unknown; title?: unknown; seats?: unknown }): Table | undefined {
  const { code, title, seats } = m;
  if (typeof code !== 'string' || !CODE.test(code) || typeof title !== 'string') return;
  const t = clean(title);
  if (!t || size(t) > 24 || !Array.isArray(seats) || seats.length !== 4) return;
  if (!seats.every((s) => s === null || (typeof s === 'string' && size(s) <= 14))) return;
  return { code, title: t, seats: seats.map((s) => s && clean(s)) };
}

export class Hub {
  private live = new Map<Conn, Live>();
  /** Called after a sign-up, so the owner can plan a `sweep`. */
  onSignup = () => {};

  constructor(private db: Store, private now: () => number) {
    db.all('CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, key TEXT UNIQUE NOT NULL, name TEXT NOT NULL, fold TEXT UNIQUE NOT NULL)');
    // a asked b. ok = 1 once they are friends.
    db.all('CREATE TABLE IF NOT EXISTS links (a INTEGER, b INTEGER, ok INTEGER NOT NULL, PRIMARY KEY (a, b))');
    db.all('CREATE INDEX IF NOT EXISTS links_b ON links (b)');
    db.all('CREATE TABLE IF NOT EXISTS signups (ip TEXT NOT NULL, time INTEGER NOT NULL)');
  }

  /** A new connection (`mine` holds only the hashed address), or one that outlived the hub's memory. */
  open(conn: Conn, mine: Mine) {
    this.live.set(conn, { ...mine, from: this.now(), count: 0, queue: Promise.resolve() });
    conn.save(mine);
  }

  close(conn: Conn) {
    const me = this.live.get(conn);
    if (!me) return;
    this.change(me.user, () => {
      this.live.delete(conn);
      if (me.table) this.end(me.table.code);
    });
  }

  /** One at a time per connection: `hi` has to wait for a hash. */
  message(conn: Conn, text: string): Promise<void> {
    const me = this.live.get(conn);
    if (!me) return Promise.resolve();
    if (this.now() - me.from >= PER) { me.from = this.now(); me.count = 0; }
    if (++me.count > MESSAGES) {
      this.close(conn);
      conn.save({ ip: me.ip });
      conn.close();
      return Promise.resolve();
    }
    if (text.length > MAX_LENGTH) return me.queue;
    let m: ToServer;
    try { m = JSON.parse(text); } catch { return me.queue; }
    if (!m || typeof m !== 'object') return me.queue;
    return (me.queue = me.queue.catch(() => {}).then(() => this.handle(conn, me, m)));
  }

  sweep() {
    this.db.all('DELETE FROM signups WHERE time <= ?', this.now() - WINDOW);
  }

  private async handle(conn: Conn, me: Live, m: ToServer) {
    if (m.t === 'hi') return this.hi(conn, me, m.name, m.key);
    const user = me.user;
    if (!user || !this.live.has(conn)) return;
    switch (m.t) {
      case 'host': {
        const table = readTable(m);
        const owner = table && this.host(table.code);
        if (!table || (owner && owner.user !== user)) return;
        return this.change(user, () => {
          const old = me.table?.code;
          if (owner) owner.table = undefined; // the same person, reconnected
          me.table = table;
          if (old && old !== table.code) this.end(old);
        });
      }
      case 'unhost': {
        const code = me.table?.code;
        if (!code) return;
        return this.change(user, () => { me.table = undefined; this.end(code); });
      }
      case 'at':
        if (typeof m.code !== 'string' || !this.host(m.code)) return;
        return this.change(user, () => { me.at = m.code; });
      case 'away':
        return this.change(user, () => { me.at = undefined; });
      case 'ask': case 'accept': case 'refuse': case 'drop': {
        const them = this.find(m.name);
        if (them && them !== user) this.change(user, () => this.link(m.t, user, them));
      }
    }
  }

  private async hi(conn: Conn, me: Live, name: unknown, key: unknown) {
    if (typeof name !== 'string' || typeof key !== 'string' || !KEY.test(key)) return;
    const no = (why: 'taken' | 'bad' | 'slow') => this.send(conn, { t: 'no', why });
    if (!NAME.test(name)) return no('bad');
    const id = await hash(key);
    if (!this.live.has(conn)) return; // closed meanwhile
    let user = this.db.all('SELECT id FROM users WHERE key = ?', id)[0]?.id as number | undefined;
    if (me.user && me.user !== user) return; // one person per connection
    const owner = this.find(name);
    if (owner && owner !== user) return no('taken');
    if (!user) {
      this.sweep();
      if (this.count('signups WHERE ip = ?', me.ip) >= SIGNUPS) return no('slow');
      this.db.all('INSERT INTO signups VALUES (?, ?)', me.ip, this.now());
      this.db.all('INSERT INTO users (key, name, fold) VALUES (?, ?, ?)', id, name, fold(name));
      user = this.find(name)!;
      this.onSignup();
    }
    me.last = undefined; // `hi` always gets an answer
    this.change(user, () => {
      this.db.all('UPDATE users SET name = ?, fold = ? WHERE id = ?', name, fold(name), user);
      me.user = user;
    });
  }

  private link(t: 'ask' | 'accept' | 'refuse' | 'drop', me: number, them: number) {
    const ok = (a: number, b: number) => this.db.all('SELECT ok FROM links WHERE a = ? AND b = ?', a, b)[0]?.ok;
    const mine = ok(me, them), theirs = ok(them, me);
    if (t === 'drop') {
      this.db.all('DELETE FROM links WHERE (a = ? AND b = ?) OR (a = ? AND b = ? AND ok = 1)', me, them, them, me);
    } else if (t === 'refuse') {
      this.db.all('DELETE FROM links WHERE a = ? AND b = ? AND ok = 0', them, me);
    } else if (t === 'ask' && !this.together(me, them)) {
      return;
    } else if (theirs === 0) { // accepting, or both asked
      if ([me, them].some((u) => this.count('links WHERE ok = 1 AND (a = ? OR b = ?)', u, u) >= FRIENDS)) return;
      this.db.all('UPDATE links SET ok = 1 WHERE a = ? AND b = ?', them, me);
    } else if (t === 'ask' && mine === undefined && theirs === undefined) {
      if (this.count('links WHERE ok = 0 AND a = ?', me) >= PENDING) return;
      if (this.count('links WHERE ok = 0 AND b = ?', them) >= PENDING) return;
      this.db.all('INSERT INTO links VALUES (?, ?, 0)', me, them);
    }
  }

  private count(where: string, ...params: (string | number)[]) {
    return this.db.all(`SELECT COUNT(*) AS n FROM ${where}`, ...params)[0].n as number;
  }

  private find(name: unknown) {
    if (typeof name !== 'string' || !NAME.test(name)) return;
    return this.db.all('SELECT id FROM users WHERE fold = ?', fold(name))[0]?.id as number | undefined;
  }

  private host(code: string) {
    return [...this.live.values()].find((c) => c.table?.code === code);
  }

  private together(a: number, b: number) {
    const all = [...this.live.values()];
    return all.some((x) => x.user === a && x.at && all.some((y) => y.user === b && y.at === x.at));
  }

  private end(code: string) {
    for (const c of this.live.values()) if (c.at === code) c.at = undefined;
  }

  /** Everyone who may know something about this person. */
  private around(user: number) {
    const all = [...this.live.values()];
    const codes = new Set(all.filter((c) => c.user === user).flatMap((c) => [c.at, c.table?.code]));
    codes.delete(undefined);
    const linked = this.db.all('SELECT a + b - ? AS id FROM links WHERE a = ? OR b = ?', user, user, user);
    return [user, ...linked.map((r) => r.id as number), ...all.flatMap((c) => (c.user && codes.has(c.at) ? c.user : []))];
  }

  /** Makes a change, saves it on the sockets, and tells everyone near this person before or after it. */
  private change(user: number | undefined, fn: () => void) {
    if (!user) return fn();
    const near = new Set(this.around(user));
    fn();
    for (const u of this.around(user)) near.add(u);
    for (const [conn, c] of this.live) {
      if (!c.user || !near.has(c.user)) continue;
      conn.save({ ip: c.ip, user: c.user, at: c.at, table: c.table });
      const state = this.state(c.user, c.at);
      const text = JSON.stringify(state);
      if (text === c.last) continue;
      c.last = text;
      this.send(conn, state);
    }
  }

  private state(user: number, at?: string): FromServer {
    const all = [...this.live.values()];
    const links = this.db.all(
      'SELECT u.id, u.name, l.ok, l.a FROM links l JOIN users u ON u.id = l.a + l.b - ? WHERE l.a = ? OR l.b = ? ORDER BY u.fold',
      user, user, user,
    ) as { id: number; name: string; ok: number; a: number }[];
    const friends = links.filter((l) => l.ok);
    const waiting = links.filter((l) => !l.ok);
    const here = new Set(all.flatMap((c) => (at && c.at === at && c.user && c.user !== user ? c.user : [])));
    return {
      t: 'state',
      name: this.name(user),
      friends: friends.map((f) => ({ name: f.name, on: all.some((c) => c.user === f.id) })),
      asks: waiting.filter((l) => l.a !== user).map((l) => l.name),
      sent: waiting.filter((l) => l.a === user).map((l) => l.name),
      here: [...here].map((u) => this.name(u)).sort(),
      tables: friends.flatMap((f) => all.flatMap((c) => (c.user === f.id && c.table ? { ...c.table, host: f.name } : []))),
    };
  }

  private name(user: number) {
    return this.db.all('SELECT name FROM users WHERE id = ?', user)[0].name as string;
  }

  private send(conn: Conn, m: FromServer) {
    try { conn.send(JSON.stringify(m)); } catch { /* closing: `close` follows */ }
  }
}
