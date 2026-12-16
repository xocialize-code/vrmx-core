// How a hand holds a thing (VRMXW §6 W49, §8.2 W50): the thing is seated against the palm, then the hand closes on it.
// Worked out on Spec, in its rest pose, where a held item is made.
//
// Each finger closes a little at a time until its skin meets the item; the bone that meets it stops, with those before
// it, and the bones after it go on. The thumb comes last, by a way of its own: it moves aside, no more than it must,
// drops beside the item, and bends under it. It is a general grip, for any
// body: a motion made for the item may refine it.

import { readAccessor } from '../glb.js';
import { hypot, parents } from '../math.js';
import { makeSurface, rayHit, rayTriangle } from '../fit/geom.js';

const FINGERS = ['Index', 'Middle', 'Ring', 'Little'];
const BONES = { Thumb: ['Metacarpal', 'Proximal', 'Distal'], Index: ['Proximal', 'Intermediate', 'Distal'] };
// degrees, how far each bone may go: a little inside what a hand does
const MOST = { finger: [85, 100, 65], thumb: [60, 45, 60] };
const ASIDE = 50; // degrees, how far the thumb may move aside: there it points straight ahead, along what is held
const STEPS = 100;
const ACROSS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];
const ROUND = 105; // degrees in all: a finger that bends less than this doesn't reach round what it holds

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

const heldSurface = (prims) => {
  const verts = new Float64Array(prims.reduce((n, p) => n + p.pos.length, 0)), tris = [];
  let off = 0;
  for (const p of prims) { verts.set(p.pos, off); for (const i of p.idx) tris.push(i + off / 3); off += p.pos.length; }
  return makeSurface(verts, Int32Array.from(tris));
};

/** A hand's skin on Spec: its points (each corner, and the middle of each edge), what share of each follows each bone, and its triangles. */
function handSkin(spec, side) {
  const kept = (spec._hands ||= {});
  if (kept[side]) return kept[side];
  const { json, bin, human } = spec, pOf = parents(json.nodes), points = [], verts = [], tris = [];
  const boneOf = (n) => { for (let c = n, k = 0; c !== undefined && k < 512; c = pOf.get(c), k++) if (human.boneOfNode.has(c)) return human.boneOfNode.get(c); return null; };
  const ofHand = (b) => b && b.startsWith(side) && /Hand$|Thumb|Index|Middle|Ring|Little/.test(b);
  const add = (p, w) => { const own = [...w].sort((a, b) => b[1] - a[1]); points.push({ p, w, lead: own[0][0] }); };
  for (const n of json.nodes || []) {
    if (n.mesh === undefined || n.skin === undefined) continue;
    const joints = json.skins[n.skin].joints;
    for (const q of json.meshes[n.mesh].primitives) {
      if (!/SKIN/i.test(json.materials?.[q.material]?.name || '') || /face/i.test(n.name || json.meshes[n.mesh].name || '')) continue;
      const pos = readAccessor(json, bin, q.attributes.POSITION), J = readAccessor(json, bin, q.attributes.JOINTS_0), W = readAccessor(json, bin, q.attributes.WEIGHTS_0);
      const idx = q.indices !== undefined ? readAccessor(json, bin, q.indices) : Uint32Array.from({ length: pos.length / 3 }, (_, i) => i);
      const at = new Map(), edges = new Set();
      const of = (i) => {
        if (!at.has(i)) {
          const w = new Map(); let sum = 0;
          for (let k = 0; k < 4; k++) { const x = W[i * 4 + k], b = x > 0 ? boneOf(joints[J[i * 4 + k]]) : null; if (b) { w.set(b, (w.get(b) || 0) + x); sum += x; } }
          for (const [b, x] of w) w.set(b, x / sum);
          at.set(i, { i, p: [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], w, hand: [...w].reduce((s, [b, x]) => s + (ofHand(b) ? x : 0), 0) > 0.5 });
        }
        return at.get(i);
      };
      for (let t = 0; t + 2 < idx.length; t += 3) {
        const c = [of(idx[t]), of(idx[t + 1]), of(idx[t + 2])];
        if (!c.every((v) => v.hand)) continue;
        for (const v of c) { if (v.n === undefined) { v.n = verts.length / 3; verts.push(...v.p); add(v.p, v.w); } tris.push(v.n); }
        c.forEach((a, k) => {
          const b = c[(k + 1) % 3], key = a.n < b.n ? `${a.n},${b.n}` : `${b.n},${a.n}`;
          if (edges.has(key)) return;
          edges.add(key);
          const w = new Map();
          for (const v of [a, b]) for (const [bone, x] of v.w) w.set(bone, (w.get(bone) || 0) + x / 2);
          add(a.p.map((x, i) => (x + b.p[i]) / 2), w);
        });
      }
    }
  }
  return (kept[side] = { points, verts: Float64Array.from(verts), tris });
}

