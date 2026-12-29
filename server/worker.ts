// Three routes: /hub is the friends server (hub.ts), /post carries messages when a network blocks
// direct connections (post.ts), and /ice is an optional extra relay.
// /ice hands out short-lived relay (TURN) keys, so the permanent key never reaches the public page.
// The origin check stops other websites, not a determined person: watch usage in the Cloudflare dashboard.
import { DurableObject } from 'cloudflare:workers';
import { Conn, Hub, Mine, WINDOW, hashIp } from './hub';
import { Post, Sock, Who } from './post';
import { CODE } from './protocol';

interface Env {
  TURN_KEY_ID?: string;
  TURN_API_TOKEN?: string;
  HUB: { getByName(name: string): { fetch(req: Request): Promise<Response> } };
  POST: Env['HUB'];
}

const ORIGINS = ['https://nvmrynzz898.github.io', 'https://localhost']; // the second is the Android app
const LIFE = 86_400; // seconds. Longer than any match; pages refresh hourly.

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get('Origin') ?? '';
    if (!ORIGINS.includes(origin)) return new Response('Not allowed', { status: 403 });
    const { pathname } = new URL(req.url);
    if (pathname === '/hub') return env.HUB.getByName('hub').fetch(req);
    if (pathname === '/post') {
      const code = new URL(req.url).searchParams.get('code') ?? '';
      return CODE.test(code) ? env.POST.getByName(code).fetch(req) : new Response('Bad code', { status: 400 });
    }
    const headers = { 'Access-Control-Allow-Origin': origin, 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (pathname !== '/ice') return new Response('Not found', { status: 404, headers });
    if (req.method !== 'GET') return new Response('Use GET', { status: 405, headers });
    if (!env.TURN_KEY_ID || !env.TURN_API_TOKEN) return Response.json({ iceServers: [] }, { headers });

    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: LIFE }),
    });
    if (!r.ok) return new Response('Relay unavailable', { status: 502, headers });
    const { iceServers } = (await r.json()) as { iceServers: { urls: string | string[] }[] };
    // Browsers block port 53, and waiting for it slows joining down.
    const usable = iceServers
      .map((s) => ({ ...s, urls: [s.urls].flat().filter((u) => !/:53(\?|$)/.test(u)) }))
      .filter((s) => s.urls.length);
    return Response.json({ iceServers: usable }, { headers });
  },
};

/** The one hub. It sleeps while nobody talks: sockets stay open and carry their state as attachments. */
export class HubObject extends DurableObject<Env> {
  private hub: Hub;
  private conns = new WeakMap<ServerSocket, Conn>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.hub = new Hub({ all: (sql, ...params) => ctx.storage.sql.exec(sql, ...params).toArray() }, Date.now);
    this.hub.onSignup = () => void ctx.storage.setAlarm(Date.now() + WINDOW + 1000);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    for (const ws of ctx.getWebSockets()) this.conn(ws);
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Use a WebSocket', { status: 426 });
    const ip = await hashIp(req.headers.get('CF-Connecting-IP') ?? '');
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    this.conn(pair[1], { ip });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: ServerSocket, data: string | ArrayBuffer) {
    if (typeof data === 'string') await this.hub.message(this.conn(ws), data);
  }
  webSocketClose(ws: ServerSocket) { this.hub.close(this.conn(ws)); }
  webSocketError(ws: ServerSocket) { this.hub.close(this.conn(ws)); }
  alarm() { this.hub.sweep(); }

  private conn(ws: ServerSocket, mine?: Mine): Conn {
    let conn = this.conns.get(ws);
    if (!conn) {
      conn = {
        send: (text) => ws.send(text),
        close: () => ws.close(1008, 'Too many messages'),
        save: (m) => ws.serializeAttachment(m),
      };
      this.conns.set(ws, conn);
      this.hub.open(conn, mine ?? (ws.deserializeAttachment() as Mine));
    }
    return conn;
  }
}

/** One table's messages. */
export class PostObject extends DurableObject<Env> {
  private post = new Post(() => this.socks(), Date.now);

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Use a WebSocket', { status: 426 });
    const { searchParams: q } = new URL(req.url);
    const who = this.post.admit(q.get('role'), q.get('key'));
    if (!who) return new Response('No host, or the table is full', { status: 409 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment(who);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  webSocketMessage(ws: ServerSocket, data: string | ArrayBuffer) {
    const from = sock(ws);
    if (from && typeof data === 'string') this.post.message(from, data);
  }
  webSocketClose(ws: ServerSocket) { this.gone(ws); }
  webSocketError(ws: ServerSocket) { this.gone(ws); }

  private gone(ws: ServerSocket) {
    const who = sock(ws)?.who;
    if (who) this.post.closed(who, this.socks(ws));
  }
  private socks(but?: ServerSocket): Sock[] {
    return this.ctx.getWebSockets().filter((w) => w !== but && w.readyState === 1).flatMap((w) => sock(w) ?? []);
  }
}
const socks = new WeakMap<ServerSocket, Sock>();
function sock(ws: ServerSocket): Sock | null {
  let s = socks.get(ws);
  const who = ws.deserializeAttachment() as Who | null;
  if (!s && who) socks.set(ws, (s = { who, send: (t) => ws.send(t), close: (c) => ws.close(c) }));
  return s ?? null;
}
