// How a hand closes on what it holds (VRMXW §8.2, W50): worked out on Spec, in its rest pose, where a held item is made.
//
// Each finger closes a little at a time until its skin meets the item; the bone that meets it stops, with those before
// it, and the bones after it go on. The thumb comes last, by a way of its own: it moves aside, no more than it must,
// drops beside the item, and bends under it. It is a general grip, for any
// body: a motion made for the item may refine it.

import { hypot } from '../math.js';
import { makeSurface, rayHit, rayTriangle } from '../fit/geom.js';
import { bodyOf } from './place.js';

const FINGERS = ['Index', 'Middle', 'Ring', 'Little'];
const BONES = { Thumb: ['Metacarpal', 'Proximal', 'Distal'], Index: ['Proximal', 'Intermediate', 'Distal'] };
// degrees, how far each bone may go: a little inside what a hand does
const MOST = { finger: [85, 100, 65], thumb: [60, 45, 60] };
const ASIDE = 50; // degrees, how far the thumb may move aside: there it points straight ahead, along what is held
const STEPS = 100;
const ACROSS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];
const ROUND = 125; // degrees in all: a finger that bends less than this doesn't reach round what it holds

// the axes for a right hand, in Spec's rest pose (+X its left, +Y up, +Z forward): a finger closes about Z, the line
// across the palm; the thumb swings down about X, the line along it, and then bends toward the fingers about -Y
const AXES = { finger: [[0, 0, 1], [0, 0, 1], [0, 0, 1]], thumb: [[1, 0, 0], [0, -1, 0], [0, -1, 0]] };

const quat = (axis, deg) => { const h = (deg * Math.PI) / 360, s = Math.sin(h); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)]; };
const after = ([a, b, c, d], [x, y, z, w]) => [d * x + a * w + b * z - c * y, d * y - a * z + b * w + c * x, d * z + a * y - b * x + c * w, d * w - a * x - b * y - c * z];
const turn = (q, p, at) => {
  const x = p[0] - at[0], y = p[1] - at[1], z = p[2] - at[2], [a, b, c, w] = q;
  const tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  return [at[0] + x + w * tx + b * tz - c * ty, at[1] + y + w * ty + c * tx - a * tz, at[2] + z + w * tz + a * ty - b * tx];
};

/**
 * The grip on what is held, worked out on Spec.
 *   prims  the item's triangles as they are placed on Spec in its rest pose: [{ pos, idx }]
 *   spec   wearSpec's
 *   side   'left' | 'right'
 * → { fingers: { bone: [x, y, z, w] }, bends: { Index: [degrees, …], … } (the thumb's first, how far it drops), touch: { Index: [true, …], … }, notes }
 */
