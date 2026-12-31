// The shaft of a boot under trousers known only as a mesh (VRMX-W W57c; FITTING.md §5.8 rule 7). Nobody sees it, and
// trousers cleared of it stood out at the calf over the boot's top, with a lumpy edge from there down. So from a little
// above their hem up it is drawn close on the leg, as a sock is, and they hang as they do over low shoes. Near the hem
// the boot stays as wide as it was made: there it is seen, from below and as a foot comes up.
import { makeSurface, nearest } from '../fit/geom.js';
import { hangsAsSkirt } from './clearmesh.js';
import { hypot } from '../math.js';
// over the hem, where drawing it in begins and where it is all the way in; how far off the skin it is then; how far
// off the skin is looked for; and which cloth is beside a place of it, seen from the leg's middle (the cosine: 18°)
const FROM = 0.03, ALL = 0.09, CLOSE = 0.004, REACH = 0.08, BESIDE = 0.95;
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// which leg each vertex is on, 1 the left's side of x, -1 the other's: by the piece of cloth it belongs to, for a wide
// boot goes past the middle between her feet
function sides(pos, tris) {
  const n = pos.length / 3, up = Int32Array.from({ length: n }, (_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let t = 0; t < tris.length; t += 3) { up[root(tris[t + 1])] = root(tris[t]); up[root(tris[t + 2])] = root(tris[t]); }
  // (vertices in one place are one)
  const at = new Map();
  for (let i = 0; i < n; i++) { const k = `${Math.round(pos[i * 3] * 1e5)},${Math.round(pos[i * 3 + 1] * 1e5)},${Math.round(pos[i * 3 + 2] * 1e5)}`; if (at.has(k)) up[root(i)] = root(at.get(k)); else at.set(k, i); }
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[root(i)] += pos[i * 3];
  return Int8Array.from({ length: n }, (_, i) => (x[root(i)] >= 0 ? 1 : -1));
}
// the skin of each leg by itself
const legs = new WeakMap();
function legSkin(body, sign) {
  let had = legs.get(body);
  if (!had) legs.set(body, had = {});
  return had[sign] ||= makeSurface(body.pos, Int32Array.from(body.index).filter((_, i, all) => { const t = i - (i % 3); return [0, 1, 2].every((k) => body.pos[all[t + k] * 3] * sign > 0 && body.pos[all[t + k] * 3 + 1] < body.joints.leftUpperLeg[1]); }), { cell: 0.02 });
}

/**
 * body: the outfit body the two are on; pos, tris: a boot's vertices there and its triangles; cloth: the trousers' ({ position, normal, index }).
 * → where the boot is drawn under them (Float32Array), or null: none of it is so far up under them, or they are a skirt
 */
export function shaftUnder(body, pos, tris, cloth) {
  const J = body.joints;
  if (!J.leftLowerLeg || !J.leftFoot || hangsAsSkirt(body, { parts: [cloth] })) return null;
  const on = sides(pos, tris), out = Float32Array.from(pos);
  let moved = 0;
  for (const side of ['left', 'right']) {
    const knee = J[`${side}LowerLeg`], foot = J[`${side}Foot`], sign = Math.sign(knee[0]) || 1;
    // which way a place is from the leg's own line, level; null on the line
    const way = (P, i) => {
      const k = Math.min(1, Math.max(0, (knee[1] - P[i + 1]) / ((knee[1] - foot[1]) || 1)));
      const x = P[i] - knee[0] - (foot[0] - knee[0]) * k, z = P[i + 2] - knee[2] - (foot[2] - knee[2]) * k, l = hypot(x, 0, z);
      return l > 1e-6 ? [x / l, z / l] : null;
    };
    const low = [];
    for (let i = 0; i < cloth.position.length; i += 3) { if (cloth.position[i + 1] > knee[1] || cloth.position[i] * sign <= 0) continue; const w = way(cloth.position, i); if (w) low.push([w[0], w[1], cloth.position[i + 1]]); }
    if (!low.length) continue;
    const skin = legSkin(body, sign);
    // how far up each place is over the trousers' hem on that side of the leg. A low shoe ends before it is all the way in
    const up = new Map();
    let most = 0;
    for (let i = 0; i < pos.length; i += 3) {
      const w = on[i / 3] === sign ? way(pos, i) : null;
      if (!w) continue;
      let hem = Infinity;
      for (const [x, z, y] of low) if (y < hem && x * w[0] + z * w[1] > BESIDE) hem = y;
      if (!(pos[i + 1] - hem > FROM)) continue;
      up.set(i, pos[i + 1] - hem); most = Math.max(most, pos[i + 1] - hem);
    }
    if (most < ALL) continue;
    for (const [i, h] of up) {
      const t = step(FROM, ALL, h);
      const near = nearest(skin, [pos[i], pos[i + 1], pos[i + 2]], REACH);
      if (!near) continue;
      const { q, d } = near;
      if (d <= CLOSE) continue;
      const k = t * (1 - CLOSE / d);
      for (let c = 0; c < 3; c++) out[i + c] = pos[i + c] + (q[c] - pos[i + c]) * k;
      moved++;
    }
  }
  return moved ? out : null;
}
