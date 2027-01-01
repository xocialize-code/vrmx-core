// A skirt under a long coat (VRMXA §5.2; closet/hide.js underCoat): in a stride both layers fold over between her legs and the skirt
// comes out through the coat, so what of it lies deep under the coat is left out of avatar.vrm, and a shirt's tail in it too.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COAT, underCoat } from '../src/closet/hide.js';

const HIPS = [0, 0.9, 0], lo = (a) => a.reduce((m, v) => Math.min(m, v), Infinity), hi = (a) => a.reduce((m, v) => Math.max(m, v), -Infinity);
// cloth hanging round her, `r` across half, from a height down to another, in rows of 1 cm; `gap`: how far it is open in front, as an angle to each side
const cloth = (r, top, hem, gap = 0, x = 0) => {
  const pos = [], uv = [], idx = [], N = 72, rows = Math.round((top - hem) * 100), from = Math.PI / 2 + gap, all = 2 * Math.PI - 2 * gap;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= N; i++) { const a = from + (all * (gap ? i : i % N)) / N; pos.push(x + r * Math.cos(a), top - j / 100, r * Math.sin(a)); uv.push(0.02 + (0.96 * i) / N, 0.02 + (0.96 * j) / rows); }
  for (let j = 0; j < rows; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  return { pos: Float32Array.from(pos), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) };
};
const garment = (id, t, more = {}) => ({ id, refuse: false, alphaMode: 'OPAQUE', skinned: true, pos: t.pos, idx: t.idx, uv: t.uv, loose: null, pic: null, ...more });
const gone = (skirt, coat, opts) => { const g = [].concat(skirt, coat), [u] = underCoat(g, [...new Set(g.map((q) => q.id))], g.map(() => null), HIPS, { parts: [BODY], ...opts }), out = []; if (u) for (let i = 0; i < u.points.length; i++) if (u.points[i]) out.push([...g[0].pos.slice(3 * i, 3 * i + 3)]); return Object.assign(out, { by: u?.by }); };
const ys = (list) => list.map((p) => p[1]), SKIRT = garment('skirt', cloth(0.2, 1, 0.5)), BODY = cloth(0.19, 1.6, 0.85);

test('what of a skirt lies deep under a long coat goes, and the strip at the coat\'s hem stays', () => {
  const there = gone(SKIRT, garment('coat', cloth(0.24, 1.3, 0.5)));
  assert.ok(there.length > 1500 && hi(ys(there)) <= 0.9 && hi(ys(there)) > 0.88, `up to ${hi(ys(there))} m`);
  assert.ok(lo(ys(there)) >= 0.5 && lo(ys(there)) < 0.52, 'the skirt ends with the coat, and nothing of it looks out');
  assert.deepEqual(there.by, ['coat']);
  // a skirt that hangs out below the coat keeps what is near its hem
  const longer = gone(garment('skirt', cloth(0.2, 1, 0.3)), garment('coat', cloth(0.24, 1.3, 0.5)));
  assert.ok(longer.length > 1000 && lo(ys(longer)) > 0.5 && lo(ys(longer)) < 0.5 + COAT.hem + 0.011, `down to ${lo(ys(longer))} m`);
  // the order they are worn in says which is over which
  assert.equal(underCoat([SKIRT, garment('coat', cloth(0.24, 1.3, 0.5))], ['coat', 'skirt'], [null, null], HIPS)[0], null);
  // swinging cloth covers here, and a skirt that has come out by a little goes too
  assert.ok(gone(SKIRT, garment('coat', cloth(0.24, 1.3, 0.5), { loose: new Uint8Array(1e5).fill(1) })).length > 1500);
  assert.ok(gone(SKIRT, garment('coat', cloth(0.215, 1.3, 0.5, 0, 0.018))).some(([x]) => x < -0.19), 'come out by 3 mm on one side');
});

test('under a coat that hangs open, what somebody sees past it stays', () => {
  const there = gone(SKIRT, garment('coat', cloth(0.24, 1.3, 0.45, 0.6))), front = there.filter(([, , z]) => z > 0.12), behind = there.filter(([, , z]) => z < -0.1);
  assert.equal(front.length, 0, 'her front shows');
  assert.ok(behind.length > 300, `${behind.length} points go behind her`);
  // the same coat closed leaves nothing in front either
  assert.ok(gone(SKIRT, garment('coat', cloth(0.24, 1.3, 0.45))).some(([, , z]) => z > 0.15));
});

test('a jacket, an apron, see-through or forbidding cloth leave the skirt whole, and trousers stay whole under a coat', () => {
  const whole = (coat, skirt = SKIRT) => assert.equal(gone(skirt, coat).length, 0);
  whole(garment('jacket', cloth(0.24, 1.3, 0.9 - COAT.long + 0.03)));
  const back = cloth(0.24, 1, 0.5, 2); // turned to her front it is an apron
  whole(garment('apron', { ...back, pos: back.pos.map((v, i) => (i % 3 === 1 ? v : -v)) }));
  whole(garment('coat', cloth(0.24, 1.3, 0.5), { alphaMode: 'BLEND' }));
  whole(garment('coat', cloth(0.24, 1.3, 0.5), { refuse: true }));
  whole(garment('coat', cloth(0.24, 1.3, 0.5), { skinned: false }));
  whole(garment('coat', cloth(0.2 + COAT.far + 0.02, 1.3, 0.5)));
  whole(garment('coat', cloth(0.24, 1.3, 0.5)), [garment('trousers', cloth(0.07, 0.85, 0.1, 0, -0.1)), garment('trousers', cloth(0.07, 0.85, 0.1, 0, 0.1))]);
  // briefs pass between her legs too; a shirt's tail doesn't, and goes with the skirt it is tucked into
  const briefs = cloth(0.17, 1, 0.82), n = briefs.pos.length / 3, seat = [-0.17, 0.06, 0, -0.06, 0.17].flatMap((z) => [-0.03, 0.82 - 0.05 * (1 - Math.abs(z) / 0.17), z, 0.03, 0.82 - 0.05 * (1 - Math.abs(z) / 0.17), z]);
  whole(garment('coat', cloth(0.24, 1.3, 0.5)), garment('briefs', { pos: Float32Array.from([...briefs.pos, ...seat]), uv: Float32Array.from([...briefs.uv, ...seat.slice(0, 20).map(() => 0.5)]), idx: Uint32Array.from([...briefs.idx, ...[0, 2, 4, 6].flatMap((k) => [n + k, n + k + 1, n + k + 2, n + k + 1, n + k + 3, n + k + 2])]) }));
  const tail = gone([garment('shirt', cloth(0.19, 1.4, 0.82)), SKIRT], garment('coat', cloth(0.24, 1.3, 0.5)));
  assert.ok(tail.length > 400 && hi(ys(tail)) <= 0.9, `${tail.length} points of the tail`);
  whole(garment('shirt', cloth(0.19, 1.4, 0.55))); // a long shirt tucked into the skirt is no coat, whatever the order says
  whole(SKIRT, garment('shirt', cloth(0.19, 1.4, 0.82))); // in the skirt alone it stays: one sees it when the skirt opens
  assert.deepEqual(underCoat([SKIRT, garment('coat', cloth(0.24, 1.3, 0.5))], ['skirt', 'coat'], [null, null], null), [null, null], 'no hips, no rule');
});
