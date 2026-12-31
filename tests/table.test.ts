import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { AVATAR_COUNT, BOTS, Link, Saved, Table } from '../engine/table';
import { DEFAULT_RULES, seeded } from '../engine/rules';
import { act, newMatch } from '../engine/state';

const tok = (n: string): string => n.padEnd(20, '-');
const blank = (): Saved => ({ code: 'abc', rules: DEFAULT_RULES, seats: [null, null, null, null], game: null, at: 0 });

class Fake implements Link {
  token = null;
  seen = 0;
  got: any[] = [];
  shut = false;
  constructor(private t: Table, public own?: boolean) {}
  send(m: unknown): void { this.got.push(structuredClone(m)); }
  close(): void { this.shut = true; }
  say(m: unknown): this { this.t.message(this, m); return this; }
  hello(n: string, name = n): this { return this.say({ t: 'hello', token: tok(n), name }); }
  all(t: string): any[] { return this.got.filter((m) => m.t === t); }
  last(t: string): any { return this.all(t).at(-1); }
}

/** A table with its host, closed again when the test ends. */
function open(f: (x: { r: Saved; t: Table; host: Fake; join: (n: string, seat?: number) => Fake }) => void, r = blank()): void {
  const t = new Table(r, () => {});
  try {
    const host = new Fake(t, true).hello('Hana');
    f({ r, t, host, join: (n, seat) => {
      const l = new Fake(t).hello(n);
      return seat === undefined ? l : l.say({ t: 'take', seat });
    } });
  } finally { t.shut(); }
}

test('an old saved table loads with the defaults, and the host sits at 0', () => open(({ host }) => {
  const m = host.last('room');
  assert.equal(m.title, "Hana's table");
  assert.equal(m.host, true);
  assert.equal(m.you, 0);
  assert.deepEqual(m.players[0], { name: 'Hana', bot: false, on: true, avatar: null });
  assert.deepEqual(m.players.slice(1).map((p: any) => [p.name, p.avatar]), BOTS.slice(1).map((b) => [b.name, b.avatar]));
}));

test('a stranger picks a seat; two friends cannot take the same one', () => open(({ r, t, host, join }) => {
  const a = join('Ana');
  const b = join('Ben');
  assert.deepEqual(Object.keys(a.last('pick')).sort(), ['code', 'players', 'started', 't', 'title']);
  assert.equal(r.seats.filter(Boolean).length, 1);
  assert.equal(t.guests(), 0);
  a.say({ t: 'take', seat: 9 }).say({ t: 'take', seat: 1 });
  assert.equal(a.last('room').you, 1);
  assert.equal(a.last('room').host, false);
  assert.equal(b.last('pick').players[1].name, 'Ana');
  b.say({ t: 'take', seat: 1 });
  assert.equal(b.last('pick').taken, true);
  assert.equal(r.seats[1]!.name, 'Ana');
  b.say({ t: 'take', seat: 3 });
  assert.equal(b.last('room').you, 3);
  assert.equal(host.last('room').players[3].name, 'Ben');
  assert.equal(t.guests(), 2);
}));

test('a token holds one seat, and returns to it', () => open(({ r, join }) => {
  const a = join('Ana');
  const again = join('Ana');
  assert.ok(a.shut);
  a.say({ t: 'take', seat: 1 });
  assert.equal(r.seats[1], null);
  again.say({ t: 'take', seat: 2 }).say({ t: 'take', seat: 3 });
  assert.equal(r.seats[3], null);
  const back = join('Ana');
  assert.ok(again.shut);
  assert.equal(back.last('room').you, 2);
  assert.equal(back.last('pick'), undefined);
}));

test('a full table says goodbye, also to someone still waiting', () => open(({ t, join }) => {
  const late = join('Late');
  join('Ana', 1);
  join('Ben', 2);
  assert.equal(late.last('bye'), undefined);
  join('Cy', 3);
  assert.equal(late.last('bye').why, 'That table is full.');
  assert.equal(join('Dan').last('bye').why, 'That table is full.');
  assert.equal(t.guests(), 3);
}));

