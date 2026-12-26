// Step 2 of the four steps, Place: where a plain model of a type goes on Spec (PRD ITM-3; VRMXW §14).
//
// Clothes, a necklace, a belt and a tail go by the model's box. A hat, glasses, what is worn on the back, what is held
// and shoes are measured: the model's surface is sampled, the same samples every time, and what matters of it is found
// there (a hat's opening and not its brim, the lenses and not the arms, each shoe and not the pair). A generated model
// carries no facts of its own: no size, no front, no name for its parts.

import { parseGlb, readAccessor } from '../glb.js';
import { invert, parents, worldMatrix, transformPoint, IDENTITY, hypot } from '../math.js';
import { cleanPlace, placeMatrix, specRig, WIDE } from '../import/onSpec.js';
import { seatInPalm } from './grip.js';

// where the types placed by their box sit on the body
const PLACES = {
  dress: { top: 'shoulder', bottom: 'knee' }, top: { top: 'shoulder', bottom: 'hips' }, coat: { top: 'shoulder', bottom: 'knee' },
  skirt: { top: 'waist', bottom: 'knee' }, pants: { top: 'waist', bottom: 'ground' }, legwear: { top: 'waist', bottom: 'ground' },
  innerTop: { top: 'shoulder', bottom: 'waist' }, innerBottom: { top: 'waist', bottom: 'hips' }, innerSuit: { top: 'shoulder', bottom: 'hips' }, socks: { top: 'knee', bottom: 'ground' },
  necklace: { at: 'neck', width: 'neck', widthMul: 1.6 }, belt: { at: 'waist', width: 'waist', widthMul: 1.08 }, tail: { at: 'tailBase' },
};

// ---- reading a plain model ------------------------------------------------------------------------------

/** A plain model's triangles in its own space (each node's transform applied). → [{ mesh, prim, pos, nor, uv, idx, material }] */
export function plainPrims(json, bin) {
  const pOf = parents(json.nodes || []);
  const out = [];
  (json.nodes || []).forEach((n, ni) => {
    if (n.mesh === undefined) return;
    const w = worldMatrix(json.nodes, ni, pOf);
    json.meshes[n.mesh].primitives.forEach((p, pi) => {
      if ((p.mode ?? 4) !== 4) return;
      const pos = readAccessor(json, bin, p.attributes.POSITION);
      const P = new Float32Array(pos.length);
      for (let i = 0; i < pos.length; i += 3) P.set(transformPoint(w, [pos[i], pos[i + 1], pos[i + 2]]), i);
      let N = null;
      if (p.attributes.NORMAL !== undefined) {
        const nor = readAccessor(json, bin, p.attributes.NORMAL);
        const r = invert(w) || IDENTITY; // normals by the inverse transpose
        N = new Float32Array(nor.length);
        for (let i = 0; i < nor.length; i += 3) {
          const v = [nor[i], nor[i + 1], nor[i + 2]];
          const x = r[0] * v[0] + r[1] * v[1] + r[2] * v[2], y = r[4] * v[0] + r[5] * v[1] + r[6] * v[2], z = r[8] * v[0] + r[9] * v[1] + r[10] * v[2];
          const l = hypot(x, y, z) || 1;
          N.set([x / l, y / l, z / l], i);
        }
      }
      const uv = p.attributes.TEXCOORD_0 !== undefined ? Float32Array.from(readAccessor(json, bin, p.attributes.TEXCOORD_0)) : null;
      const idx = p.indices !== undefined ? Uint32Array.from(readAccessor(json, bin, p.indices)) : Uint32Array.from({ length: pos.length / 3 }, (_, i) => i);
      out.push({ mesh: n.mesh, prim: pi, pos: P, nor: N, uv, idx, material: p.material });
    });
  });
  return out;
}

export const boxOf = (prims) => {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of prims) for (let i = 0; i < p.pos.length; i += 3) for (let a = 0; a < 3; a++) { const v = p.pos[i + a]; if (v < mn[a]) mn[a] = v; if (v > mx[a]) mx[a] = v; }
  return { min: mn, max: mx, size: mx.map((v, a) => v - mn[a]), centre: mx.map((v, a) => (v + mn[a]) / 2) };
};

/** What a plain model holds: meshes, triangles, its box, whether it is skinned or a VRM already. */
export function plainModelInfo(glb) {
  const { json, bin } = parseGlb(glb);
  const prims = plainPrims(json, bin);
  return {
    meshes: (json.meshes || []).length, prims: prims.length, triangles: prims.reduce((n, p) => n + p.idx.length / 3, 0),
    box: prims.length ? boxOf(prims) : null, skinned: (json.nodes || []).some((n) => n.skin !== undefined),
    vrm: !!(json.extensions?.VRMC_vrm || json.extensions?.VRM), springs: json.extensions?.VRMC_springBone?.springs?.length || 0,
  };
}

// ---- Spec's body: landmarks and weight samples ----------------------------------------------------------

export function bodyOf(spec) {
  if (spec._body) return spec._body;
  const { json, bin, human } = spec;
  const pOf = parents(json.nodes);
  const humanoid = new Set(human.boneOfNode.keys());
  const toHuman = (n) => { for (let c = n, k = 0; c !== undefined && k < 512; c = pOf.get(c), k++) if (humanoid.has(c)) return human.boneOfNode.get(c); return null; };
  const pts = [], wts = [], facePts = [];
  const faceBox = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  (json.nodes || []).forEach((n) => {
    if (n.mesh === undefined || n.skin === undefined) return;
    const joints = json.skins[n.skin].joints;
    const isFace = /face/i.test(n.name || json.meshes[n.mesh].name || '');
    for (const p of json.meshes[n.mesh].primitives) {
      const mat = json.materials?.[p.material]?.name || '';
      if (!/SKIN/i.test(mat) && !isFace) continue;
      const pos = readAccessor(json, bin, p.attributes.POSITION);
      const J = readAccessor(json, bin, p.attributes.JOINTS_0), W = readAccessor(json, bin, p.attributes.WEIGHTS_0);
      const used = p.indices !== undefined ? new Set(readAccessor(json, bin, p.indices)) : null;
      for (let v = 0; v < pos.length / 3; v++) {
        if (used && !used.has(v)) continue;
        if (isFace && /SKIN/i.test(mat)) facePts.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
        if (isFace) { for (let a = 0; a < 3; a++) { faceBox.min[a] = Math.min(faceBox.min[a], pos[v * 3 + a]); faceBox.max[a] = Math.max(faceBox.max[a], pos[v * 3 + a]); } continue; }
        const w = new Map();
        for (let k = 0; k < 4; k++) { const x = W[v * 4 + k]; if (x > 0.001) { const b = toHuman(joints[J[v * 4 + k]]); if (b) w.set(b, (w.get(b) || 0) + x); } }
        pts.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
        wts.push([...w]);
      }
    }
  });
  spec._body = { pts: Float32Array.from(pts), facePts: Float32Array.from(facePts), wts, faceBox };
  return spec._body;
}

