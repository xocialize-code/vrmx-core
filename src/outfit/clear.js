// Layers: an outer garment made to clear the cloth worn under it (vrmx-studio Docs/plans/OUTFIT-PLAN.md step 3 slice 5).
//
// Every garment is grown from the skin on its own, so a close outer layer and a looser inner one cross: a shirt shows
// through a fitted jacket. clearInner moves the outer garment's vertices out, along their own outward normals, until
// each sits `gap` outside the inner cloth wherever it would be inside it or closer than that. The push is then spread
// to the neighbouring vertices, falling off, so the cloth bulges over what is under it instead of creasing. Weights
// are left as they are: both layers are skinned from the same skin, so they move together.
//
// Which way is out: the parts' own normals are not oriented the same way everywhere (the swept parts and the shell
// are made differently), so each normal is turned to agree with the skin's normal at the nearest skin point, or, for
// cloth more than 5 cm off the skin, with the direction away from the nearest bone.
//
// Near its open edges a shell's own normal is not the way out (builder 4). A shell's ease tapers to nothing at its
// edges (./build.js growShell), so the cloth turns in toward the skin there and its normal leans over the edge: down
// at a hem, toward the middle at an open front. Pushed along it, a jacket's hem went down instead of out (by 48 mm
// on average and up to 107 mm, over a sweatshirt and a skirt on Spec) and its two fronts went toward each other (15
// of their 72 places past the middle, the gap between them 9 mm from 45). So within EDGE_REACH of an open edge a
// part grown from the skin is pushed the way it was grown (the skin's normal each vertex came from), blended into
// its own normal over that distance and evened out with its neighbours.
import { makeSurface, nearest } from '../fit/geom.js';
import { hypot } from '../math.js';

const SEARCH = 0.06; // how far from an outer vertex inner cloth is looked for (metres)
const SKIN_SEARCH = 0.05; // how far the nearest skin point is looked for, for which way is out; farther cloth goes by the bones
const SPREAD = 6; // passes spreading the push to the neighbours
const FALLOFF = 0.82; // how much of a neighbour's push a vertex takes on each pass
const FACING = 0.2; // an inner point counts only where its cloth faces the way the outer vertex does
const EDGE_REACH = 0.05; // how far in from a grown part's open edge, along the cloth, its push is turned to the way it was grown (metres)
const EDGE_CALM = 4; // passes evening that way out with the neighbours' (the skin's normals fan out at a cleft)

/** The cloth's thickness in metres for a thickness value (0–1), as the shell builder takes it. */
export const clothThickness = (thickness) => 0.0015 + thickness * 0.008;

/** The gap kept between an outer cloth and the inner one: half of each cloth's thickness, and 2 mm more. */
export const layerGap = (outerThickness, innerThickness) => 0.002 + 0.5 * (clothThickness(outerThickness) + clothThickness(innerThickness));

// the parts' positions to the body's bind space (the parts are in the body mesh's space when its world isn't identity)
function bindSpace(body) {
  const W = body.meshWorld;
  const same = (x, y, z, o) => { o[0] = x; o[1] = y; o[2] = z; return o; };
  if (!W) return { p: same, d: same, back: same };
  return {
    p: (x, y, z, o) => { o[0] = W[0] * x + W[4] * y + W[8] * z + W[12]; o[1] = W[1] * x + W[5] * y + W[9] * z + W[13]; o[2] = W[2] * x + W[6] * y + W[10] * z + W[14]; return o; },
    d: (x, y, z, o) => { o[0] = W[0] * x + W[4] * y + W[8] * z; o[1] = W[1] * x + W[5] * y + W[9] * z; o[2] = W[2] * x + W[6] * y + W[10] * z; return o; },
    // a normal in bind space as the parts keep theirs (./build.js packPart: by the world matrix's transpose)
    back: (x, y, z, o) => { o[0] = W[0] * x + W[1] * y + W[2] * z; o[1] = W[4] * x + W[5] * y + W[6] * z; o[2] = W[8] * x + W[9] * y + W[10] * z; return o; },
  };
}

