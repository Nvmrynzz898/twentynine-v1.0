import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Conn, Hub, Mine, WINDOW, hashIp } from '../server/hub';
import { FromServer } from '../server/protocol';

type State = Extract<FromServer, { t: 'state' }>;
const CODE = 'ABCDEFGH', SEATS = ['Asha', null, null, null];

function world() {
  const db = new DatabaseSync(':memory:');
  const all = (sql: string, ...params: (string | number)[]) => db.prepare(sql).all(...params);
  const w = { time: 1e12, hub: null as unknown as Hub, people: [] as Person[], all, sleep };
  /** What hibernation does: memory goes, sockets with their attachments and SQL stay. */
  function sleep() {
    w.hub = new Hub({ all }, () => w.time);
    for (const p of w.people) if (p.open) w.hub.open(p, structuredClone(p.mine));
  }
  sleep();
  return w;
}
type World = ReturnType<typeof world>;

class Person implements Conn {
  mine!: Mine;
  open = true;
  got: string[] = [];
  constructor(public w: World, public key: string = crypto.randomUUID(), ip = 'x') {
    w.people.push(this);
    w.hub.open(this, { ip });
  }
  send(text: string) { this.got.push(text); }
  close() { this.open = false; }
  save(m: Mine) { this.mine = structuredClone(m); }
  leave() { this.open = false; this.w.hub.close(this); }
  say(m: unknown) { return this.w.hub.message(this, typeof m === 'string' ? m : JSON.stringify(m)); }
  hi(name: string) { return this.say({ t: 'hi', name, key: this.key }); }
  host(code = CODE, title = 'Fun') { return this.say({ t: 'host', code, title, seats: SEATS }); }
  at(code = CODE) { return this.say({ t: 'at', code }); }
  get last() { return JSON.parse(this.got.at(-1)!) as FromServer; }
  get state() { return this.got.map((g) => JSON.parse(g) as FromServer).filter((m) => m.t === 'state').at(-1) as State; }
}

async function join(w: World, name: string, key?: string, ip?: string) {
  const p = new Person(w, key, ip);
  await p.hi(name);
  return p;
}

/** Asha hosts, Bela sits there too, Chad is elsewhere. */
async function three() {
  const w = world();
  const [a, b, c] = [await join(w, 'Asha'), await join(w, 'Bela'), await join(w, 'Chad')];
  await a.host(); await a.at(); await b.at();
  return { w, a, b, c };
}
async function befriend(a: Person, b: Person) {
  await a.say({ t: 'ask', name: b.state.name });
  await b.say({ t: 'accept', name: a.state.name });
}

test('only accepted friends see a table', async () => {
  const { a, b, c } = await three();
  assert.deepEqual(a.state.here, ['Bela']);
  assert.deepEqual([b.state.tables, c.state.tables], [[], []]);
  await b.say({ t: 'ask', name: 'asha' });
  assert.deepEqual([b.state.sent, a.state.asks, b.state.tables], [['Asha'], ['Bela'], []]);
  await a.say({ t: 'accept', name: 'Bela' });
  assert.deepEqual(b.state.friends, [{ name: 'Asha', on: true }]);
  assert.deepEqual(b.state.tables, [{ code: CODE, title: 'Fun', seats: SEATS, host: 'Asha' }]);
  assert.equal(c.got.length, 1);
  await a.say({ t: 'drop', name: 'Bela' });
  assert.deepEqual([b.state.friends, b.state.tables], [[], []]);
});

test('refuse, take back, and asking each other', async () => {
  const { a, b } = await three();
  await a.say({ t: 'ask', name: 'Bela' });
  await b.say({ t: 'drop', name: 'Asha' }); // not hers to take back
  assert.deepEqual(b.state.asks, ['Asha']);
  await b.say({ t: 'refuse', name: 'Asha' });
  assert.deepEqual(a.state.sent, []);
  await a.say({ t: 'accept', name: 'Bela' }); // nobody asked
  await a.say({ t: 'ask', name: 'Bela' });
  await a.say({ t: 'drop', name: 'Bela' });
  assert.deepEqual([b.state.asks, a.state.friends], [[], []]);
  await a.say({ t: 'ask', name: 'Bela' });
  await b.say({ t: 'ask', name: 'Asha' });
  assert.equal(a.state.friends.length, 1);
});

test('names belong to a key, ignoring case', async () => {
  const { w, a, b } = await three();
  await befriend(a, b);
  for (const name of ['Asha', 'aSHA', 'Ａsha']) assert.deepEqual((await join(w, name)).last, { t: 'no', why: 'taken' });
  await a.hi('bela');
  assert.deepEqual(a.last, { t: 'no', why: 'taken' });
  await a.hi('Asha 2');
  assert.equal(a.state.name, 'Asha 2');
  assert.deepEqual([b.state.friends[0].name, b.state.here, b.state.tables[0].host], ['Asha 2', ['Asha 2'], 'Asha 2']);
  assert.equal((await join(w, 'Asha')).state.name, 'Asha');
  assert.deepEqual((await join(w, '<b>')).last, { t: 'no', why: 'bad' });
});

test('asking needs a shared open table', async () => {
  const { a, b, c } = await three();
  await c.at('ZZZZZZZZ');
  await c.say({ t: 'ask', name: 'Asha' });
  await a.say({ t: 'ask', name: 'Chad' });
  await a.say({ t: 'ask', name: 'Asha' });
  assert.deepEqual([a.state.asks, a.state.sent, c.state.sent], [[], [], []]);
  await b.say({ t: 'away' });
  await b.say({ t: 'ask', name: 'Asha' });
  assert.deepEqual([a.state.asks, a.state.here], [[], []]);
});

