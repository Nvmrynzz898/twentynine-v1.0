// Browser-to-browser play. The host's page runs the table; friends connect straight to it.
// PeerJS's free public service only introduces the browsers to each other.
import { DataConnection, Peer, PeerOptions } from 'peerjs';
import { Link, SILENT, Saved, Table } from '../engine/table';

declare const BROKER: PeerOptions; // set by the build; empty means PeerJS's own service
declare const TEST: boolean;
/** In the test build only: copy out everything this browser is told, for the leak check. */
const spy = (m: any): void => { if (TEST && m?.t === 'view') (window as any).__got(JSON.stringify(m.view)); };

export interface Handlers {
  message(m: any): void;
  status(text: string): void;
  keep(r: Saved | null): void;
}
export interface Line { tell(m: unknown): void; leave(): void }

const idFor = (code: string): string => `twentynine-${code}`;
const GIVE_UP = 180_000;

/** Keep the screen on: a sleeping phone drops the table. */
function stayAwake(): () => void {
  let lock: any = null;
  let on = true;
  const ask = async (): Promise<void> => {
    if (!on || document.visibilityState !== 'visible') return;
    try { lock = await (navigator as any).wakeLock?.request('screen'); } catch { /* not allowed */ }
  };
  document.addEventListener('visibilitychange', ask);
  void ask();
  return () => {
    on = false;
    document.removeEventListener('visibilitychange', ask);
    void lock?.release?.();
  };
}

export function host(saved: Saved, me: { token: string; name: string }, h: Handlers): Line {
  let alive = true;
  let peer: Peer;
  let hiddenAt = 0;
  const table = new Table(saved, (r) => alive && h.keep(r));
  const links = new Map<DataConnection, Link>();
  const sleep = stayAwake();

  const listen = (): void => {
    const p = (peer = new Peer(idFor(saved.code), BROKER));
    p.on('open', () => h.status(''));
    p.on('connection', (c) => {
      const link: Link = {
        token: null,
        seen: Date.now(),
        send: (m) => { if (c.open) void c.send(m); },
        close: () => c.close(),
      };
      links.set(c, link);
      c.on('data', (m) => {
        if (JSON.stringify(m)?.length < 600) table.message(link, m);
      });
      const gone = (): void => {
        links.delete(c);
        table.closed(link);
      };
      c.on('close', gone);
      c.on('error', gone);
    });
    p.on('disconnected', () => setTimeout(() => alive && p === peer && !p.destroyed && p.disconnected && p.reconnect(), 1500));
    p.on('error', (e) => {
      if (!alive || p !== peer || e.type === 'peer-unavailable') return;
      h.status('Friends can’t join right now. Retrying…');
      if (p.destroyed || e.type === 'unavailable-id') {
        p.destroy();
        setTimeout(() => alive && p === peer && listen(), 2500);
      }
    });
  };
  listen();

  const beat = setInterval(() => {
    for (const [c, link] of links) if (Date.now() - link.seen > SILENT) {
      links.delete(c);
      table.closed(link);
      c.close();
    }
  }, 3000);
  const back = (): void => {
    if (document.visibilityState !== 'visible') hiddenAt = Date.now();
    else if (Date.now() - hiddenAt > 15_000 && table.guests() < 1) {
      // The phone probably dropped the line while the page was away. Start a fresh one.
      const old = peer;
      peer = null as unknown as Peer;
      old.destroy();
      setTimeout(() => alive && !peer && listen(), 300);
    } else if (peer.disconnected && !peer.destroyed) peer.reconnect();
  };
  document.addEventListener('visibilitychange', back);

  // The host plays through the same door as everyone else.
  const own: Link = { token: null, seen: 0, send: (m) => {
    spy(m);
    const copy = structuredClone(m);
    queueMicrotask(() => h.message(copy));
  }, close() {} };
  table.message(own, { t: 'hello', ...me });
  return {
    tell: (m) => table.message(own, m),
    leave() {
      table.shut();
      alive = false;
      h.keep(null);
      clearInterval(beat);
      document.removeEventListener('visibilitychange', back);
      sleep();
      setTimeout(() => peer?.destroy(), 400); // let the goodbye out first
    },
  };
}

export function join(code: string, me: { token: string; name: string }, h: Handlers): Line {
  let alive = true;
  let peer: Peer | null = null;
  let line: DataConnection | null = null;
  let heard = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const sleep = stayAwake();

  const stop = (): void => {
    alive = false;
    clearTimeout(timer);
    clearInterval(beat);
    sleep();
    setTimeout(() => peer?.destroy(), 400);
  };
  const retry = (): void => {
    if (!alive) return;
    clearTimeout(timer);
    line = null;
    peer?.destroy();
    peer = null;
    if (Date.now() - heard > GIVE_UP) {
      stop();
      return h.message({ t: 'bye', why: 'Could not reach the table. Ask the host to keep the game open, then tap the link again.' });
    }
    h.status('Waiting for the host…');
    timer = setTimeout(connect, 2000);
  };
  const connect = (): void => {
    const p = (peer = new Peer(BROKER));
    const mine = (f: () => void) => () => { if (alive && p === peer) f(); };
    timer = setTimeout(mine(retry), 15_000);
    p.on('error', mine(retry));
    p.on('open', mine(() => {
      const c = p.connect(idFor(code), { reliable: true });
      c.on('open', mine(() => {
        clearTimeout(timer);
        line = c;
        heard = Date.now();
        h.status('');
        void c.send({ t: 'hello', ...me });
      }));
      c.on('data', (m: any) => {
        if (!alive || p !== peer || !safe(m)) return;
        heard = Date.now();
        spy(m);
        if (m.t === 'bye') stop();
        if (m.t !== 'pong') h.message(m);
      });
      c.on('close', mine(retry));
      c.on('error', mine(retry));
    }));
  };
  const beat = setInterval(() => {
    if (!line) return;
    if (Date.now() - heard > SILENT) retry();
    else if (line.open) void line.send({ t: 'ping' });
  }, 3500);
  connect();

  return {
    tell: (m) => { if (line?.open) void line.send(m); },
    leave() {
      if (line?.open) void line.send({ t: 'leave' });
      stop();
    },
  };
}

/** The host is another person's browser, so a view may hold plain words only, never markup. */
function safe(m: any): boolean {
  if (!m || typeof m !== 'object') return false;
  if (m.t === 'pong') return true;
  if (m.t === 'bye') return typeof m.why === 'string';
  if (m.t === 'room') {
    return [0, 1, 2, 3].includes(m.you) && Array.isArray(m.players) && m.players.length === 4 &&
      m.players.every((p: any) => p && typeof p.name === 'string' && p.name.length < 20);
  }
  const plain = (x: any): boolean =>
    typeof x === 'string' ? /^[a-zA-Z]{0,12}$/.test(x)
      : typeof x === 'number' ? Number.isInteger(x) && Math.abs(x) < 1e6
        : x === null || typeof x === 'boolean' || (typeof x === 'object' && Object.values(x).every(plain));
  return m.t === 'view' && !!m.view && plain(m.view) && Array.isArray(m.view.hand) && Array.isArray(m.view.counts) && m.view.counts.every((n: number) => n >= 0 && n <= 8);
}