function slice(body, y, band = 0.025) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < body.pts.length; i += 3) {
    if (Math.abs(body.pts[i + 1] - y) > band) continue;
    for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], body.pts[i + a]); mx[a] = Math.max(mx[a], body.pts[i + a]); }
  }
  return Number.isFinite(mn[0]) ? { min: mn, max: mx, centre: mx.map((v, a) => (v + mn[a]) / 2) } : null;
}

/** The points on Spec that Place fits to (`landmarks`). */
export function specLandmarks(spec) {
  const s = spec.bind ? spec : specRig(spec);
  const b = bodyOf(s);
  const at = (bone) => s.at(bone);
  const avg = (x, y) => (x && y ? x.map((v, i) => (v + y[i]) / 2) : x || y);
  const shoulder = avg(at('leftUpperArm'), at('rightUpperArm')), knee = avg(at('leftLowerLeg'), at('rightLowerLeg')), feet = avg(at('leftFoot'), at('rightFoot'));
  const hips = at('hips'), spine = at('spine'), neck = at('neck');
  const fb = b.faceBox;
  return {
    centre: [hips[0], 0, hips[2]], shoulder: shoulder[1] + 0.02, hips: hips[1] - 0.03, waist: spine ? spine[1] : hips[1] + 0.08, knee: knee[1],
    ankle: feet[1] + 0.02, ground: 0, feetMid: feet, feetWidth: hypot(...at('leftFoot').map((v, i) => v - at('rightFoot')[i])) + 0.12,
    neck: neck ? [neck[0], neck[1] - 0.04, neck[2] + 0.02] : null, headTop: Number.isFinite(fb.max[1]) ? fb.max[1] : at('head')[1] + 0.2,
    headWidth: Number.isFinite(fb.max[0]) ? fb.max[0] - fb.min[0] : 0.18, headCentre: Number.isFinite(fb.max[0]) ? fb.max.map((v, i) => (v + fb.min[i]) / 2) : at('head'),
    eyes: avg(at('leftEye'), at('rightEye')), faceFront: Number.isFinite(fb.max[2]) ? fb.max[2] : null,
    rightHand: at('rightHand'), leftHand: at('leftHand'), rightKnuckle: at('rightMiddleProximal'), leftKnuckle: at('leftMiddleProximal'), upperChest: at('upperChest') || at('chest'), hipsPos: hips, body: b,
  };
}

// ---- measuring a model ----------------------------------------------------------------------------------

const SAMPLES = 40000;

/**
 * A model's surface as points, about its box's centre: each triangle cut evenly by its share of the area, so a model of
 * twelve triangles and one of thirty thousand are measured alike. → { p (x, y, z …), a (the area of each), corners (the
 * triangles' own) }
 */
function surface(prims, centre) {
  const tris = [];
  let total = 0;
  for (const { pos, idx } of prims) for (let t = 0; t + 2 < idx.length; t += 3) {
    const v = [0, 1, 2].map((k) => [0, 1, 2].map((c) => pos[idx[t + k] * 3 + c] - centre[c]));
    const u = v[1].map((x, c) => x - v[0][c]), w = v[2].map((x, c) => x - v[0][c]);
    const area = hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
    if (area > 0) { tris.push({ v, area }); total += area; }
  }
  const p = [], a = [], corners = tris.flatMap(({ v }) => v.flat());
  for (const { v, area } of tris) {
    const n = Math.max(1, Math.ceil(Math.sqrt((area / total) * SAMPLES)));
    const put = (i, j, s) => { const l = [1 - (i + j) / n - (2 * s) / (3 * n), i / n + s / (3 * n), j / n + s / (3 * n)]; for (let c = 0; c < 3; c++) p.push(v[0][c] * l[0] + v[1][c] * l[1] + v[2][c] * l[2]); a.push(area / (n * n)); };
    for (let i = 0; i < n; i++) for (let j = 0; i + j < n; j++) { put(i, j, 1); if (i + j < n - 1) put(i, j, 2); }
  }
  return { p: Float64Array.from(p), a: Float64Array.from(a), corners: Float64Array.from(corners) };
}

/** The box of the samples `keep` takes ((x, y, z) → boolean), their number and their area; null when it takes none. */
function boxIn({ p, a }, keep = () => true) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let n = 0, area = 0;
  for (let i = 0; i < p.length; i += 3) {
    if (!keep(p[i], p[i + 1], p[i + 2])) continue;
    n++; area += a ? a[i / 3] : 0;
    for (let c = 0; c < 3; c++) { if (p[i + c] < min[c]) min[c] = p[i + c]; if (p[i + c] > max[c]) max[c] = p[i + c]; }
  }
  return n ? { n, area, min, max, size: max.map((v, c) => v - min[c]), mid: max.map((v, c) => (v + min[c]) / 2) } : null;
}

/** Points turned k quarters about Y (one takes +X to −Z, so what faced −X faces the front). */
function quarters(p, k) {
  const out = p.slice();
  const q = ((k % 4) + 4) % 4;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], z = p[i + 2];
    if (q === 1) { out[i] = z; out[i + 2] = -x; } else if (q === 2) { out[i] = -x; out[i + 2] = -z; } else if (q === 3) { out[i] = -z; out[i + 2] = x; }
  }
  return out;
}
const turned = (S, k) => ({ p: quarters(S.p, k), a: S.a });
/** How many quarters bring what faces (x, z) to the front, +Z. */
const toFront = (x, z) => (Math.abs(z) >= Math.abs(x) ? (z >= 0 ? 0 : 2) : x > 0 ? 3 : 1);

// ---- the head -------------------------------------------------------------------------------------------

const heads = new WeakMap();
/** Spec's bare head at a height (to the mm): its width and depth, and the middle of its depth, with the face. */
function headAt(body, at) {
  let rows = heads.get(body);
  if (!rows) heads.set(body, (rows = new Map()));
  const mm = Math.round(at * 1000);
  if (!rows.has(mm)) rows.set(mm, readHead(body, mm / 1000));
  return rows.get(mm);
}
function readHead(body, y) {
  let x = 0, lo = Infinity, hi = -Infinity;
  for (const pts of [body.pts, body.facePts]) for (let i = 0; i < pts.length; i += 3) {
    if (Math.abs(pts[i + 1] - y) > 0.008) continue;
    x = Math.max(x, Math.abs(pts[i])); lo = Math.min(lo, pts[i + 2]); hi = Math.max(hi, pts[i + 2]);
  }
  return Number.isFinite(lo) ? { wide: 2 * x, deep: hi - lo, z: (lo + hi) / 2 } : null;
}

const SEAT = 0.075; // how far under the top of the head a hat's opening comes: above the brows, for its brim
const PULLED = 0.1; // one with no brim is pulled down to them
const PEAK_SEAT = 0.11; // a cap's is its back edge, which comes lower than its front
const RAISE = 0.054; // as far as a hat is raised to clear the head, before it is made larger
const RING_SEAT = 0.05;

/** Whether a point is inside Spec's bare head with `room` round it, over the top as well. */
function headWith(L, room) {
  return (x, y, z) => {
    const over = y - L.headTop;
    if (over >= room) return false;
    const h = headAt(L.body, Math.min(y, L.headTop - 0.004));
    if (!h) return false;
    const k = over > 0 ? Math.sqrt(1 - (over / room) ** 2) : 1;
    return hypot((x - L.headCentre[0]) / (h.wide / 2 + room), (z - h.z) / (h.deep / 2 + room)) < k;
  };
}