const SLIDE = 0.014; // metres: how far toward the fingers a thing may be seated from under the middle of the palm
const FROM = 0.06; // metres: how far under the hand it is brought up from

/**
 * What is held, seated against the palm: how far it is moved up, and toward the fingers where it lies closer there.
 * The thumb's own skin is left out (it moves aside before it closes: gripOn), its base in the palm is not.
 *   prims  as gripOn's, placed under the palm
 * → [x, y, 0], metres
 */
export function seatInPalm(prims, spec, side) {
  const { points, verts, tris } = handSkin(spec, side), sign = side === 'left' ? 1 : -1;
  const palm = (b) => !/Thumb(Proximal|Distal)/.test(b);
  const skin = points.filter((q) => palm(q.lead));
  // the palm's triangles: those with no corner of the thumb's two joints
  const byPoint = new Map(); // corner → whose it is
  for (const q of points) byPoint.set(q.p.join(), q.lead);
  const own = []; for (let t = 0; t < tris.length; t += 3) if ([0, 1, 2].every((k) => palm(byPoint.get([0, 1, 2].map((c) => verts[tris[t + k] * 3 + c]).join())))) own.push(tris[t], tris[t + 1], tris[t + 2]);
  const hand = makeSurface(verts, Int32Array.from(own)), held = heldSurface(prims);
  const near = []; // the item's corners that could come up under the hand
  const box = [0, 2].map((c) => { let lo = Infinity, hi = -Infinity; for (let i = c; i < verts.length; i += 3) { lo = Math.min(lo, verts[i]); hi = Math.max(hi, verts[i]); } return [lo - SLIDE, hi + SLIDE]; });
  for (let i = 0; i < held.verts.length; i += 3) { const v = held.verts; if (v[i] > box[0][0] && v[i] < box[0][1] && v[i + 2] > box[1][0] && v[i + 2] < box[1][1]) near.push([v[i], v[i + 1], v[i + 2]]); }
  const tries = [];
  for (let k = 0; k * 0.002 <= SLIDE + 1e-9; k++) {
    const x = sign * k * 0.002;
    let room = Infinity; // how far up it can go from FROM under where it is
    for (const { p } of skin) room = Math.min(room, rayHit(held, [p[0] - x, p[1] + FROM, p[2]], [0, -1, 0], 0.2));
    for (const p of near) room = Math.min(room, rayHit(hand, [p[0] + x, p[1] - FROM, p[2]], [0, 1, 0], 0.2));
    if (Number.isFinite(room)) tries.push([x, room - FROM]);
  }
  if (!tries.length) return [0, 0, 0];
  const top = Math.max(...tries.map((t) => t[1])), [x, y] = tries.find((t) => t[1] > top - 0.001);
  return [x, y - 0.0003, 0];
}