test('a waiting link sees no cards and cannot act, but gets its pong', () => open(({ r, host, join }) => {
  const w = join('Ana');
  host.say({ t: 'start' });
  assert.equal(w.last('pick').started, true);
  const game = r.game;
  w.say({ t: 'act', a: { t: 'pass' } }).say({ t: 'start' }).say({ t: 'again' }).say({ t: 'sit', seat: 1 }).say({ t: 'name', name: 'X' }).say({ t: 'ping' });
  assert.equal(r.game, game);
  assert.equal(r.seats.filter(Boolean).length, 1);
  assert.deepEqual(w.last('pong'), { t: 'pong' });
  assert.deepEqual([w.all('view').length, w.all('room').length], [0, 0]);
  // A seated player who starts over under a new token must lose the old view too.
  const s = join('Ben', 1).hello('Other');
  s.got = [];
  host.say({ t: 'title', title: 'x' });
  assert.deepEqual(s.got.map((m) => m.t), ['pick']);
  w.say({ t: 'leave' });
  w.got = [];
  host.say({ t: 'title', title: 'y' });
  assert.equal(w.got.length, 0);
}));

test('taking a seat mid-match keeps the hands and shows only that one', () => open(({ r, host, join }) => {
  host.say({ t: 'start' });
  const before = structuredClone(r.game!);
  const views = host.all('view').length;
  const a = join('Ana', 2);
  assert.deepEqual(r.game, before);
  assert.equal(host.all('view').length, views);
  assert.equal(a.all('view').length, 1);
  const { view } = a.last('view');
  assert.deepEqual([...view.hand].sort(), [...before.hands[2]].sort());
  assert.deepEqual(view.counts, before.hands.map((h) => h.length));
}));

test('only the host starts, names bots and sets the title, whatever a message claims', () => open(({ r, host, join }) => {
  const a = join('Ana', 1);
  const forged = { own: true, host: true };
  a.hello('Ana').say({ t: 'hello', token: tok('Ana'), name: 'Ana', ...forged });
  a.say({ t: 'start', ...forged }).say({ t: 'bot', seat: 2, name: 'Evil', avatar: 1, ...forged }).say({ t: 'title', title: 'Evil', ...forged });
  assert.equal(r.game, null);
  assert.equal(r.bots, undefined);
  assert.equal(r.title, undefined);
  assert.equal(a.last('room').host, false);
  new Fake((a as any).t).say({ t: 'hello', token: tok('Eve'), name: 'Eve', ...forged });
  assert.equal(r.seats.filter(Boolean).length, 2);
  host.say({ t: 'start' });
  assert.ok(r.game);
}));

test('bots and title are cleaned and checked', () => open(({ r, host, join }) => {
  const bot = (seat: any, name: any, avatar: any): any => {
    host.say({ t: 'bot', seat, name, avatar });
    return host.last('room').players[seat];
  };
  assert.deepEqual(bot(2, ' Robo\u0000 with a long name', 7), { name: 'Robo with a lo', bot: true, on: true, avatar: 7 });
  for (const bad of [AVATAR_COUNT, -1, 1.5, '1', null, undefined]) assert.equal(bot(2, 'No', bad).avatar, 7);
  assert.equal(bot(2, '  ', 5).name, BOTS[2].name);
  join('Ana', 1);
  assert.equal(bot(1, 'No', 3).name, 'Ana');
  bot(9, 'No', 3);
  assert.deepEqual(r.bots, [null, null, { name: BOTS[2].name, avatar: 5 }, null]);
  host.say({ t: 'start' });
  assert.equal(bot(2, 'Late', 1).avatar, 5);
  host.say({ t: 'title', title: 'T'.repeat(40) });
  assert.equal(host.last('room').title, 'T'.repeat(24));
  host.say({ t: 'title', title: ' ' });
  assert.equal(host.last('room').title, "Hana's table");
}));