/** A hat's outline in slabs from the bottom up, and the slab its opening is at: above the brim, where it stops narrowing. */
function outline(S, box) {
  const N = 24, H = box.size[1] / N;
  const slabs = Array.from({ length: N }, (_, k) => boxIn(S, (x, y) => y >= box.min[1] + k * H - 1e-9 && y <= box.min[1] + (k + 1) * H + 1e-9));
  for (let k = 1; k < N; k++) slabs[k] ||= slabs[k - 1];
  for (let k = N - 2; k >= 0; k--) slabs[k] ||= slabs[k + 1];
  const m = slabs[N / 2];
  let open = Math.max(0, slabs.findIndex((b) => b.size[0] >= 0.7 * m.size[0] && b.size[2] >= 0.7 * m.size[2])); // (not a piece that hangs under it)
  const start = open;
  for (let k = open; k < N / 2; k++) if (slabs[k + 1].size[0] < 0.88 * slabs[k].size[0] || slabs[k + 1].size[2] < 0.88 * slabs[k].size[2]) open = k + 1;
  return { slabs, H, open, brim: open > start };
}

/**
 * How wide it is inside along an axis (0 or 2) between two heights, over how wide outside: from its middle out to its
 * inner wall on each side. At least 0.75: what fills the middle (a lining, loose bits) isn't its wall.
 */
function inside(S, at, c, y0, y1) {
  const o = 2 - c, gaps = [[], []];
  for (let i = 0; i < S.p.length; i += 3) {
    const y = S.p[i + 1], d = S.p[i + c] - at.mid[c];
    if (y < y0 || y > y1 || Math.abs(S.p[i + o] - at.mid[o]) > 0.12 * Math.max(at.size[o], 0.4 * at.size[c])) continue;
    if (Math.abs(d) > 0.375 * at.size[c]) gaps[d > 0 ? 1 : 0].push(Math.abs(d));
  }
  const near = gaps.map((g) => (g.length ? g.sort((a, b) => a - b)[Math.floor(0.1 * g.length)] : at.size[c] / 2)); // (not its one innermost point: a jewel)
  return Math.max(0.75, (2 * Math.min(...near)) / at.size[c] || 1);
}

/**
 * Whether it is two ends apart along an axis (0 or 2) with nothing between them, at its foot or a little over it: a band's
 * ends, or headphones' (whose cups can all but touch below).
 */
function twoEnds(S, box, c) {
  const h = box.size[1];
  return [[0, 0.3], [0.25, 0.5]].some(([lo, hi]) => {
    const there = (y) => y >= box.min[1] + lo * h && y <= box.min[1] + hi * h, part = boxIn(S, (x, y) => there(y));
    if (!part) return false;
    const between = boxIn(S, (x, y, z) => there(y) && Math.abs((c ? z : x) - part.mid[c]) < 0.1 * part.size[c]);
    return !between || between.area < 0.01 * part.area;
  });
}

/** What a thing worn on the head is, by its shape: a band from ear to ear, a ring open on top, or a hat. */
function headShape(S, box) {
  if (twoEnds(S, box, 0) || twoEnds(S, box, 2)) return 'band';
  // open on top: nothing over the middle of its lower edge, nor over the middle of its half height (a cap's peak can hang lower)
  const h = box.size[1], half = (x, y) => y > box.min[1] + 0.4 * h && y < box.min[1] + 0.6 * h;
  const over = [boxIn(S, (x, y) => y <= box.min[1] + 0.2 * h), boxIn(S, half)].some((at) => at && boxIn(S, (x, y, z) => y > box.min[1] + 0.25 * h && hypot((x - at.mid[0]) / at.size[0], (z - at.mid[2]) / at.size[2]) < 0.2));
  return over ? 'hat' : 'ring';
}