/**
 * The grip on what is held, worked out on Spec.
 *   prims  the item's triangles as they are placed on Spec in its rest pose: [{ pos, idx }]
 *   spec   wearSpec's
 *   side   'left' | 'right'
 *   around the triangles the hand closes on, where they are known (a made thing's handle): else all of them. An open
 *          hand's thumb lies where a guard is, and the closed one's doesn't: closed on the handle alone, then looked
 *          at against the whole
 * → { fingers: { bone: [x, y, z, w] }, bends: { Index: [degrees, …], … } (the thumb's first, how far it drops), touch: { Index: [true, …], … }, notes }
 */
export function gripOn(prims, spec, side, around = null) {
  const { points } = handSkin(spec, side), left = side === 'left';
  const name = (f, k) => `${side}${f}${(BONES[f] || BONES.Index)[k]}`;
  const held = heldSurface(around || prims), whole = around ? heldSurface(prims) : held;
  // is a point inside it: across what is held, every way out leaves through its surface from behind
  const within = (p, of = held) => ACROSS.every((d) => {
    const h = rayTriangle(of, p, d, 0.2);
    if (!h) return false;
    const [a, b, c] = [0, 1, 2].map((k) => { const v = of.tris[h.tri * 3 + k] * 3; return [of.verts[v], of.verts[v + 1], of.verts[v + 2]]; });
    const u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i]);
    return (u[1] * v[2] - u[2] * v[1]) * d[0] + (u[2] * v[0] - u[0] * v[2]) * d[1] > 0;
  });
  let inside = 0;
  for (const { p, lead } of points) if (lead === `${side}Hand` && within(p, whole)) inside++;
  const fingers = {}, bends = {}, touch = {}, notes = [];
  for (const f of [...FINGERS, 'Thumb']) {
    const bones = [0, 1, 2].map((k) => name(f, k)), at = bones.map((b) => spec.at(b));
    if (at.some((p) => !p)) continue;
    const kind = f === 'Thumb' ? 'thumb' : 'finger', most = MOST[kind];
    const axes = AXES[kind].map(([x, y, z]) => (left ? [x, -y, -z] : [x, y, z])); // mirrored across the body's middle
    // the finger's skin: its points, how much of each follows each bone, and the bone most of it follows
    const skin = [];
    for (const { p, w } of points) {
      const own = bones.map((b) => w.get(b) || 0), sum = own[0] + own[1] + own[2];
      if (sum > 0.5) skin.push({ p, own, rest: 1 - sum, lead: own.indexOf(Math.max(...own)) });
    }
    let aside = 0;
    const turns = (deg) => deg.map((d, k) => (k === 0 && aside ? after(quat(axes[0], d), quat([0, left ? -1 : 1, 0], aside)) : quat(axes[k], d)));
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
      let best = { aside: ASIDE, down: 0 };
      for (aside = 0; aside <= ASIDE && best.down < most[0]; aside += 5) {
        let down = 0, now = posed([0, 0, 0]);
        if (now.some((p) => within(p))) continue; // it lies where the thumb is, so the thumb moves further aside
        for (; down < most[0]; down += 2) { const then = posed([down + 2, 0, 0]); if (meets(now, then) < 3) break; now = then; }
        if (down > best.down) best = { aside, down };
      }
      aside = best.aside;
      deg = close([best.down, 0, 0], [true, false, false]);
    }
    for (const p of posed(deg)) if (within(p, whole)) inside++;
    bends[f] = deg.map((d) => Math.round(d));
    touch[f] = met;
    turns(deg).forEach((q, k) => { fingers[bones[k]] = q.map((v) => Math.round(v * 1e5) / 1e5 || 0); });
  }
  if (inside > 1) notes.push('it is partly inside the hand: move it away from the palm');
  const closed = FINGERS.filter((f) => bends[f]), met = closed.filter((f) => touch[f].includes(true));
  if (closed.length && !met.length) notes.push('the fingers close without meeting it');
  else if (met.filter((f) => bends[f][0] + bends[f][1] + bends[f][2] < ROUND).length > 1) notes.push('too thick where it is held for the fingers to reach round');
  return { fingers, bends, touch, notes };
}
