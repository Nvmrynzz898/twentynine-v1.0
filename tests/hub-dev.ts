// The friends server on this computer, for browser tests: npx tsx tests/hub-dev.ts [port]
import { DatabaseSync } from 'node:sqlite';
import { WebSocketServer } from 'ws';
import { Hub, hashIp } from '../server/hub';

const db = new DatabaseSync(':memory:');
const hub = new Hub({ all: (sql, ...params) => db.prepare(sql).all(...params) }, Date.now);
const port = Number(process.argv[2] ?? 9020);
const ip = await hashIp('local');

new WebSocketServer({ port, path: '/hub' }, () => console.log(`Hub on ws://localhost:${port}/hub`)).on('connection', (ws) => {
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