function placeOnHead(S0, L, { room, shape }) {
  const body = L.body, notes = [];
  let k4 = 0, S = S0, box = boxIn(S);
  const kind = shape || headShape(S, box);
  const turn = (k) => { if (k % 4) { k4 += k; S = turned(S, k); box = boxIn(S); } };
  if (kind === 'band') {
    if (!twoEnds(S, box, 0) && (twoEnds(S, box, 2) || box.size[2] > box.size[0])) { turn(1); notes.push('a band, turned a quarter so it goes from ear to ear'); }
    const h = box.size[1], low = boxIn(S, (x, y) => y <= box.min[1] + 0.15 * h), mid = low.mid[0];
    const top = (boxIn(S, (x) => Math.abs(x - mid) < 0.05 * low.size[0]) || box).max[1]; // the band's own top, between what stands on it
    const legs = boxIn(S, (x, y) => y <= box.min[1] + 0.5 * (top - box.min[1]));
    let wide = 0;
    for (let y = L.headTop - 0.1; y < L.headTop - 0.05; y += 0.01) wide = Math.max(wide, headAt(body, y)?.wide || 0);
    const wall = inside(S, legs, 0, box.min[1] + 0.45 * (top - box.min[1]), box.min[1] + 0.75 * (top - box.min[1]));
    const size = (wide + 2 * room) / (wall * legs.size[0]);
    const over = boxIn(S, (x, y) => y >= box.min[1] + 0.5 * h), wreath = over && over.size[2] > 0.7 * over.size[0]; // as deep as it is wide: a wreath with two ends, which goes round the head by its ring
    return { kind, notes, k4, size, ref: [legs.mid[0], top, (wreath ? over : legs).mid[2]], target: [L.headCentre[0], L.headTop + room + 0.006, headAt(body, L.headTop - 0.07).z] };
  }
  const name = kind === 'ring' ? 'high side' : 'peak';
  // its front: where a ring stands highest; where a cap's peak reaches out past its crown, on one side and not its opposite
  let o = kind === 'hat' ? outline(S, box) : null, crown = S, front = null, peaked = false;
  if (kind === 'ring') {
    const c = boxIn(S, (x, y) => y <= box.min[1] + 0.2 * box.size[1]).mid, tall = [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([x, z]) => boxIn(S, (X, Y, Z) => (X - c[0]) * x + (Z - c[2]) * z > 0.85 * hypot(X - c[0], Z - c[2]))?.max[1] ?? -Infinity);
    const most = Math.max(...tall);
    if (tall[0] < most - 0.04 * box.size[1]) front = [[0, 1], [1, 0], [0, -1], [-1, 0]][tall.indexOf(most)];
  } else {
    const m = o.slabs[o.slabs.length / 2], lower = o.slabs.slice(0, o.slabs.length / 2);
    const past = [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([x, z]) => { const c = x ? 0 : 2; return { x, z, by: Math.max(...lower.map((b) => (x + z > 0 ? b.max[c] - m.max[c] : m.min[c] - b.min[c]))) / m.size[c] }; });
    const far = past.reduce((p, q) => (q.by > p.by ? q : p)), other = past.find((p) => p.x === -far.x && p.z === -far.z);
    if (far.by > 0.2 && other.by < 0.4 * far.by) front = [far.x, far.z];
  }
  if (front) {
    const k = toFront(front[0], front[1]);
    if (k) { notes.push(`turned, its ${name} to the front`); const r = placeOnHead(turned(S, k), L, { room, shape: kind }); return { ...r, k4: k4 + k + r.k4, notes: [...notes, ...r.notes] }; }
    if (kind === 'hat') { // the crown alone, without what reaches out in front of it
      const m = o.slabs[o.slabs.length / 2], edge = m.max[2] + 0.02 * m.size[2], p = [], a = [];
      for (let i = 0; i < S.a.length; i++) if (S.p[i * 3 + 2] <= edge) { p.push(S.p[i * 3], S.p[i * 3 + 1], S.p[i * 3 + 2]); a.push(S.a[i]); }
      crown = { p: Float64Array.from(p), a: Float64Array.from(a) };
      o = outline(crown, boxIn(crown)); peaked = true;
    }
  }
  const cbox = peaked ? boxIn(crown) : box;
  const seatY = L.headTop - (kind === 'ring' ? RING_SEAT : peaked ? PEAK_SEAT : o.brim ? SEAT : PULLED), at = headAt(body, seatY);
  const opening = kind === 'ring' ? boxIn(S, (x, y) => y <= box.min[1] + 0.2 * box.size[1]) : o.slabs[o.open];
  const bottom = kind === 'ring' ? box.min[1] : cbox.min[1] + o.open * o.H;
  const [wx, wz] = [0, 2].map((c) => inside(crown, opening, c, bottom, kind === 'ring' ? box.min[1] + 0.35 * box.size[1] : bottom + 2 * o.H));
  const round = (y) => { const h = headAt(body, y); return Math.max((h.wide + 2 * room) / (wx * opening.size[0]), (h.deep + 2 * room) / (wz * opening.size[2])); }; // the size that goes round the head there
  let size = round(seatY), seat = seatY;
  if (kind === 'hat') {
    // the hat's outer surface has to stay outside the head with its room: its sides all the way up, and its top over it.
    // What is inside it (a lining, a crown's velvet) is out of sight and may meet the hair
    const inHead = headWith(L, 0.75 * room), c = opening.mid, M = 28, roof = new Map(), cell = (v, k) => Math.floor(((v - cbox.min[k]) / cbox.size[k]) * M);
    for (let i = 0; i < crown.p.length; i += 3) { const k = cell(crown.p[i], 0) * 64 + cell(crown.p[i + 2], 2); if (!(roof.get(k) >= crown.p[i + 1])) roof.set(k, crown.p[i + 1]); }
    const tops = [...roof].map(([k, y]) => [cbox.min[0] + ((Math.floor(k / 64) + 0.5) / M) * cbox.size[0] - c[0], y - bottom, cbox.min[2] + (((k % 64) + 0.5) / M) * cbox.size[2] - c[2]]).filter((v) => v[1] > 0);
    const clears = (s, y0) => {
      let hit = 0;
      for (const [x, y, z] of tops) if (inHead(L.headCentre[0] + s * x, y0 + s * y, at.z + s * z)) hit++;
      if (hit > 0.01 * tops.length) return false;
      return o.slabs.every((b, k) => {
        const y = y0 + s * ((k + 0.5 - o.open) * o.H), over = (y - L.headTop) / room;
        if (k < o.open || over >= 1) return true;
        const h = headAt(body, Math.min(y, L.headTop - 0.004)), part = over > 0 ? Math.sqrt(1 - over * over) : 1;
        return s * b.size[0] >= (h.wide + 2 * room) * part && s * b.size[2] >= (h.deep + 2 * room) * part;
      });
    };
    const top = (s, y0) => y0 + s * (cbox.max[1] - bottom) >= L.headTop + room; // and its top to stand over the head's
    const seats = []; for (let y = seatY; y < seatY + RAISE + 1e-4; y += 0.003) seats.push([y, round(y)]);
    search: for (let grow = 1; ; grow *= 1.03) {
      for (const [y, fits] of seats) if (top(grow * fits, y) && clears(grow * fits, y)) { seat = y; size = grow * fits; break search; }
      if (grow > 1.6) { notes.push('no size of it clears the head: look at it'); [seat, size] = seats.at(-1); break; }
    }
  }
  if (size * Math.max(opening.size[0], opening.size[2]) > 0.4) notes.push('far larger than a head: look at it');
  return { kind, notes, k4, size, ref: [opening.mid[0], bottom, opening.mid[2]], target: [L.headCentre[0], seat, at.z] };
}

// ---- glasses, the back, the hand ------------------------------------------------------------------------

function placeGlasses(S0, L) {
  const notes = [];
  let box = boxIn(S0), k4 = 0, S = S0;
  if (Math.min(box.size[0], box.size[2]) > 0.3 * Math.max(box.size[0], box.size[2])) {
    // arms open: the end with the most surface is the lenses'
    const ends = [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([x, z]) => {
      const c = x ? 0 : 2, s = x || z, edge = s > 0 ? box.max[c] : box.min[c];
      return { x, z, area: boxIn(S0, (X, Y, Z) => Math.abs((c ? Z : X) - edge) <= 0.12 * box.size[c]).area };
    }).sort((a, b) => b.area - a.area);
    k4 = toFront(ends[0].x, ends[0].z);
    if (ends[0].area < 1.3 * ends[1].area) { k4 = 0; notes.push('which end holds the lenses is not clear: taken to face forward as it came'); }
    else if (k4) notes.push('turned, its lenses to the front');
  } else if (box.size[2] > box.size[0]) { k4 = 1; notes.push('folded, turned a quarter to face forward'); }
  if (k4) { S = turned(S0, k4); box = boxIn(S); }
  const lens = boxIn(S, (x, y, z) => z >= box.max[2] - 0.15 * box.size[2]);
  const e = L.eyes || L.headCentre;
  return { notes, k4, size: L.headWidth / box.size[0], ref: [lens.mid[0], lens.mid[1], box.max[2]], target: [L.headCentre[0], e[1], (L.faceFront ?? e[2] + 0.08) + 0.006] };
}

const ON_BACK = 0.9; // a bag's height, in torsos (shoulders to hips)

