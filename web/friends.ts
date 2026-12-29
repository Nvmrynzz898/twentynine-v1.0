// The line to the server: who my friends are and which tables they have open.
// Everything here is extra. Without a server, bots and links still work.
import { FromServer, NAME, ToServer } from '../server/protocol';

declare const HUB: string; // set by the build: the server's address, or empty for none

export type Known = Extract<FromServer, { t: 'state' }>;
type Hosted = Extract<ToServer, { t: 'host' }>;

export const hasServer = !!HUB;
export let known: Known | null = null;
/** Why the friends list is not there, in plain words. */
export let trouble = '';

let changed: () => void = () => {};
let line: WebSocket | null = null;
let me: { name: string; key: string } | null = null;
let hosted: Hosted | null = null;
let sitting: string | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let delay = 1000;

const WHY = {
  taken: 'Someone else has that name. Try another.',
  bad: 'A name needs 3 to 14 letters or numbers.',
  slow: 'Too many tries. Wait a minute.',
};

export function onChange(f: () => void): void { changed = f; }

/** Go online under this name, or change to it. */
export function signIn(name: string, key: string): void {
  if (!HUB || (me?.name === name && line)) return;
  hangUp();
  me = null;
  trouble = name && !NAME.test(name) ? WHY.bad : '';
  if (name && !trouble) {
    me = { name, key };
    delay = 1000;
    dial();
  }
  changed();
}

function hangUp(): void {
  clearTimeout(retry);
  const old = line;
  line = null;
  known = null;
  old?.close();
}

function dial(): void {
  clearTimeout(retry);
  const ws = (line = new WebSocket(HUB));
  let heard = Date.now();
  const beat = setInterval(() => {
    if (Date.now() - heard > 60_000) ws.close();
    else if (ws.readyState === 1) {
      ws.send('ping');
      if (sitting) tell({ t: 'at', code: sitting }); // the host may have been away and come back
    }
  }, 25_000);
  ws.onopen = () => {
    if (ws !== line || !me) return;
    tell({ t: 'hi', ...me });
    if (hosted) tell(hosted);
    if (sitting) tell({ t: 'at', code: sitting });
  };
  ws.onmessage = (e) => {
    heard = Date.now();
    if (ws !== line || e.data === 'pong') return;
    let m: FromServer;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'state') {
      known = m;
      trouble = '';
      delay = 1000;
    } else if (m.t === 'no') {
      hangUp();
      trouble = WHY[m.why] ?? '';
      if (m.why === 'slow') retry = setTimeout(dial, 60_000);
    }
    changed();
  };
  ws.onclose = () => {
    clearInterval(beat);
    if (ws !== line) return;
    line = known = null;
    trouble = 'Friends list is offline. Retrying…';
    retry = setTimeout(dial, delay);
    delay = Math.min(delay * 2, 30_000);
    changed();
  };
}

export function tell(m: ToServer): void {
  if (line?.readyState === 1) line.send(JSON.stringify(m));
}

/** Show my table to friends. Null takes it down. */
export function announce(t: Omit<Hosted, 't'> | null): void {
  const next: Hosted | null = t && { t: 'host', ...t };
  if (JSON.stringify(next) === JSON.stringify(hosted)) return;
  hosted = next;
  tell(next ?? { t: 'unhost' });
}

/** Say which table I sit at, so the others there can add me. */
export function sitAt(code: string | null): void {
  if (code === sitting) return;
  sitting = code;
  tell(code ? { t: 'at', code } : { t: 'away' });
}

/** What the button beside this player should offer. */
export function bond(name: string): 'add' | 'accept' | 'sent' | 'friend' | null {
  if (!known) return null;
  if (known.friends.some((f) => f.name === name)) return 'friend';
  if (known.asks.includes(name)) return 'accept';
  if (known.sent.includes(name)) return 'sent';
  return known.here.includes(name) ? 'add' : null;
}