// the body's bones as segments (bind space), for which way is out where the cloth hangs away from the skin
const BONE_LINKS = [['hips', 'spine'], ['spine', 'chest'], ['chest', 'upperChest'], ['upperChest', 'neck'], ['neck', 'head'],
  ...['left', 'right'].flatMap((s) => [[`${s}UpperLeg`, `${s}LowerLeg`], [`${s}LowerLeg`, `${s}Foot`], [`${s}Foot`, `${s}Toes`], ['hips', `${s}UpperLeg`],
    [`${s}Shoulder`, `${s}UpperArm`], [`${s}UpperArm`, `${s}LowerArm`], [`${s}LowerArm`, `${s}Hand`], ['upperChest', `${s}Shoulder`]])];
const bonesOf = new WeakMap();
function boneSegments(body) {
  let b = bonesOf.get(body);
  if (!b) { b = BONE_LINKS.filter(([a, c]) => body.joints[a] && body.joints[c]).map(([a, c]) => [body.joints[a], body.joints[c]]); bonesOf.set(body, b); }
  return b;
}
// from the nearest bone to p: the direction out (unnormalised), into o
function awayFromBones(segments, p, o) {
  let best = Infinity;
  for (const [a, b] of segments) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const L = ux * ux + uy * uy + uz * uz || 1;
    const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy + (p[2] - a[2]) * uz) / L));
    const dx = p[0] - (a[0] + ux * t), dy = p[1] - (a[1] + uy * t), dz = p[2] - (a[2] + uz * t);
    const d = dx * dx + dy * dy + dz * dz;
    if (d < best) { best = d; o[0] = dx; o[1] = dy; o[2] = dz; }
  }
  return o;
}

// each vertex normal of a set of parts, turned to point away from the body (flat x, y, z, in the parts' space): by the
// skin's normal where the skin is near, else away from the nearest bone
function outwardNormals(parts, skin, space, body) {
  const P = [0, 0, 0], D = [0, 0, 0], A = [0, 0, 0];
  const bones = boneSegments(body);
  return parts.map((part) => {
    const n = Float32Array.from(part.normal);
    for (let i = 0; i < part.count; i++) {
      const k = i * 3;
      space.p(part.position[k], part.position[k + 1], part.position[k + 2], P);
      const hit = nearest(skin, P, SKIN_SEARCH);
      const out = hit ? hit.n : awayFromBones(bones, P, A);
      space.d(n[k], n[k + 1], n[k + 2], D);
      if (D[0] * out[0] + D[1] * out[1] + D[2] * out[2] < 0) { n[k] = -n[k]; n[k + 1] = -n[k + 1]; n[k + 2] = -n[k + 2]; }
    }
    return n;
  });
}

// A gathered part (a frill, a petticoat: ./build.js hangStrip, `part.folds`) as the cloth over it meets it: every
// vertex out where its folds are furthest out, on the line from one fold's crest to the next. An outer garment's
// vertices are further apart than the folds, so cleared against the folds themselves it would let the crests between
// its vertices through. p: the part, n: its outward normals → [positions, normals]
function overFolds(p, n) {
  const { count, steps, turn } = p.folds, row = count * steps + 1, rows = p.count / row;
  if (!Number.isInteger(rows)) return [p.position, n];
  const P = p.position, pos = Float32Array.from(P), nrm = Float32Array.from(n);
  const crest = turn > 0 ? steps / 4 : (3 * steps) / 4, last = (row - 1) * 3;
  // round a whole hem its first and last columns are one place, and the crests go on round
  const closed = Math.abs(P[0] - P[last]) + Math.abs(P[1] - P[last + 1]) + Math.abs(P[2] - P[last + 2]) < 1e-6;
  for (let i = 0; i < rows; i++) for (let j = 0; j < row; j++) {
    const f = Math.floor((j - crest) / steps), t = (j - crest - f * steps) / steps;
    let a = crest + f * steps, b = a + steps;
    if (a < 0) { if (!closed) continue; a += row - 1; }
    if (b > row - 1) { if (!closed) continue; b -= row - 1; }
    const o = (i * row + j) * 3, A = (i * row + a) * 3, B = (i * row + b) * 3;
    for (let c = 0; c < 3; c++) { pos[o + c] = P[A + c] + (P[B + c] - P[A + c]) * t; nrm[o + c] = n[A + c] + (n[B + c] - n[A + c]) * t; }
  }
  return [pos, nrm];
}