test('a table ends with its host and can come back', async () => {
  const { w, a, b } = await three();
  await befriend(a, b);
  a.leave();
  assert.deepEqual([b.state.tables, b.state.here, b.state.friends[0].on], [[], [], false]);
  await b.at(); // too early
  const again = await join(w, 'Asha', a.key);
  await again.host(); await again.at();
  assert.deepEqual([b.state.tables.length, b.state.here], [1, []]);
  await b.at();
  assert.deepEqual([b.state.here, again.state.here], [['Asha'], ['Bela']]);
  await again.say({ t: 'unhost' });
  assert.deepEqual([b.state.tables, b.state.here], [[], []]);
});

test('a code cannot be taken over, except by its own host', async () => {
  const { w, a, b } = await three();
  await befriend(a, b);
  await b.host(CODE, 'Mine');
  assert.deepEqual([a.state.tables, b.state.tables[0].title], [[], 'Fun']);
  const tab = await join(w, 'Asha', a.key);
  await tab.host(CODE, 'New');
  a.leave(); // the old connection no longer owns it
  assert.deepEqual(b.state.tables.map((t) => t.title), ['New']);
  await tab.host('BBBBBBBB');
  assert.deepEqual([b.state.tables.map((t) => t.code), b.state.here], [['BBBBBBBB'], []]);
});

test('bad input is ignored', async () => {
  const { w, a, b } = await three();
  await befriend(a, b);
  const before = b.got.length;
  const host = { t: 'host', code: CODE, title: 'Bad', seats: SEATS };
  for (const m of [
    '', '{', 'null', '3', '[]', {}, { t: 'x' }, { t: 'at', code: 5 }, { t: 'ask' }, { t: 'drop', name: {} }, { t: 'hi', name: 'Asha', key: 'x' },
    { ...host, code: 'abc' }, { ...host, title: '\u0007 ' }, { ...host, title: 'x'.repeat(25) }, { ...host, title: 1 },
    { ...host, seats: [null] }, { ...host, seats: 'abcd' }, { ...host, seats: [1, null, null, null] },
    { ...host, seats: ['x'.repeat(15), null, null, null] }, { ...host, pad: 'x'.repeat(2048) },
  ]) await a.say(m);
  assert.equal(b.got.length, before);
  await a.host(CODE, 'Fun\u0000'); // cleaned, so unchanged
  assert.equal(b.got.length, before);
  const early = new Person(w);
  await early.host('CCCCCCCC'); await early.at();
  assert.deepEqual(early.got, []);
});

test('a flood closes the connection', async () => {
  const { a, b } = await three();
  await befriend(a, b);
  for (let i = 0; i < 60; i++) await a.say('x');
  assert.equal(a.open, false);
  assert.deepEqual(b.state.tables, []);
});

test('friends and requests are capped', async () => {
  const { w, a, b } = await three();
  const add = (n: number, ok: number, from: number) => {
    for (let i = 0; i < n; i++) w.all('INSERT INTO links VALUES (1, ?, ?)', from + i, ok);
  };
  add(20, 0, 1000);
  await a.say({ t: 'ask', name: 'Bela' });
  assert.deepEqual(b.state.asks, []);
  w.all('DELETE FROM links');
  add(100, 1, 1000);
  await b.say({ t: 'ask', name: 'Asha' });
  await a.say({ t: 'accept', name: 'Bela' });
  assert.deepEqual(b.state.friends, []);
});

test('sign-ups are limited per address for a while', async () => {
  const w = world();
  const first = await join(w, 'Name 0', undefined, 'home');
  for (let i = 1; i < 10; i++) await join(w, `Name ${i}`, undefined, 'home');
  assert.deepEqual((await join(w, 'Late', undefined, 'home')).last, { t: 'no', why: 'slow' });
  assert.equal((await join(w, 'Late', undefined, 'other')).last.t, 'state');
  assert.equal((await join(w, 'Name 0', first.key, 'home')).last.t, 'state');
  w.time += WINDOW;
  w.hub.sweep();
  assert.deepEqual(w.all('SELECT * FROM signups'), []);
  assert.equal((await join(w, 'Later', undefined, 'home')).last.t, 'state');
  assert.equal(await hashIp('2001:db8::1'), await hashIp('2001:db8:0:0:9::2'));
  assert.notEqual(await hashIp('2001:db8::1'), await hashIp('2001:db8:0:1::1'));
});

test('nothing secret is sent or stored', async () => {
  const { w, a, b, c } = await three();
  await befriend(a, b);
  const sent = w.people.flatMap((p) => p.got).join();
  const kept = JSON.stringify([w.all('SELECT * FROM users'), w.people.map((p) => p.mine)]);
  for (const r of w.all('SELECT key FROM users')) assert.ok(!sent.includes(r.key as string));
  for (const p of [a, b, c]) assert.ok(!sent.includes(p.key) && !kept.includes(p.key));
  assert.ok(!c.got.join().includes('Asha') && !sent.includes('Chad"]') && !sent.includes('"ip"'));
  for (const g of b.got) assert.deepEqual(Object.keys(JSON.parse(g)), ['t', 'name', 'friends', 'asks', 'sent', 'here', 'tables']);
});

test('sleeping loses nothing', async () => {
  const { w, a, b, c } = await three();
  await befriend(a, b);
  const before = b.state;
  w.sleep();
  await c.at();
  assert.deepEqual(b.state, { ...before, here: ['Asha', 'Chad'] });
  w.sleep();
  a.leave();
  assert.deepEqual([b.state.tables, b.state.here, c.state.here], [[], [], []]);
});

test('messages sent right after hi wait for it', async () => {
  const p = new Person(world());
  void p.hi('Dev');
  void p.host();
  await p.at();
  assert.equal(p.mine.at, CODE);
  assert.equal(p.got.length, 1); // the rest changed nothing they can see
});
