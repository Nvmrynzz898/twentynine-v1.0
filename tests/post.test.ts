import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Post, Sock } from '../server/post';

const KEY = 'a'.repeat(64);
function room() {
  let time = 0;
  const socks: (Sock & { got: any[]; shut: number })[] = [];
  const post = new Post(() => socks.filter((s) => !s.shut), () => time);
  const join = (role: string | null, key: string | null = null) => {
    const who = post.admit(role, key);
    if (!who) return null;
    const s = { who, got: [] as any[], shut: 0, send: (t: string) => void s.got.push(JSON.parse(t)), close: (c: number) => void (s.shut = c) };
    socks.push(s);
    return s;
  };
  return { post, join, later: (ms: number) => (time += ms), socks };
}

test('post: letters go only between the host and one friend', () => {
  const { post, join } = room();
  assert.equal(join(null), null, 'no host yet');
  const h = join('host', KEY)!, a = join(null)!, b = join(null)!;
  assert.deepEqual(h.got, [{ i: a.who.id, on: 1 }, { i: b.who.id, on: 1 }]);
  post.message(h, JSON.stringify({ i: a.who.id, d: 'x' }));
  assert.deepEqual([a.got, b.got], [[{ d: 'x' }], []]);
  post.message(a, JSON.stringify({ i: b.who.id, d: 'y' }));
  assert.deepEqual(h.got.at(-1), { i: a.who.id, d: 'y' });
  assert.equal(b.got.length, 0, 'a friend cannot write to a friend');
  post.message(a, JSON.stringify({ i: b.who.id, end: 1 }));
  assert.equal(b.shut, 0, 'nor hang up on one');
});

test('post: nobody can take the host\'s place', () => {
  const { join } = room();
  const h = join('host', KEY)!, a = join(null)!;
  assert.equal(join('host', 'b'.repeat(64)), null);
  assert.equal(join('host', 'short'), null);
  assert.equal(h.shut, 0);
  assert.ok(join('host', KEY), 'the same host may come back');
  assert.ok(h.shut && a.shut, 'and everyone dials again');
});

test('post: limits on friends, size and speed; junk is ignored', () => {
  const { post, join, later } = room();
  const h = join('host', KEY)!;
  const friends = Array.from({ length: 8 }, () => join(null)!);
  assert.equal(join(null), null);
  const n = h.got.length;
  for (const t of ['', '[]', 'null', '{"d":1}', JSON.stringify({ d: 'x'.repeat(3000) })]) post.message(friends[0], t);
  assert.equal(h.got.length, n);
  for (let i = 0; i < 90; i++) post.message(friends[1], '{"d":"x"}');
  later(11_000);
  for (let i = 0; i < 90; i++) post.message(friends[1], '{"d":"x"}');
  assert.equal(friends[1].shut, 0);
  for (let i = 0; i < 20; i++) post.message(friends[1], '{"d":"x"}');
  assert.equal(friends[1].shut, 1008);
});

test('post: when the host goes, friends are told', () => {
  const { post, join, socks } = room();
  const h = join('host', KEY)!, a = join(null)!;
  h.shut = 1;
  post.closed(h.who, socks.filter((s) => !s.shut));
  assert.equal(a.shut, 4004);
});