// A part grown from the skin (`part.grown`; its `restNormal` is the skin's normal each vertex was grown along) has
// its outward normals turned, in place, to agree with the way it was grown. n: outwardNormals' for the part. By the
// nearest skin point, as outwardNormals has it, a boot's and a sock's normals at the toe can point back into the foot
// (the skin there turns round within a few millimetres): a boot vertex 20 mm outside the sock read as 19 mm inside it
// and was pushed in along its turned normal, a notch at the toe, with the bulge round it 21 mm out (FITTING.md §5.8
// rule 9).
function byGrowth(part, n, space) {
  const R = part.restNormal;
  if (!part.grown || !R) return;
  const o = [0, 0, 0];
  for (let i = 0; i < part.count; i++) {
    const k = i * 3;
    space.back(R[k], R[k + 1], R[k + 2], o);
    if (n[k] * o[0] + n[k + 1] * o[1] + n[k + 2] * o[2] < 0) { n[k] = -n[k]; n[k + 1] = -n[k + 1]; n[k + 2] = -n[k + 2]; }
  }
}

// one surface over every inner part, with outward normals, for nearest-point queries
function innerSurface(inner, skin, space, body, grown = false) {
  // but for a part worn out over whatever is over its garment (a hood, ./build.js hoodOf: `part.out`)
  const parts = inner.flatMap((g) => g.parts).filter((p) => !p.out);
  let nv = 0, nt = 0;
  for (const p of parts) { nv += p.count; nt += p.index.length; }
  const verts = new Float32Array(nv * 3), normals = new Float32Array(nv * 3), tris = new Int32Array(nt);
  const out = outwardNormals(parts, skin, space, body);
  if (grown) parts.forEach((p, k) => byGrowth(p, out[k], space));
  let v = 0, t = 0;
  parts.forEach((p, k) => {
    const [pos, nrm] = p.folds ? overFolds(p, out[k]) : [p.position, out[k]];
    verts.set(pos, v * 3);
    normals.set(nrm, v * 3);
    for (let i = 0; i < p.index.length; i++) tris[t + i] = p.index[i] + v;
    v += p.count; t += p.index.length;
  });
  return makeSurface(verts, tris, { normals, cell: 0.03 });
}

// The vertices of a part that are one place: a seam's two sides (a part's vertices are split where its UVs are), a
// sweep's first and last columns, a hat's point. → place: each vertex's first vertex at its position; smooth: its
// first there that has its normal too (a hard edge's two sides share the place and not the normal). Until builder 3
// each vertex was pushed and shaded on its own, and where a garment was pushed out over another a seam's sides came
// apart (by up to 6 mm) and took normals of their own (a line down the seam).
const SAME_NORMAL = 0.9999;
function sharedOf(part) {
  const pos = part.position, nrm = part.normal, at = new Map();
  const place = new Int32Array(part.count), smooth = new Int32Array(part.count);
  for (let i = 0; i < part.count; i++) {
    const k = i * 3, key = `${pos[k]},${pos[k + 1]},${pos[k + 2]}`;
    let there = at.get(key);
    if (!there) at.set(key, there = []);
    place[i] = there.length ? there[0] : i;
    smooth[i] = i;
    for (const j of there) {
      if (nrm[k] * nrm[j * 3] + nrm[k + 1] * nrm[j * 3 + 1] + nrm[k + 2] * nrm[j * 3 + 2] > SAME_NORMAL) { smooth[i] = smooth[j]; break; }
    }
    there.push(i);
  }
  return { place, smooth };
}