export function gripOn(prims, spec, side) {
  const body = bodyOf(spec), left = side === 'left';
  const name = (f, k) => `${side}${f}${(BONES[f] || BONES.Index)[k]}`;
  const verts = new Float64Array(prims.reduce((n, p) => n + p.pos.length, 0)), tris = [];
  let off = 0;
  for (const p of prims) { verts.set(p.pos, off); for (const i of p.idx) tris.push(i + off / 3); off += p.pos.length; }
  const held = makeSurface(verts, Int32Array.from(tris));
  // is a point inside it: across what is held, every way out leaves through its surface from behind
  const within = (p) => ACROSS.every((d) => {
    const h = rayTriangle(held, p, d, 0.2);
    if (!h) return false;
    const [a, b, c] = [0, 1, 2].map((k) => { const v = held.tris[h.tri * 3 + k] * 3; return [verts[v], verts[v + 1], verts[v + 2]]; });
    const u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i]);
    return (u[1] * v[2] - u[2] * v[1]) * d[0] + (u[2] * v[0] - u[0] * v[2]) * d[1] > 0;
  });
  let inside = 0;
  const fingers = {}, bends = {}, touch = {}, notes = [];
  for (const f of [...FINGERS, 'Thumb']) {
    const bones = [0, 1, 2].map((k) => name(f, k)), at = bones.map((b) => spec.at(b));
    if (at.some((p) => !p)) continue;
    const kind = f === 'Thumb' ? 'thumb' : 'finger', most = MOST[kind];
    const axes = AXES[kind].map(([x, y, z]) => (left ? [x, -y, -z] : [x, y, z])); // mirrored across the body's middle
    // the finger's skin: its points, how much of each follows each bone, and the bone most of it follows
    const skin = [];
    body.wts.forEach((w, i) => {
      const own = bones.map((b) => w.find(([n]) => n === b)?.[1] || 0), sum = own[0] + own[1] + own[2];
      const all = w.reduce((s, [, x]) => s + x, 0);
      if (sum > 0.5 * all) skin.push({ p: [body.pts[i * 3], body.pts[i * 3 + 1], body.pts[i * 3 + 2]], own: own.map((x) => x / all), rest: 1 - sum / all, lead: own.indexOf(Math.max(...own)) });
    });
    let aside = 0;
    const turns = (deg) => deg.map((d, k) => (k === 0 && aside ? after(quat(axes[0], d), quat([0, left ? -1 : 1, 0], aside)) : quat(axes[k], d)));
    for (const { p } of skin) if (within(p)) inside++;
    const posed = (deg) => {
      const q = turns(deg);
      return skin.map(({ p, own, rest }) => {
        const out = p.map((v) => v * rest);
        for (let k = 0; k < 3; k++) {
          if (!own[k]) continue;
          let r = p;
          for (let j = k; j >= 0; j--) r = turn(q[j], r, at[j]);
          for (let c = 0; c < 3; c++) out[c] += own[k] * r[c];
        }
        return out;
      });
    };
    // the first bone whose skin would go into the item on the way from one pose to the next; 3 when none would
    const meets = (a, b) => {
      let hit = 3;
      a.forEach((p, i) => {
        if (skin[i].lead >= hit) return;
        const d = [b[i][0] - p[0], b[i][1] - p[1], b[i][2] - p[2]], l = hypot(...d);
        if (l > 1e-7 && rayHit(held, p, d.map((x) => x / l), l + 0.0005) <= l + 0.0005) hit = skin[i].lead;
      });
      return hit;
    };
    const met = [false, false, false];
    // close the bones that may still move, from a pose, until each has met the item or gone as far as it may
    const close = (deg, stop) => {
      let now = posed(deg);
      for (let n = 0; n < 3 * STEPS && stop.includes(false); n++) {
        const next = deg.map((d, k) => (stop[k] ? d : Math.min(most[k], d + most[k] / STEPS))), then = posed(next), hit = meets(now, then);
        if (hit < 3) { met[hit] = true; for (let k = 0; k <= hit; k++) stop[k] = true; continue; }
        deg = next; now = then;
        deg.forEach((d, k) => { if (d >= most[k] - 1e-6) stop[k] = true; });
      }
      return deg;
    };
    let deg;
    if (kind === 'finger') deg = close([0, 0, 0], [false, false, false]);
    else {
      let best = { aside: 0, down: 0 };
      for (aside = 0; aside <= ASIDE && best.down < most[0]; aside += 5) {
        let down = 0, now = posed([0, 0, 0]);
        for (; down < most[0]; down += 2) { const then = posed([down + 2, 0, 0]); if (meets(now, then) < 3) break; now = then; }
        if (down > best.down) best = { aside, down };
      }
      aside = best.aside;
      deg = close([best.down, 0, 0], [true, false, false]);
    }
    bends[f] = deg.map((d) => Math.round(d));
    touch[f] = met;
    turns(deg).forEach((q, k) => { fingers[bones[k]] = q.map((v) => Math.round(v * 1e5) / 1e5 || 0); });
  }
  if (inside > 1) notes.push('it starts inside the open hand: move it away from the palm');
  const closed = FINGERS.filter((f) => bends[f]), met = closed.filter((f) => touch[f].includes(true));
  if (closed.length && !met.length) notes.push('the fingers close without meeting it');
  else if (met.filter((f) => bends[f][0] + bends[f][1] + bends[f][2] < ROUND).length > 1) notes.push('too thick where it is held for the fingers to reach round');
  return { fingers, bends, touch, notes };
}