function placeOnBack(S0, L) {
  const notes = [], N = 24;
  const read = (S) => { // each face as a depth map, and how far its two sides stand out past its middle, over the upper half
    const box = boxIn(S), near = new Map(), far = new Map(), mid = (v) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)];
    const cell = (v, c) => Math.min(N - 1, Math.floor(((v - box.min[c]) / box.size[c]) * N));
    for (let i = 0; i < S.p.length; i += 3) {
      const key = cell(S.p[i], 0) * N + cell(S.p[i + 1], 1);
      near.set(key, Math.max(near.get(key) ?? -Infinity, S.p[i + 2])); far.set(key, Math.min(far.get(key) ?? Infinity, S.p[i + 2]));
    }
    const stands = (m, sign) => {
      const side = [], middle = [];
      for (const [key, z] of m) { const x = (Math.floor(key / N) + 0.5) / N, y = ((key % N) + 0.5) / N; if (y < 0.45 || y > 0.85) continue; const off = Math.abs(x - 0.5); if (off < 0.07) middle.push(sign * z); else if (off > 0.1 && off < 0.36) side.push(sign * z); }
      side.sort((a, b) => a - b);
      return side.length && middle.length ? (side[Math.floor(0.75 * side.length)] - mid(middle)) / box.size[2] : 0;
    };
    const flat = [...near].filter(([key]) => Math.abs((Math.floor(key / N) + 0.5) / N - 0.5) < 0.1 && (key % N) / N > 0.2 && (key % N) / N < 0.8).map(([, z]) => z);
    return { box, front: stands(near, 1), back: stands(far, -1), face: flat.length ? mid(flat) : box.max[2] };
  };
  // two straps stand out past the sack between them: that side goes to the back
  const ways = [0, 1, 2, 3].map((k) => { const q = read(k ? turned(S0, k) : S0); return { ...q, k, by: q.front - q.back }; });
  const best = ways.reduce((a, b) => (b.by > a.by + 1e-9 ? b : a)), next = Math.max(...ways.filter((w) => w !== best).map((w) => w.by)), found = best.by > 0.03 && best.by > next + 0.05;
  const r = found ? best : ways[0], k4 = r.k;
  if (!found) notes.push('no straps found: left facing as it came');
  else if (k4) notes.push('turned, its straps to the back');
  const size = (ON_BACK * (L.shoulder - L.hips)) / r.box.size[1];
  const top = L.shoulder + 0.02, mid = top - (size * r.box.size[1]) / 2;
  const back = boxIn({ p: L.body.pts }, (x, y) => Math.abs(x) < 0.1 && Math.abs(y - mid) < 0.3 * size * r.box.size[1]);
  return { notes, k4, size, ref: [r.box.mid[0], r.box.max[1], r.face], target: [L.centre[0], top, (back ? back.min[2] : 0) - 0.004] };
}

export const HELD_LENGTH = 0.35; // metres, when none is given
export const STAFF_LENGTH = 1.65; // metres: twice the height of Spec's palm with its arm lowered (0.82), so that a staff held at its middle reaches the ground when it stands upright
const GRIP = 0.12; // where along it a hand holds it, from its lower end

/** The direction a model is longest in, by how its surface lies, and how much longer than it is wide; y up when upright. */
function longAxis({ p, a }) {
  const m = [0, 0, 0], C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  let t = 0;
  for (let i = 0; i < a.length; i++) { t += a[i]; for (let c = 0; c < 3; c++) m[c] += a[i] * p[i * 3 + c]; }
  for (let c = 0; c < 3; c++) m[c] /= t;
  for (let i = 0; i < a.length; i++) for (let c = 0; c < 3; c++) for (let d = 0; d < 3; d++) C[c][d] += a[i] * (p[i * 3 + c] - m[c]) * (p[i * 3 + d] - m[d]);
  let v = [0.3, 1, 0.2];
  for (let k = 0; k < 200; k++) { const w = C.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]), l = hypot(...w) || 1; v = w.map((x) => x / l); }
  const big = [0, 1, 2].reduce((n, c) => (Math.abs(v[c]) > Math.abs(v[n]) ? c : n), 1);
  return v[big] < 0 ? v.map((x) => -x) : v;
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Rows (where +X, +Y and +Z of the placed thing come from) → degrees, three.js's XYZ order. */
function turnOf([X, Y, Z]) {
  const deg = 180 / Math.PI, y = Math.asin(Math.max(-1, Math.min(1, X[2])));
  return Math.abs(X[2]) < 0.9999999 ? [Math.atan2(-Y[2], Z[2]) * deg, y * deg, Math.atan2(-X[1], X[0]) * deg] : [Math.atan2(Z[1], Y[1]) * deg, y * deg, 0];
}

function placeInHand(S, L, side, length, hold) {
  const notes = [];
  let axis = longAxis(S);
  const along = (v) => { let lo = Infinity, hi = -Infinity; for (let i = 0, q = S.corners; i < q.length; i += 3) { const t = q[i] * v[0] + q[i + 1] * v[1] + q[i + 2] * v[2]; lo = Math.min(lo, t); hi = Math.max(hi, t); } return [lo, hi]; };
  let [lo, hi] = along(axis);
  // which end is held: a guard (it stands out near one end, with a narrower grip between it and the end) is over the
  // hand; else what is widest at an end is a head (a star, an axe), and the other end is held; else the lower end
  const N = 20, wide = Array(N).fill(0);
  const u0 = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1], u = cross(u0, axis), ul = hypot(...u), U = u.map((x) => x / ul), V = cross(axis, U);
  const span = Array.from({ length: N }, () => [Infinity, -Infinity, Infinity, -Infinity]);
  for (let i = 0; i < S.p.length; i += 3) {
    const q = [S.p[i], S.p[i + 1], S.p[i + 2]], at = (v) => q[0] * v[0] + q[1] * v[1] + q[2] * v[2];
    const b = span[Math.max(0, Math.min(N - 1, Math.floor(((at(axis) - lo) / (hi - lo)) * N)))], x = at(U), y = at(V);
    b[0] = Math.min(b[0], x); b[1] = Math.max(b[1], x); b[2] = Math.min(b[2], y); b[3] = Math.max(b[3], y);
  }
  span.forEach((b, k) => { wide[k] = b[1] >= b[0] ? Math.max(b[1] - b[0], b[3] - b[2]) : 0; });
  const usual = wide.slice().sort((x, y) => x - y)[N / 2];
  const guardOf = (w) => Math.max(0, ...[3, 4, 5, 6, 7, 8].filter((k) => w[k] > 1.5 * usual && Math.min(...w.slice(1, k)) < 0.6 * w[k]).map((k) => w[k]));
  const back = wide.slice().reverse(), guards = [guardOf(wide), guardOf(back)], heads = [Math.max(...wide.slice(0, 3)), Math.max(...back.slice(0, 3))];
  const flip = Math.max(...guards) > 0 ? guards[1] > guards[0] : Math.max(...heads) > 1.6 * usual ? heads[0] > 1.2 * heads[1] : false;
  if (flip) { axis = axis.map((x) => -x); [lo, hi] = [-hi, -lo]; notes.push(guards[1] > 0 ? 'turned end for end, its guard over the hand' : 'turned end for end, its wide end the far one'); }
  else if (!Math.max(...guards) && Math.max(...heads) <= 1.6 * usual && Math.abs(axis[1]) < 0.7) notes.push('which end is held is a guess');
  const size = (length > 0 ? length : hold === 'middle' ? STAFF_LENGTH : HELD_LENGTH) / (hi - lo);
  // out of the fist is forward, +Z: the arm comes down about that axis, so it points the same way with the arm down.
  // What was its front is turned up
  let up = Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
  const d = up[0] * axis[0] + up[1] * axis[1] + up[2] * axis[2];
  up = up.map((x, c) => x - d * axis[c]); const l = hypot(...up); up = up.map((x) => x / l);
  const rows = [cross(up, axis), up, axis], put = (q) => rows.map((v) => v[0] * q[0] + v[1] * q[1] + v[2] * q[2]);
  const T = new Float64Array(S.p.length);
  for (let i = 0; i < T.length; i += 3) T.set(put([S.p[i], S.p[i + 1], S.p[i + 2]]), i);
  // held where it is thinnest near that end: on the grip, not on the guard or the pommel
  let grip = lo + GRIP * (hi - lo), thick = null;
  for (const g of hold === 'middle' ? [0.5] : [0.12, 0.1, 0.14, 0.08, 0.16, 0.06, 0.18]) {
    const z0 = lo + g * (hi - lo), b = boxIn({ p: T }, (x, y, z) => Math.abs(z - z0) < 0.02 * (hi - lo));
    if (b && (!thick || b.size[0] + b.size[1] < 0.85 * (thick.size[0] + thick.size[1]))) { thick = b; grip = z0; }
  }
  if (!thick && hold === 'middle') grip = (lo + hi) / 2;
  thick ||= boxIn({ p: T });
  const sign = side === 'left' ? 1 : -1, wrist = L[`${side}Hand`], knuckle = L[`${side}Knuckle`];
  const palm = knuckle ? wrist.map((v, c) => v + 0.75 * (knuckle[c] - v)) : [wrist[0] + sign * 0.06, wrist[1], wrist[2]];
  const under = boxIn({ p: L.body.pts }, (x, y, z) => Math.abs(x - palm[0]) < 0.015 && Math.abs(z - palm[2]) < 0.03 && Math.abs(y - palm[1]) < 0.06);
  return { notes, hold, turn: turnOf(rows), size, ref: [thick.mid[0], thick.mid[1], grip], target: [palm[0], (under ? under.min[1] : palm[1] - 0.012) - (size * thick.size[1]) / 2, palm[2]] };
}