// each place's neighbours (by its first vertex; the lists of its other vertices are empty)
function neighboursOf(part, place) {
  const list = Array.from({ length: part.count }, () => new Set());
  const ix = part.index;
  for (let t = 0; t < ix.length; t += 3) {
    const a = place[ix[t]], b = place[ix[t + 1]], c = place[ix[t + 2]];
    list[a].add(b); list[a].add(c); list[b].add(a); list[b].add(c); list[c].add(a); list[c].add(b);
  }
  return list.map((s, i) => { s.delete(i); return Int32Array.from(s); });
}

// The moved part's normals, from its triangles. smooth: sharedOf's (vertices that are one place and had one normal
// take the faces round all of them).
function recomputeNormals(part, smooth) {
  const pos = part.position, ix = part.index, old = part.normal, n = new Float32Array(pos.length);
  // the pieces the triangles make, joined through `smooth`
  const piece = Int32Array.from({ length: part.count }, (_, i) => i);
  const find = (i) => { while (piece[i] !== i) { piece[i] = piece[piece[i]]; i = piece[i]; } return i; };
  for (let t = 0; t < ix.length; t += 3) {
    const i = smooth[ix[t]], j = smooth[ix[t + 1]], k = smooth[ix[t + 2]];
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    const ux = pos[c] - pos[b], uy = pos[c + 1] - pos[b + 1], uz = pos[c + 2] - pos[b + 2];
    const vx = pos[a] - pos[b], vy = pos[a + 1] - pos[b + 1], vz = pos[a + 2] - pos[b + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const v of [i * 3, j * 3, k * 3]) { n[v] += x; n[v + 1] += y; n[v + 2] += z; }
    piece[find(i)] = find(j); piece[find(j)] = find(k);
  }
  // Which side: a piece's triangles are wound one way, so its normals are all on the winding's side or all on the
  // other, and which is told by the normals it had, all of them together. (One by one, as it was until builder 3, a
  // normal at a cliff in the moved cloth is more than a right angle from where it was, and was turned over.)
  const side = new Float64Array(part.count);
  for (let i = 0; i < part.count; i++) {
    if (smooth[i] !== i) continue;
    const k = i * 3;
    side[find(i)] += n[k] * old[k] + n[k + 1] * old[k + 1] + n[k + 2] * old[k + 2];
  }
  const out = new Float32Array(pos.length);
  for (let i = 0; i < part.count; i++) {
    const k = i * 3, v = smooth[i] * 3, l = hypot(n[v], n[v + 1], n[v + 2]);
    if (!l) { out[k] = old[k]; out[k + 1] = old[k + 1]; out[k + 2] = old[k + 2]; continue; }
    const s = (side[find(smooth[i])] < 0 ? -1 : 1) / l;
    out[k] = n[v] * s; out[k + 1] = n[v + 1] * s; out[k + 2] = n[v + 2] * s;
  }
  part.normal.set(out);
}

