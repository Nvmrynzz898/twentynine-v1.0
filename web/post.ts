// The way round for networks that block direct connections: messages travel through our own server.
// Host and friend agree on a key that never leaves their browsers, so the server passes sealed letters.

declare const POST: string; // set by the build: the server's address, or empty for none
export const hasPost = typeof POST === 'string' && !!POST; // unit tests run without a build

type Raw = { d?: unknown; i?: unknown; on?: unknown; end?: unknown };
const b64 = (b: ArrayBuffer): string => btoa(Array.from(new Uint8Array(b), (x) => String.fromCharCode(x)).join(''));
const bytes = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** One sealed line. Each side sends its public key first; numbered letters stop copies and swaps. */
class Sealed {
  private pair = crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']) as Promise<CryptoKeyPair>;
  private key: CryptoKey | null = null;
  private out = 0;
  private in = 0;
  private sending: Promise<void> = Promise.resolve();
  private reading: Promise<void> = Promise.resolve();
  constructor(private side: 0 | 1, private raw: (d: string) => void, private got: (m: any) => void, private broken: () => void, private ready = () => {}) {
    void this.pair.then(async (p) => raw(b64(await crypto.subtle.exportKey('raw', p.publicKey))));
  }
  private iv(side: number, n: number): Uint8Array<ArrayBuffer> {
    const b = new Uint8Array(12);
    b[0] = side;
    new DataView(b.buffer).setUint32(8, n);
    return b;
  }
  send(m: unknown): void {
    this.sending = this.sending.then(async () => {
      if (!this.key) return;
      const iv = this.iv(this.side, this.out++);
      this.raw(b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, new TextEncoder().encode(JSON.stringify(m)))));
    }).catch(this.broken);
  }
  read(d: string): void {
    this.reading = this.reading.then(async () => {
      if (!this.key) {
        const theirs = await crypto.subtle.importKey('raw', bytes(d), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
        this.key = await crypto.subtle.deriveKey({ name: 'ECDH', public: theirs }, (await this.pair).privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        return this.ready();
      }
      const iv = this.iv(1 - this.side, this.in++);
      const text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, this.key, bytes(d));
      this.got(JSON.parse(new TextDecoder().decode(text)));
    }).catch(this.broken);
  }
}

const parse = (e: MessageEvent): Raw | null => {
  try { return JSON.parse(e.data); } catch { return null; }
};

export interface Caller { got(m: any): void; gone(): void }
/** Host: take calls through the server while the table is open. `call` answers each new friend. */
export function takeCalls(code: string, token: string, call: (send: (m: unknown) => void, close: () => void) => Caller): { check(): void; stop(): void } {
  let alive = true;
  let ws: WebSocket | null = null;
  let heard = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const proof = crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${token} ${code}`))
    .then((h) => Array.from(new Uint8Array(h), (x) => x.toString(16).padStart(2, '0')).join(''));

  const dial = async (): Promise<void> => {
    const key = await proof;
    if (!alive) return;
    const w = (ws = new WebSocket(`${POST}?code=${code}&role=host&key=${key}`));
    const calls = new Map<string, { line: Sealed; who: Caller }>();
    const put = (m: unknown): void => { if (w.readyState === 1) w.send(JSON.stringify(m)); };
    w.onmessage = (e) => {
      heard = Date.now();
      const m = parse(e);
      if (!m || typeof m.i !== 'string') return;
      const i = m.i;
      const old = calls.get(i);
      if (m.on && !old) {
        const close = (): void => {
          if (!calls.delete(i)) return;
          put({ i, end: 1 });
          who.gone();
        };
        const line = new Sealed(0, (d) => put({ i, d }), (x) => who.got(x), close);
        const who = call((x) => line.send(x), close);
        calls.set(i, { line, who });
      } else if (m.end && old) {
        calls.delete(i);
        old.who.gone();
      } else if (typeof m.d === 'string') old?.line.read(m.d);
    };
    w.onclose = () => {
      for (const c of calls.values()) c.who.gone();
      calls.clear();
      if (alive && w === ws) timer = setTimeout(dial, 3000);
    };
  };
  void dial();
  /** Ask for a sign of life. A line that died without a word is dialled again. */
  const check = (): void => {
    const w = ws;
    if (w?.readyState !== 1) return;
    const asked = Date.now();
    w.send('ping');
    setTimeout(() => {
      if (!alive || w !== ws || heard >= asked) return;
      w.onclose?.(new CloseEvent('close'));
      w.onclose = null;
      w.close();
    }, 4000);
  };
  const beat = setInterval(check, 25_000);
  return {
    check,
    stop() {
      alive = false;
      clearInterval(beat);
      clearTimeout(timer);
      setTimeout(() => ws?.close(), 400); // let the goodbye out first
    },
  };
}

/** Friend: reach the host through the server. */
export function callHost(code: string, on: { open(): void; got(m: any): void; gone(): void }): { send(m: unknown): void; close(): void } {
  const w = new WebSocket(`${POST}?code=${code}`);
  let line: Sealed | null = null;
  w.onopen = () => {
    line = new Sealed(1, (d) => { if (w.readyState === 1) w.send(JSON.stringify({ d })); }, on.got, () => w.close(), on.open);
  };
  w.onmessage = (e) => {
    const m = parse(e);
    if (typeof m?.d === 'string') line?.read(m.d);
  };
  w.onclose = () => on.gone();
  return { send: (m) => line?.send(m), close: () => w.close() };
}