// ---- shoes ----------------------------------------------------------------------------------------------

const FOOT = 0.07; // metres: what of the foot a shoe is sized by, under the ankle; over it the leg leans, and the shoe is bent to it (./open.js)
const OPEN = 0.003; // metres: the room a shoe is opened with, between the skin and its outside
const SOLE = 0.006; // metres: the least of a sole under the foot

/** Where a pair comes apart: the cut across X (quarters k) that the least surface crosses. → { at, share } of the area */
function pairCut(prims, centre, k) {
  let lo = Infinity, hi = -Infinity, total = 0;
  const spans = [];
  for (const { pos, idx } of prims) for (let t = 0; t + 2 < idx.length; t += 3) {
    const v = [0, 1, 2].map((j) => [0, 1, 2].map((c) => pos[idx[t + j] * 3 + c] - centre[c]));
    const x = v.map((q) => (k ? q[2] : q[0]));
    const u = v[1].map((a, c) => a - v[0][c]), w = v[2].map((a, c) => a - v[0][c]);
    const area = hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
    const a = Math.min(...x), b = Math.max(...x);
    lo = Math.min(lo, a); hi = Math.max(hi, b); total += area;
    spans.push([a, b, area]);
  }
  let best = null;
  for (let i = 0; i <= 40; i++) {
    const at = lo + (hi - lo) * (0.3 + 0.01 * i);
    let cross = 0, left = 0;
    for (const [a, b, area] of spans) { if (a < at && b > at) cross += area; else if (a >= at) left += area; }
    const share = cross / total, even = left / total;
    const off = Math.abs(i - 20);
    if (even > 0.3 && even < 0.7 && (!best || share < best.share - 1e-9 || (Math.abs(share - best.share) <= 1e-9 && off < best.off))) best = { at, share, off };
  }
  return best;
}

/** One shoe (its samples, placed) against the foot on its side: the share of the foot's points that come outside it,
 * sideways, or (forward of `toes`) up through its top. */
function footOut(shoe, foot, upTo = Infinity, toes = Infinity) {
  const CELL = 0.008, roof = new Map(), cell = (x, z) => Math.round(x / CELL) * 4096 + Math.round(z / CELL);
  for (let i = 0; i < shoe.length; i += 3) { const k = cell(shoe[i], shoe[i + 2]); if (!(roof.get(k) >= shoe[i + 1])) roof.set(k, shoe[i + 1]); }
  const BAND = 0.006, SECT = 24, reach = new Map(), mids = new Map();
  const bandOf = (y) => Math.floor(y / BAND);
  const boxes = new Map();
  for (let i = 0; i < shoe.length; i += 3) { const b = bandOf(shoe[i + 1]); let m = boxes.get(b); if (!m) boxes.set(b, (m = [Infinity, -Infinity, Infinity, -Infinity])); m[0] = Math.min(m[0], shoe[i]); m[1] = Math.max(m[1], shoe[i]); m[2] = Math.min(m[2], shoe[i + 2]); m[3] = Math.max(m[3], shoe[i + 2]); }
  for (const [b, m] of boxes) mids.set(b, [(m[0] + m[1]) / 2, (m[2] + m[3]) / 2]);
  const sector = (x, z) => Math.min(SECT - 1, Math.floor(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * SECT));
  for (let i = 0; i < shoe.length; i += 3) { const b = bandOf(shoe[i + 1]), c = mids.get(b), x = shoe[i] - c[0], z = shoe[i + 2] - c[1], key = b * SECT + sector(x, z); reach.set(key, Math.max(reach.get(key) || 0, hypot(x, z))); }
  const lowest = Math.min(...boxes.keys());
  let n = 0, out = 0;
  for (let i = 0; i < foot.length; i += 3) {
    if (foot[i + 1] > upTo) continue;
    if (foot[i + 2] > toes && foot[i + 1] > 0.02) { const h = roof.get(cell(foot[i], foot[i + 2])); if (h !== undefined && h > 0.02 && foot[i + 1] > h + 0.0005) { n++; out++; continue; } }
    const b = bandOf(foot[i + 1]), c = mids.get(b);
    if (!c) { if (foot[i + 1] < 0.025 && b < lowest) { n++; out++; } continue; }
    const x = foot[i] - c[0], z = foot[i + 2] - c[1], r = reach.get(b * SECT + sector(x, z));
    if (r === undefined) { if (foot[i + 1] < 0.025) { n++; out++; } continue; } // open there: its throat or over its collar, but by the foot's own sole a gap shows it
    n++; if (hypot(x, z) > r + 0.0005) out++;
  }
  return { n, out, share: n ? out / n : 1 };
}