// Which sides of a surface's triangles are its open edge (used by one triangle): 3 flags a triangle, the side from
// its corner k to the next.
function openSides(surface) {
  const t = surface.tris, uses = new Map(), key = (a, b) => (a < b ? a * 4194304 + b : b * 4194304 + a);
  for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) { const e = key(t[i + k], t[i + (k + 1) % 3]); uses.set(e, (uses.get(e) || 0) + 1); }
  const open = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) if (uses.get(key(t[i + k], t[i + (k + 1) % 3])) === 1) open[i + k] = 1;
  return open;
}
// Does vertex v end an open side of the surface (openSides)? Kept with the flags, worked out once.
const openEnds = new WeakMap();
function openEnd(surface, open, v) {
  let ends = openEnds.get(open);
  if (!ends) {
    ends = new Uint8Array(surface.verts.length / 3);
    const t = surface.tris;
    for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) if (open[i + k]) { ends[t[i + k]] = 1; ends[t[i + (k + 1) % 3]] = 1; }
    openEnds.set(open, ends);
  }
  return ends[v] === 1;
}
// Is p past the cloth's edge: the nearest point of the cloth to it (hit) on the cloth's open edge, and p off to the
// side of it (more than 2 mm along the cloth)? Such cloth is beside the vertex, not under it.
function pastEdge(surface, open, hit, p) {
  const t = hit.tri * 3, V = surface.verts, q = hit.q;
  let on = false;
  for (let k = 0; k < 3 && !on; k++) {
    if (!open[t + k]) continue;
    const a = surface.tris[t + k] * 3, b = surface.tris[t + (k + 1) % 3] * 3;
    const ex = V[b] - V[a], ey = V[b + 1] - V[a + 1], ez = V[b + 2] - V[a + 2], l2 = ex * ex + ey * ey + ez * ez || 1;
    const u = Math.min(1, Math.max(0, ((q[0] - V[a]) * ex + (q[1] - V[a + 1]) * ey + (q[2] - V[a + 2]) * ez) / l2));
    on = hypot(q[0] - V[a] - u * ex, q[1] - V[a + 1] - u * ey, q[2] - V[a + 2] - u * ez) < 3e-4;
  }
  // (or at a corner of it that ends an open side: a triangle that touches the edge only at a corner, none of its own
  // sides open. A leggings vertex 47 mm above a thick knee sock's rim found its nearest point there and read as 10.6 mm
  // inside the sock along the rim's leaning normal: pushed out 17.5 mm. FITTING.md §5.8 rule 9)
  for (let k = 0; k < 3 && !on; k++) {
    if (!open[t + k] && !open[t + (k + 2) % 3] && !openEnd(surface, open, surface.tris[t + k])) continue;
    const a = surface.tris[t + k] * 3;
    on = hypot(q[0] - V[a], q[1] - V[a + 1], q[2] - V[a + 2]) < 3e-4;
  }
  if (!on) return false;
  const ox = p[0] - q[0], oy = p[1] - q[1], oz = p[2] - q[2], d = ox * hit.n[0] + oy * hit.n[1] + oz * hit.n[2];
  return Math.sqrt(Math.max(0, ox * ox + oy * oy + oz * oz - d * d)) > 0.002;
}

// Each place's distance from the part's open edge (the sides of its triangles that one triangle uses), along the
// cloth's own edges, as far as `reach`: Infinity past it. near: neighboursOf's.
function fromOpenEdge(part, place, near, reach) {
  const ix = part.index, uses = new Map(), key = (a, b) => (a < b ? a * 4194304 + b : b * 4194304 + a);
  for (let t = 0; t < ix.length; t += 3) for (let c = 0; c < 3; c++) {
    const a = place[ix[t + c]], b = place[ix[t + (c + 1) % 3]];
    if (a !== b) { const e = key(a, b); uses.set(e, (uses.get(e) || 0) + 1); }
  }
  const d = new Float32Array(part.count).fill(Infinity), P = part.position;
  let front = [];
  for (const [e, c] of uses) if (c === 1) for (const i of [Math.floor(e / 4194304), e % 4194304]) if (d[i]) { d[i] = 0; front.push(i); }
  while (front.length) {
    const next = new Set();
    for (const i of front) for (const j of near[i]) {
      const l = d[i] + hypot(P[j * 3] - P[i * 3], P[j * 3 + 1] - P[i * 3 + 1], P[j * 3 + 2] - P[i * 3 + 2]);
      if (l < d[j] && l < reach) { d[j] = l; next.add(j); }
    }
    front = [...next];
  }
  return d;
}

