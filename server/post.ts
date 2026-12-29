// Carries messages between a host and friends whose networks block a direct connection.
// One Post per table. It passes on text that the browsers have already encrypted (web/post.ts).
// It keeps nothing itself: who is who lives on the sockets, so it survives a sleep.

/** `id` is 'host' or a friend's number. `key` is the host's proof that it is the same one coming back. */
export interface Who { id: string; key?: string }
export interface Sock { who: Who; send(text: string): void; close(code: number): void }

export const NO_HOST = 4004;
const GUESTS = 8;
const PER = 10_000, MESSAGES = { host: 600, guest: 100 }; // per socket
const LENGTH = { host: 16_384, guest: 2048 };

export class Post {
  private rate = new Map<string, { from: number; count: number }>();
  constructor(private all: () => Sock[], private now: () => number) {}

  /** Who a new socket may be, or null to turn it away. Ask before adding the socket. */
  admit(role: string | null, key: string | null): Who | null {
    const socks = this.all();
    const host = socks.find((s) => s.who.id === 'host');
    if (role === 'host') {
      if (!key || !/^[0-9a-f]{64}$/.test(key) || (host && host.who.key !== key)) return null;
      for (const s of socks) s.close(1000); // a host who comes back starts afresh, and friends dial again
      return { id: 'host', key };
    }
    if (!host || socks.length > GUESTS) return null;
    const id = crypto.randomUUID();
    this.pass(host, { i: id, on: 1 });
    return { id };
  }

  message(from: Sock, text: string): void {
    const { id } = from.who;
    const role = id === 'host' ? 'host' : 'guest';
    let r = this.rate.get(id);
    if (!r || this.now() - r.from > PER) this.rate.set(id, (r = { from: this.now(), count: 0 }));
    if (++r.count > MESSAGES[role]) return from.close(1008);
    if (text.length > LENGTH[role]) return;
    let m: { i?: unknown; d?: unknown; end?: unknown };
    try { m = JSON.parse(text); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const to = this.all().find((s) => s.who.id === (role === 'host' ? m.i : 'host') && s !== from);
    if (!to) return;
    if (role === 'host' && m.end) to.close(1000);
    else if (typeof m.d === 'string') this.pass(to, role === 'host' ? { d: m.d } : { i: id, d: m.d });
  }

  closed(who: Who, rest: Sock[]): void {
    this.rate.delete(who.id);
    if (who.id !== 'host') {
      const host = rest.find((s) => s.who.id === 'host');
      if (host) this.pass(host, { i: who.id, end: 1 });
    } else if (!rest.some((s) => s.who.id === 'host')) for (const s of rest) s.close(NO_HOST);
  }

  private pass(to: Sock, m: unknown): void {
    try { to.send(JSON.stringify(m)); } catch { /* closing */ }
  }
}