function placeShoes(prims, centre, S0, L) {
  const notes = [];
  const cuts = [0, 1].map((k) => ({ k, ...(pairCut(prims, centre, k) || { share: Infinity }) })).sort((a, b) => a.share - b.share);
  if (!(cuts[0].share < 0.08)) return null; // one shoe, or a pair grown together
  let k4 = cuts[0].k, at = cuts[0].at; // (one quarter takes Z to X: the cut keeps its value)
  let S = turned(S0, k4);
  // one side's samples, without what hangs under it: the lowest 0.3 % of its surface, where that takes more than a hair off
  const shoeOf = (side) => {
    const on = []; let total = 0;
    for (let i = 0; i < S.a.length; i++) if ((S.p[i * 3] - at) * side > 0) { on.push(i); total += S.a[i]; }
    on.sort((a, b) => S.p[a * 3 + 1] - S.p[b * 3 + 1]);
    let k = 0, sum = 0;
    while (k < on.length - 1 && sum + S.a[on[k]] < 0.003 * total) sum += S.a[on[k++]];
    const y = (i) => S.p[on[i] * 3 + 1], from = y(k) - y(0) > 0.02 * (y(on.length - 1) - y(0)) ? k : 0;
    return { q: Float64Array.from(on.slice(from).flatMap((i) => [S.p[i * 3], S.p[i * 3 + 1], S.p[i * 3 + 2]])), loose: from > 0 };
  };
  const measure = ({ q, loose }) => { const box = boxIn({ p: q }), h = box.size[1]; return { q, loose, box, sole: boxIn({ p: q }, (x, y) => y <= box.min[1] + 0.2 * Math.min(h, box.size[2])), upper: boxIn({ p: q }, (x, y) => y >= box.max[1] - 0.3 * h) }; };
  let pair = { left: measure(shoeOf(1)), right: measure(shoeOf(-1)) };
  // the shaft, or the collar, stands at the heel: the toes are the other way
  const lean = (pair.left.sole.mid[2] - pair.left.upper.mid[2]) / pair.left.sole.size[2] + (pair.right.sole.mid[2] - pair.right.upper.mid[2]) / pair.right.sole.size[2];
  if (lean < -0.06) { k4 += 2; at = -at; S = turned(S0, k4); pair = { left: measure(shoeOf(1)), right: measure(shoeOf(-1)) }; }
  else if (lean < 0.06) notes.push('which end holds the toes is not clear: left as it came');
  if (k4 % 4) notes.push('turned, its toes to the front');
  const feet = {};
  for (const [side, sign] of [['left', 1], ['right', -1]]) {
    const pts = []; const b = L.body.pts;
    for (let i = 0; i < b.length; i += 3) if (b[i] * sign > 0 && b[i + 1] < 0.5) pts.push(b[i], b[i + 1], b[i + 2]);
    const foot = Float64Array.from(pts), low = boxIn({ p: foot }, (x, y) => y < 0.05);
    feet[side] = { foot, low };
  }
  // what is under the foot inside it: the first surface over the sole's underside, at the heel
  const insole = ({ q, box, sole }) => {
    const len = sole.size[2], zs = sole.min[2] + 0.25 * len, hs = [];
    for (let i = 0; i < q.length; i += 3) if (Math.abs(q[i] - sole.mid[0]) < 0.12 * sole.size[0] && Math.abs(q[i + 2] - zs) < 0.06 * len) hs.push(q[i + 1] - box.min[1]);
    hs.sort((a, b) => a - b);
    const h = hs.find((v, i) => i && v - hs[i - 1] > 0.02 * len);
    return h !== undefined && h < 0.3 * len ? h : 0.07 * len;
  };
  const bits = ['left', 'right'].some((k) => pair[k].loose);
  if (bits) notes.push('loose bits hang under a sole: its lift is taken from the sole');
  const len = (pair.left.sole.size[2] + pair.right.sole.size[2]) / 2, thick = (insole(pair.left) + insole(pair.right)) / 2;
  const want = (feet.left.low.size[2] + feet.right.low.size[2]) / 2;
  // a try: how large, how much wider, how far its underside is under the foot (metres), and how far forward of the foot's middle
  const put = (t, side) => { const m = pair[side], f = feet[side].low; return [f.mid[0] - t.size * t.wide * m.sole.mid[0], -t.size * m.box.min[1] - t.under, f.mid[2] + t.ahead - t.size * m.sole.mid[2]]; };
  const out = (t, upTo) => {
    let n = 0, o = 0;
    for (const side of ['left', 'right']) { const d = put(t, side), q = pair[side].q, w = new Float64Array(q.length); for (let i = 0; i < q.length; i++) w[i] = q[i] * t.size * (i % 3 ? 1 : t.wide) + d[i % 3]; const r = footOut(w, feet[side].foot, upTo, feet[side].low.mid[2]); n += r.n; o += r.out; }
    return n ? o / n : 1;
  };
  // as long as the foot and a little more, standing on its own sole; then higher, further forward or back, wider and
  // longer, as far as that keeps the foot from coming through it: each costs a little, so what is least changed wins
  let best = null;
  for (let m = 1.06; m < 1.261; m += 0.04) for (const wide of [1, 1.08, 1.16, 1.24]) {
    const size = (m * want) / len, sole = Math.max(SOLE, size * thick);
    for (const k of [1, 0.5, 0]) for (const ahead of [0, 0.006, -0.006, 0.012, -0.012]) {
      const cost = 0.15 * (m - 1.06) + 0.05 * (wide - 1) + 0.002 * (1 - k) + 0.1 * Math.abs(ahead);
      if (best && cost >= best.cost) continue;
      const t = { size, wide, under: SOLE + k * (sole - SOLE), ahead }, shows = out(t, FOOT);
      if (!best || shows + cost < best.cost) best = { ...t, cost: shows + cost };
    }
  }
  const shows = out(best), { size, wide } = best;
  if (wide > 1) notes.push(`made ${Math.round((wide - 1) * 100)} % wider, for Spec's foot`);
  if (shows > 0.02) notes.push(`${Math.round(shows * 100)} % of the foot and leg inside came through; it is opened over them`);
  return { notes, k4, size, at, wide, sole: bits ? -best.under : null, put: { left: put(best, 'left'), right: put(best, 'right') } };
}

// ---- the place ------------------------------------------------------------------------------------------

const round5 = (v) => Math.round(v * 1e5) / 1e5 || 0;

/**
 * A place cleaned, with a pair of shoes' own part of it kept:
 * feet { cut, wide, open, sole, left: [x, y, z], right: [x, y, z] }: where the pair comes apart (the model's own units, from its
 * centre), how much wider each shoe is made, the room it is opened
 * over the foot and leg with (metres; ./open.js), the sole's height from the placed centre where bits hang under it (metres), and each shoe's shift (metres).
 * And what is held, with how: hold 'end' | 'middle' (makeWearable closes the hand on it).
 */
export function cleanWearPlace(place) {
  const out = cleanPlace(place, WIDE), f = place?.feet;
  const ok = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && Math.abs(x) <= WIDE.move);
  if (f && Number.isFinite(f.cut) && ok(f.left) && ok(f.right)) out.feet = { cut: f.cut, ...(f.wide >= 0.5 && f.wide <= 2 && f.wide !== 1 ? { wide: f.wide } : {}), ...(f.open > 0 && f.open <= 0.02 ? { open: f.open } : {}), ...(Number.isFinite(f.sole) ? { sole: round5(f.sole) } : {}), left: f.left.map(round5), right: f.right.map(round5) };
  if (place?.hold === 'end' || place?.hold === 'middle') out.hold = place.hold;
  return out;
}

/**
 * A placed pair of shoes put on its feet: each shoe made wider and moved by its own part of the place, and what joined the two left out
 * (a model of a pair can touch). Changes prims (their vertices already placed). → each prim's vertices' shoes (1 left,
 * -1 right), or null when the place has no pair
 */