// The way a grown part is pushed near its open edges, into `n` (its outward normals, one to a place): the way it was
// grown from the skin (part.restNormal) at the edge, its own normal EDGE_REACH in from it and a blend of the two
// between, then evened out with the neighbours'.
function turnEdges(part, n, place, near, space) {
  const dist = fromOpenEdge(part, place, near, EDGE_REACH), R = part.restNormal, o = [0, 0, 0], zone = [];
  for (let i = 0; i < part.count; i++) {
    if (place[i] !== i || dist[i] >= EDGE_REACH) continue;
    zone.push(i);
    const k = i * 3, t = dist[i] / EDGE_REACH, w = t * t * (3 - 2 * t);
    space.back(R[k], R[k + 1], R[k + 2], o);
    const r = hypot(o[0], o[1], o[2]) || 1;
    const x = o[0] / r + (n[k] - o[0] / r) * w, y = o[1] / r + (n[k + 1] - o[1] / r) * w, z = o[2] / r + (n[k + 2] - o[2] / r) * w, l = hypot(x, y, z);
    if (l > 1e-6) { n[k] = x / l; n[k + 1] = y / l; n[k + 2] = z / l; }
  }
  const next = new Float32Array(zone.length * 3);
  for (let pass = 0; pass < EDGE_CALM; pass++) {
    zone.forEach((i, q) => {
      let x = n[i * 3], y = n[i * 3 + 1], z = n[i * 3 + 2];
      for (const j of near[i]) { x += n[j * 3]; y += n[j * 3 + 1]; z += n[j * 3 + 2]; }
      const l = hypot(x, y, z);
      if (l > 1e-6) { next[q * 3] = x / l; next[q * 3 + 1] = y / l; next[q * 3 + 2] = z / l; } else { next[q * 3] = n[i * 3]; next[q * 3 + 1] = n[i * 3 + 1]; next[q * 3 + 2] = n[i * 3 + 2]; }
    });
    zone.forEach((i, q) => { n[i * 3] = next[q * 3]; n[i * 3 + 1] = next[q * 3 + 1]; n[i * 3 + 2] = next[q * 3 + 2]; });
  }
  for (let i = 0; i < part.count; i++) if (place[i] !== i) { const f = place[i] * 3, j = i * 3; n[j] = n[f]; n[j + 1] = n[f + 1]; n[j + 2] = n[f + 2]; }
}

/**
 * Move `parts` (a garment's, as makeGarment builds them) out past the inner garments' cloth, in place.
 * inner: [{ parts, cloth }] (makeGarment's results; cloth is the inner cloth's thickness value), thickness: the outer
 * cloth's thickness value, skin: the body's surface (makeSurface over body.pos). → { moved (vertices pushed), most
 * (the largest push, metres) }
 * under: count only the cloth a vertex is over, not cloth whose edge is beside it. A garment that covers what it is
 * worn over is cleared without it (as every garment was until the bands: a jacket's vertex near a shirt's hem is
 * over the shirt a little further up); a band is narrower than the gaps it is worn in, and with every cloth within
 * 6 cm counted a shirt's neckline 38 mm below a choker pushed 23 of its 110 vertices out, by up to 32 mm.
 * A part grown from the skin (`part.grown`) is pushed, near its open edges, the way it was grown (turnEdges); a band
 * (`under`) is not: it comes with its normals set square to what it goes round.
 * edges: for each inner garment, true where a vertex whose nearest point of it is on its open edge and to the side
 * of it (pastEdge) is pushed only as far as it is near that edge point, not along the edge's normal (FITTING.md §5.8
 * rule 9: between footwear, socks and a leg garment; not a top's hem under trousers, whose push is meant).
 * grown: for each inner garment, true where its parts grown from the skin, and the garment being cleared, take their
 * outward normals from the way they were grown (byGrowth), not from the nearest skin point (FITTING.md §5.8 rule 9:
 * footwear over socks or a leg garment). A boot's top edge leans its normal down, and a trouser vertex 44 to
 * 54 mm above it read as inside the boot: pushed out by 26 to 31 mm, a lump at the back of the calf.
 */
