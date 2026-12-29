// The server on this computer, for browser tests: npx tsx tests/hub-dev.ts [port]
import { DatabaseSync } from 'node:sqlite';
import { WebSocket, WebSocketServer } from 'ws';
import { Hub, hashIp } from '../server/hub';
import { Post, Sock } from '../server/post';

const db = new DatabaseSync(':memory:');
const hub = new Hub({ all: (sql, ...params) => db.prepare(sql).all(...params) }, Date.now);
const port = Number(process.argv[2] ?? 9020);
const ip = await hashIp('local');

const tables = new Map<string, { post: Post; socks: Set<Sock> }>();
function carry(ws: WebSocket, q: URLSearchParams) {
  const code = q.get('code')!;
  const socks = tables.get(code)?.socks ?? new Set<Sock>();
  const t = tables.get(code) ?? { socks, post: new Post(() => [...socks], Date.now) };
  tables.set(code, t);
  const who = t.post.admit(q.get('role'), q.get('key'));
  if (!who) return ws.close(4004);
  const me: Sock = { who, send: (x) => ws.send(x), close: (c) => { t.socks.delete(me); ws.close(c); } };
  t.socks.add(me);
  ws.on('message', (d) => (String(d) === 'ping' ? ws.send('pong') : t.post.message(me, String(d))));
  ws.on('close', () => { t.socks.delete(me); t.post.closed(who, [...t.socks]); });
}

new WebSocketServer({ port }, () => console.log(`Server on ws://localhost:${port}`)).on('connection', (ws, req) => {
  const url = new URL(req.url!, 'http://x');
  if (url.pathname === '/post') return carry(ws, url.searchParams);
  const conn = { send: (text: string) => ws.send(text), close: () => ws.close(1008), save: () => {} };
  hub.open(conn, { ip });
  ws.on('message', (data, binary) => {
    const text = String(data);
    if (text === 'ping') ws.send('pong');
    else if (!binary) void hub.message(conn, text);
  });
  ws.on('close', () => hub.close(conn));
  ws.on('error', () => hub.close(conn));
});
