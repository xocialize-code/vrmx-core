// Something pinned to the trunk that keeps no source (a backpack, a belt), on a body that isn't Spec's or over clothes
// (VRMX-W §7, W58; FITTING.md §5.7.1). Its bone alone would carry it as it lay on Spec: on Spec-F, whose back is longer,
// a backpack's straps went 19 mm into her shoulders, on Spec-M 23 mm. So it goes with the skin it lies against: each of
// its points moves as the trunk's skin round it has moved, evenly over a wide stretch, so that a stiff thing keeps its
// form; then what is still too close is pushed out, again with all that is round it. DOM-free; + - * / and sqrt only.

import { nearest, rayHit } from './geom.js';

/** How far the trunk's skin counts beyond the nearest of it, squared (20 cm): the wider, the stiffer the thing stays. */
const WIDE2 = 0.04;
/** What lies within this of the skin on Spec lies against her (metres). */
export const AGAINST = 0.04;
/** Its distance from the skin is kept up to this; farther off, it may come closer. */
const KEEP = 0.015;
/**
 * Clothes this close to the skin are gone round, with this much between; what stands off farther isn't. (At 3 cm shirts and
 * dresses were cleared, and a hoodie still hid 61 % of a backpack's harness, a loose jacket 72 %; at 8 cm 0 and 1 %.)
 */
const CLOTH = 0.08, OVER = 0.002;
/** How far a push reaches round it, and how often it is looked at again. */
const PUSH2 = 0.06 * 0.06, TIMES = 12, ENOUGH = 0.0005;

const at = (K, x, y, z) => [K[0] * x + K[4] * y + K[8] * z + K[12], K[1] * x + K[5] * y + K[9] * z + K[13], K[2] * x + K[6] * y + K[10] * z + K[14]];

/**
 * pos: the thing's points as made, on Spec. K: how its bone carries them to this body (worn.js pinMove). was, now: the
 * body's skin on Spec and here (geom.js makeSurface over the same triangles). trunk: how much each skin vertex belongs
 * to the trunk, 0 to 1. clothes: surfaces of what is worn, as drawn here.
 * → { pos (here), moved (how many points went elsewhere than their bone takes them), most (metres) }, or null: it is well as it is
 */
export function settlePinned(pos, K, was, now, trunk, clothes = []) {
  const n = pos.length / 3, m = trunk.length, x = new Float64Array(3 * n), p = [0, 0, 0];
  for (let i = 0; i < n; i++) { const q = at(K, pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]); x[3 * i] = q[0]; x[3 * i + 1] = q[1]; x[3 * i + 2] = q[2]; }
  const own = Float64Array.from(x);
  // how far the skin has moved, apart from what the bone does
  const skin = [], move = []; let any = false;
  for (let k = 0; k < m; k++) {
    if (!(trunk[k] > 0.5)) continue;
    const a = was.verts[3 * k], b = was.verts[3 * k + 1], c = was.verts[3 * k + 2], q = at(K, a, b, c);
    const d = [now.verts[3 * k] - q[0], now.verts[3 * k + 1] - q[1], now.verts[3 * k + 2] - q[2]];
    skin.push(a, b, c, trunk[k]); move.push(d[0], d[1], d[2]);
    if (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] > 1e-8) any = true;
  }
  if (any) for (let i = 0; i < n; i++) {
    const a = pos[3 * i], b = pos[3 * i + 1], c = pos[3 * i + 2];
    let low = Infinity;
    for (let k = 0; k < skin.length; k += 4) { const u = skin[k] - a, v = skin[k + 1] - b, w = skin[k + 2] - c, d = u * u + v * v + w * w; if (d < low) low = d; }
    let sum = 0, mx = 0, my = 0, mz = 0;
    for (let k = 0, j = 0; k < skin.length; k += 4, j += 3) {
      const u = skin[k] - a, v = skin[k + 1] - b, w = skin[k + 2] - c, t = 1 - (u * u + v * v + w * w - low) / WIDE2;
      if (t <= 0) continue;
      const g = t * t * t * t * skin[k + 3]; sum += g; mx += g * move[j]; my += g * move[j + 1]; mz += g * move[j + 2];
    }
    if (sum > 0) { x[3 * i] += mx / sum; x[3 * i + 1] += my / sum; x[3 * i + 2] += mz / sum; }
  }
  // what lies against her, and how far off it was
  const near = [];
  for (let i = 0; i < n; i++) { p[0] = pos[3 * i]; p[1] = pos[3 * i + 1]; p[2] = pos[3 * i + 2]; const q = nearest(was, p, AGAINST); if (q) near.push([i, q.d]); }
  // how far off the skin the outermost cloth lies there, seen from outside: no farther than the next skin, which is an arm's, in its own sleeve
  const close = ({ q, n }) => {
    const off = (t) => [q[0] + t * n[0], q[1] + t * n[1], q[2] + t * n[2]], skin = rayHit(now, off(0.002), n, CLOTH), far = skin < CLOTH ? skin : CLOTH;
    let h = 0; for (const s of clothes) { const t = rayHit(s, off(far), [-n[0], -n[1], -n[2]], far); if (t < far && far - t > h) h = far - t; }
    return h;
  };
  for (let time = 0; time < TIMES; time++) {
    const short = [];
    for (const [i, d] of near) {
      p[0] = x[3 * i]; p[1] = x[3 * i + 1]; p[2] = x[3 * i + 2];
      const q = nearest(now, p, 0.08); if (!q) continue;
      let want = d < KEEP ? d : KEEP;
      if (d >= 0 && clothes.length) { const h = close(q); if (h > 0 && h + OVER > want) want = h + OVER; }
      const s = want - q.d; if (s > ENOUGH) short.push(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2], s * q.n[0], s * q.n[1], s * q.n[2]);
    }
    if (!short.length) break;
    for (let i = 0; i < n; i++) {
      const a = pos[3 * i], b = pos[3 * i + 1], c = pos[3 * i + 2]; let sum = 0, top = 0, mx = 0, my = 0, mz = 0;
      for (let k = 0; k < short.length; k += 6) { const u = short[k] - a, v = short[k + 1] - b, w = short[k + 2] - c, t = 1 - (u * u + v * v + w * w) / PUSH2; if (t <= 0) continue; const g = t * t; sum += g; if (g > top) top = g; mx += g * short[k + 3]; my += g * short[k + 4]; mz += g * short[k + 5]; }
      if (sum > 0) { const f = top / sum; x[3 * i] += f * mx; x[3 * i + 1] += f * my; x[3 * i + 2] += f * mz; }
    }
  }
  let moved = 0, most = 0;
  for (let i = 0; i < n; i++) { const u = x[3 * i] - own[3 * i], v = x[3 * i + 1] - own[3 * i + 1], w = x[3 * i + 2] - own[3 * i + 2], d = u * u + v * v + w * w; if (d > 1e-10) moved++; if (d > most) most = d; }
  return moved ? { pos: Float32Array.from(x), moved, most: Math.sqrt(most) } : null;
}