export function clearInner(body, parts, inner, thickness, skin, { under = false, edges = null, grown = null } = {}) {
  const keep = inner.map((g) => !!g?.parts?.length), layers = inner.filter((g, k) => keep[k]), edgeOf = edges ? edges.filter((e, k) => keep[k]) : null;
  const grownOf = grown ? grown.filter((e, k) => keep[k]) : null;
  if (!layers.length || !parts.length) return { moved: 0, most: 0 };
  const space = bindSpace(body);
  // each inner garment its own surface: with one surface over all of them the nearest cloth can be a deeper layer
  // while a looser one sits outside it
  const surfaces = layers.map((g, k) => { const surface = innerSurface([g], skin, space, body, !!grownOf?.[k]); return { surface, gap: layerGap(thickness, g.cloth ?? 0.3), open: under || edgeOf?.[k] ? openSides(surface) : null }; });
  const normals = outwardNormals(parts, skin, space, body);
  if (grownOf?.some(Boolean)) parts.forEach((p, k) => byGrowth(p, normals[k], space));
  let moved = 0, most = 0;
  parts.forEach((part, k) => {
    const n = normals[k], pos = part.position;
    const { place, smooth } = sharedOf(part);
    // vertices that are one place are pushed as one: the same way (their outward normals together), and as far
    const count = new Uint16Array(part.count), sum = new Float32Array(n.length);
    for (let i = 0; i < part.count; i++) {
      const f = place[i] * 3, j = i * 3;
      count[place[i]]++;
      sum[f] += n[j]; sum[f + 1] += n[j + 1]; sum[f + 2] += n[j + 2];
    }
    for (let i = 0; i < part.count; i++) {
      const f = place[i] * 3, j = i * 3;
      if (count[place[i]] < 2) continue;
      if (f === j) {
        // (normals that cancel leave the first vertex's)
        const l = hypot(sum[j], sum[j + 1], sum[j + 2]);
        if (l > 1e-6) { n[j] = sum[j] / l; n[j + 1] = sum[j + 1] / l; n[j + 2] = sum[j + 2] / l; }
      } else { n[j] = n[f]; n[j + 1] = n[f + 1]; n[j + 2] = n[f + 2]; }
    }
    const near = neighboursOf(part, place);
    if (part.grown && !under) turnEdges(part, n, place, near, space);
    const need = new Float32Array(part.count);
    const P = [0, 0, 0];
    for (let i = 0; i < part.count; i++) {
      const j = i * 3;
      if (place[i] !== i) { need[i] = need[place[i]]; continue; }
      P[0] = pos[j]; P[1] = pos[j + 1]; P[2] = pos[j + 2];
      for (const { surface, gap, open } of surfaces) {
        const hit = nearest(surface, P, SEARCH);
        if (!hit) continue;
        const past = open && pastEdge(surface, open, hit, P);
        if (past && under) continue;
        const facing = hit.n[0] * n[j] + hit.n[1] * n[j + 1] + hit.n[2] * n[j + 2];
        if (facing < FACING) continue; // inner cloth facing another way (an underarm, a hem's far side)
        const d = past ? hypot(P[0] - hit.q[0], P[1] - hit.q[1], P[2] - hit.q[2]) : (P[0] - hit.q[0]) * hit.n[0] + (P[1] - hit.q[1]) * hit.n[1] + (P[2] - hit.q[2]) * hit.n[2];
        if (d < gap) need[i] = Math.max(need[i], (gap - d) / Math.max(facing, 0.5));
      }
    }
    // spread the push to the neighbours, falling off, so the cloth bulges over what is under it
    let push = Float32Array.from(need);
    for (let pass = 0; pass < SPREAD; pass++) {
      const next = Float32Array.from(push);
      for (let i = 0; i < part.count; i++) {
        if (place[i] !== i) continue;
        let m = need[i];
        for (const j of near[i]) m = Math.max(m, push[j] * FALLOFF);
        next[i] = m;
      }
      push = next;
    }
    for (let i = 0; i < part.count; i++) if (place[i] !== i) push[i] = push[place[i]];
    let any = false;
    for (let i = 0; i < part.count; i++) {
      if (!push[i]) continue;
      const j = i * 3;
      pos[j] += n[j] * push[i]; pos[j + 1] += n[j + 1] * push[i]; pos[j + 2] += n[j + 2] * push[i];
      if (need[i]) moved++;
      most = Math.max(most, push[i]);
      any = true;
    }
    if (any) recomputeNormals(part, smooth);
  });
  return { moved, most };
}
