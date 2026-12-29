// Browser-to-browser play. The host's page runs the table; friends connect straight to it.
// PeerJS's free public service only introduces the browsers to each other.
import { DataConnection, Peer, PeerOptions } from 'peerjs';
import { Link, SILENT, Saved, Table, isAvatar } from '../engine/table';

declare const BROKER: PeerOptions; // set by the build; empty means PeerJS's own service
declare const RELAY: string; // set by the build: address of the key route in server/worker.ts, or empty for none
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

/**
 * Many networks block direct connections, above all between countries. Then the browsers need a
 * relay (TURN) in the middle. Its keys are short-lived, so they are fetched, never built in.
 * PeerJS reads `config` afresh for every new connection, so a refresh here reaches a host's open table.
 */
const settings: PeerOptions = { ...BROKER };
const REFRESH = 3_600_000;
let freshAt = -Infinity;
async function relays(): Promise<PeerOptions> {
  if (RELAY && Date.now() - freshAt > REFRESH) {
    try {
      const r = await fetch(RELAY, { signal: AbortSignal.timeout(4000) });
      const { iceServers } = await r.json();
      if (r.ok && Array.isArray(iceServers) && iceServers.length) {
        settings.config = Object.assign(settings.config ?? {}, { iceServers });
        freshAt = Date.now();
      }
    } catch { /* keep the last keys, or PeerJS's own relays */ }
  }
  return settings;
}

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
  let peer: Peer | null = null;
  let hiddenAt = 0;
  const table = new Table(saved, (r) => alive && h.keep(r));
  const links = new Map<DataConnection, Link>();
  const sleep = stayAwake();

  const listen = async (): Promise<void> => {
    const options = await relays();
    if (!alive || peer) return;
    const p = (peer = new Peer(idFor(saved.code), options));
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
        peer = null;
        p.destroy();
        setTimeout(listen, 2500);
      }
    });
  };
  void listen();

  const beat = setInterval(() => {
    void relays();
    for (const [c, link] of links) if (Date.now() - link.seen > SILENT) {
      links.delete(c);
      table.closed(link);
      c.close();
    }
  }, 3000);
  const back = (): void => {
    if (document.visibilityState !== 'visible') hiddenAt = Date.now();
    else if (!peer) return; // a new line is already on its way
    else if (Date.now() - hiddenAt > 15_000 && table.guests() < 1) {
      // The phone probably dropped the line while the page was away. Start a fresh one.
      const old = peer;
      peer = null;
      old.destroy();
      setTimeout(listen, 300);
    } else if (!peer.destroyed && (peer.open || peer.disconnected)) {
      // Even a short trip to another app, to send the link, can kill the line to the broker without
      // a word, and then nobody can find the table. Renew it. Connected friends are not affected.
      peer.disconnect();
      peer.reconnect();
    }
  };
  document.addEventListener('visibilitychange', back);

  // The host plays through the same door as everyone else.
  const own: Link = { own: true, token: null, seen: 0, send: (m) => {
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
  let answered = false; // the host replied, so only the network can be in the way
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
      return h.message({ t: 'bye', why: answered
        ? 'Your network or the host’s blocks the connection. Try other Wi-Fi or mobile data, then tap the link again.'
        : 'Could not reach the table. Ask the host to keep the game open, then tap the link again.' });
    }
    h.status(answered ? 'Found the host, but the network blocks the connection. Retrying…' : 'Waiting for the host…');
    timer = setTimeout(connect, 2000);
  };
  const connect = async (): Promise<void> => {
    const options = await relays();
    if (!alive || peer) return;
    answered = false;
    const p = (peer = new Peer(options));
    const mine = (f: () => void) => () => { if (alive && p === peer) f(); };
    timer = setTimeout(mine(retry), 15_000);
    p.on('error', mine(retry));
    p.on('open', mine(() => {
      const c = p.connect(idFor(code), { reliable: true });
      const pc = c.peerConnection;
      pc.addEventListener('signalingstatechange', mine(() => { if (pc.remoteDescription) answered = true; }));
      c.on('open', mine(() => {
        clearTimeout(timer);
        line = c;
        answered = false;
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
  void connect();

  return {
    tell: (m) => { if (line?.open) void line.send(m); },
    leave() {
      if (line?.open) void line.send({ t: 'leave' });
      stop();
    },
  };
}

/** The host is another person's browser, so a view may hold plain words only, never markup. */
export function safe(m: any): boolean {
  if (!m || typeof m !== 'object') return false;
  if (m.t === 'pong') return true;
  if (m.t === 'bye') return typeof m.why === 'string';
  if (m.t === 'room' || m.t === 'pick') {
    return (m.t === 'room' ? [0, 1, 2, 3].includes(m.you) && typeof m.host === 'boolean' : m.taken === undefined || typeof m.taken === 'boolean') &&
      typeof m.title === 'string' && m.title.length < 30 && Array.isArray(m.players) && m.players.length === 4 &&
      m.players.every((p: any) => p && typeof p.name === 'string' && p.name.length < 20 && (p.avatar === null || isAvatar(p.avatar)));
  }
  const plain = (x: any): boolean =>
    typeof x === 'string' ? /^[a-zA-Z]{0,12}$/.test(x)
      : typeof x === 'number' ? Number.isInteger(x) && Math.abs(x) < 1e6
        : x === null || typeof x === 'boolean' || (typeof x === 'object' && Object.values(x).every(plain));
  return m.t === 'view' && !!m.view && plain(m.view) && Array.isArray(m.view.hand) && Array.isArray(m.view.counts) && m.view.counts.every((n: number) => n >= 0 && n <= 8);
}