test('bots stay with their seat when people sit elsewhere or leave', () => open(({ host, join }) => {
  host.say({ t: 'bot', seat: 1, name: 'Uno', avatar: 6 });
  const a = join('Ana', 1).say({ t: 'sit', seat: 3 });
  const uno = { name: 'Uno', bot: true, on: true, avatar: 6 };
  assert.deepEqual(host.last('room').players[1], uno);
  a.say({ t: 'sit', seat: 1 });
  assert.equal(host.last('room').players[3].name, BOTS[3].name);
  a.say({ t: 'leave' });
  assert.deepEqual(host.last('room').players[1], uno);
  host.say({ t: 'sit', seat: 2 });
  assert.equal(host.last('room').title, "Hana's table");
}));

/** A saved table in the middle of a hand that seat 0's team has already won. */
function decided(): Saved {
  const r = blank();
  const s = newMatch({ double: false, single: false }, seeded(3), 3);
  act(s, 0, { t: 'bid', n: 16 }, Math.random);
  for (const p of [1, 2, 3] as const) act(s, p, { t: 'pass' }, Math.random);
  act(s, 0, { t: 'trump', mode: 'suit', suit: 0 }, Math.random);
  r.game = Object.assign(s, { points: [22, 1], tricks: [5, 1], shown: true });
  return r;
}

test('any seated player may skip a decided hand, once; an open one goes on', () => open(({ r, join }) => {
  const a = join('Ana', 1);
  assert.equal(a.last('view').view.canSkip, true);
  a.say({ t: 'act', a: { t: 'skip' } });
  assert.deepEqual(r.game!.scores, [1, 0]);
  assert.equal(a.last('view').view.phase, 'handEnd');
  a.say({ t: 'act', a: { t: 'skip' } });
  assert.deepEqual(r.game!.scores, [1, 0]);
  a.say({ t: 'act', a: { t: 'next' } }).say({ t: 'act', a: { t: 'skip' } });
  assert.equal(r.game!.phase, 'bid');
}, decided()));

test('safe() lets real messages through and drops odd ones', async () => {
  // Node cannot load peerjs directly, so bundle it as the build does.
  const { outputFiles } = await build({
    entryPoints: ['web/net.ts'], bundle: true, write: false, format: 'esm', define: { BROKER: '{}', RELAY: '""', TEST: 'false' },
  });
  const { safe } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
  open(({ join }) => {
    const w = join('Ana');
    const pick = w.last('pick');
    const room = w.say({ t: 'take', seat: 1 }).last('room');
    for (const m of [pick, room, { ...pick, taken: true }]) assert.ok(safe(m));
    for (const bad of [{ taken: 1 }, { title: 5 }, { title: 'x'.repeat(30) }, { players: [] }]) assert.ok(!safe({ ...pick, ...bad }));
    assert.ok(!safe({ ...room, host: 'yes' }));
    const view = { hand: [1], counts: [1, 1, 1, 1], canSkip: true, result: { kind: 'bid', won: true, full: true } };
    assert.ok(safe({ t: 'view', view }));
    assert.ok(!safe({ t: 'view', view: { ...view, canSkip: '<b>' } }));
    for (const avatar of [8, -1, 0.5, '<b>', undefined]) {
      for (const m of [pick, room]) assert.ok(!safe({ ...m, players: m.players.map((p: any) => ({ ...p, avatar })) }));
    }
  });
});

test('a player who is here may think for as long as they like; one who dropped gets 12 seconds', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1e12 });
  try {
    open(({ r, t, host, join }) => {
      const ana = join('Ana', 1);
      host.say({ t: 'start' });
      r.game!.turn = 1;
      const moves = (): number => r.game!.bids.filter((x) => x !== null).length + r.game!.passed.filter(Boolean).length;
      t.message(ana, { t: 'name', name: 'Ana' }); // makes the table plan again
      mock.timers.tick(600_000);
      assert.equal(moves(), 0);
      t.closed(ana);
      mock.timers.tick(11_000);
      assert.equal(moves(), 0);
      mock.timers.tick(1_500);
      assert.equal(moves(), 1);
    });
  } finally { mock.timers.reset(); }
});