export function setFeet(prims, place, centre) {
  if (!place.feet) return null;
  const { cut, wide = 1, left, right } = place.feet, mid = centre[0] + place.move[0], x0 = mid + cut * place.size;
  return prims.map((p) => {
    const sides = Int8Array.from({ length: p.pos.length / 3 }, (_, v) => (p.pos[v * 3] > x0 ? 1 : -1)), onLeft = (v) => sides[v] > 0;
    const idx = [];
    for (let t = 0; t + 2 < p.idx.length; t += 3) { const n = onLeft(p.idx[t]) + onLeft(p.idx[t + 1]) + onLeft(p.idx[t + 2]); if (n === 0 || n === 3) idx.push(p.idx[t], p.idx[t + 1], p.idx[t + 2]); }
    p.idx = Uint32Array.from(idx);
    for (let i = 0; i < p.pos.length; i += 3) { const d = onLeft(i / 3) ? left : right; p.pos[i] = mid + (p.pos[i] - mid) * wide; for (let c = 0; c < 3; c++) p.pos[i + c] += d[c]; }
    if (p.nor && wide !== 1) for (let i = 0; i < p.nor.length; i += 3) { const x = p.nor[i] / wide, l = hypot(x, p.nor[i + 1], p.nor[i + 2]) || 1; p.nor[i] = x / l; p.nor[i + 1] /= l; p.nor[i + 2] /= l; }
    return sides;
  });
}

/**
 * Step 2, Place: where a plain model of this type goes on Spec, as the importer's place block about the
 * model's own centre ({ move, turn, size }). null when the type has no automatic place (earrings, charms,
 * hair, gloves): those are placed by hand.
 *
 * A hat, glasses, what is worn on the back, what is held and shoes are measured, not taken by their box, and turned where
 * the model shows its front elsewhere than +Z. Two more keys come with them: `notes`, what was turned or is in doubt, in
 * words; and for a pair of shoes `feet`, where the pair comes apart and each shoe's own shift, which bindToSpec applies.
 *   opts.length  what is held: its longest side, metres (0.35; a staff 1.65). It points forward out of the fist
 *   opts.hold    what is held: 'end' (a sword, a wand, a tool: the default) or 'middle' (a staff). A model has no size
 *                of its own to tell a staff from a wand by, so it is asked for
 *   opts.room    hats, rings and bands: the room left round the bare head for hair, metres (0.02)
 *   opts.shape   'hat', 'ring' (open on top: a tiara) or 'band' (ear to ear), instead of what the model's shape says
 */
export function autoPlace(glb, type, spec, opts = {}) {
  const measured = ['hat', 'glasses', 'back', 'handR', 'handL', 'shoes'].includes(type);
  const p = PLACES[type];
  if (!p && !measured) return null;
  const { json, bin } = parseGlb(glb);
  const prims = plainPrims(json, bin);
  const box = boxOf(prims);
  const L = specLandmarks(spec);
  const c = box.centre;
  if (measured && prims.length) {
    const S = surface(prims, c);
    if (!S.a.length) return null;
    let r;
    if (type === 'hat') r = placeOnHead(S, L, { room: Number.isFinite(opts.room) ? Math.max(0.002, opts.room) : 0.02, shape: ['hat', 'ring', 'band'].includes(opts.shape) ? opts.shape : null });
    else if (type === 'glasses') r = placeGlasses(S, L);
    else if (type === 'back') r = placeOnBack(S, L);
    else if (type === 'shoes') {
      r = placeShoes(prims, c, S, L);
      if (r) {
        const turn = [0, ((((r.k4 % 4) + 4) % 4) * 90 + 180) % 360 - 180, 0], mean = r.put.left.map((v, a) => (v + r.put.right[a]) / 2);
        const place = { move: mean.map((v, a) => v - c[a]), turn, size: r.size };
        const clean = cleanPlace(place, WIDE), own = (v) => v.map((x, a) => round5(x - c[a] - clean.move[a]));
        return { ...clean, feet: { cut: r.at, ...(r.wide > 1 ? { wide: r.wide } : {}), open: OPEN, ...(r.sole !== null ? { sole: round5(r.sole - c[1] - clean.move[1]) } : {}), left: own(r.put.left), right: own(r.put.right) }, notes: r.notes };
      }
      // one shoe or a pair that won't come apart: by the box, as a whole
      const s = Math.min((L.ankle * 3) / Math.max(box.size[1], 1e-6), L.feetWidth / Math.max(box.size[0], 1e-6));
      return { ...cleanPlace({ move: [L.feetMid[0] - c[0], (box.size[1] * s) / 2 - c[1], L.feetMid[2] + 0.03 - c[2]], turn: [0, 0, 0], size: s }, WIDE), notes: ['not a pair that comes apart: placed whole, look at it'] };
    } else r = placeInHand(S, L, type === 'handL' ? 'left' : 'right', opts.length, opts.hold === 'middle' ? 'middle' : 'end');
    const turn = r.turn || [0, ((((r.k4 % 4) + 4) % 4) * 90 + 180) % 360 - 180, 0];
    const move = r.target.map((t, a) => t - c[a] - r.size * r.ref[a]);
    if (r.hold) { // up against the palm
      const M = placeMatrix(cleanPlace({ move, turn, size: r.size }, WIDE), c, WIDE);
      const put = prims.map((p) => { const pos = new Float32Array(p.pos.length); for (let i = 0; i < pos.length; i += 3) pos.set(transformPoint(M, [p.pos[i], p.pos[i + 1], p.pos[i + 2]]), i); return { pos, idx: p.idx }; });
      seatInPalm(put, spec.bind ? spec : specRig(spec), type === 'handL' ? 'left' : 'right').forEach((v, a) => { move[a] += v; });
    }
    return { ...cleanPlace({ move, turn, size: r.size }, WIDE), ...(r.kind ? { shape: r.kind } : {}), ...(r.hold ? { hold: r.hold } : {}), notes: r.notes };
  }
  let s = 1, ref, target;
  if (p.top) {
    const top = L[p.top], bottom = L[p.bottom];
    s = (top - bottom) / Math.max(box.size[1], 1e-6);
    ref = [c[0], box.max[1], c[2]];
    const sl = slice(L.body, (top + bottom) / 2);
    target = [L.centre[0], top, sl ? sl.centre[2] : L.centre[2]];
  } else {
    if (p.width === 'neck') { const sl = L.neck && slice(L.body, L.neck[1]); s = ((sl ? sl.max[0] - sl.min[0] : 0.11) * p.widthMul) / Math.max(box.size[0], 1e-6); }
    else if (p.width === 'waist') { const sl = slice(L.body, L.waist); s = ((sl ? sl.max[0] - sl.min[0] : 0.28) * p.widthMul) / Math.max(box.size[0], 1e-6); }
    ref = p.at === 'tailBase' ? [c[0], c[1], box.max[2]] : c.slice();
    if (p.at === 'neck') target = L.neck;
    else if (p.at === 'waist') { const sl = slice(L.body, L.waist); target = [L.centre[0], L.waist, sl ? sl.centre[2] : L.centre[2]]; }
    else if (p.at === 'tailBase') { const sl = slice(L.body, L.hipsPos[1]); target = [L.centre[0], L.hipsPos[1], sl ? sl.min[2] : 0]; }
  }
  if (!target) return null;
  if (!Number.isFinite(s) || s <= 0) s = 1;
  // T(target)·S·T(−ref) written as the place about the centre: move = target − c − s·(ref − c)
  const move = target.map((t, a) => t - c[a] - s * (ref[a] - c[a]));
  return cleanPlace({ move, turn: [0, 0, 0], size: s }, WIDE);
}
