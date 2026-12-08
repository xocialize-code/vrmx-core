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
import { makeSurface, nearest } from '../fit/geom.js';

const SEARCH = 0.06; // how far from an outer vertex inner cloth is looked for (metres)
const SKIN_SEARCH = 0.05; // how far the nearest skin point is looked for, for which way is out; farther cloth goes by the bones
const SPREAD = 6; // passes spreading the push to the neighbours
const FALLOFF = 0.82; // how much of a neighbour's push a vertex takes on each pass
const FACING = 0.2; // an inner point counts only where its cloth faces the way the outer vertex does

/** The cloth's thickness in metres for a thickness value (0–1), as the shell builder takes it. */
export const clothThickness = (thickness) => 0.0015 + thickness * 0.008;

/** The gap kept between an outer cloth and the inner one: half of each cloth's thickness, and 2 mm more. */
export const layerGap = (outerThickness, innerThickness) => 0.002 + 0.5 * (clothThickness(outerThickness) + clothThickness(innerThickness));

// the parts' positions to the body's bind space (the parts are in the body mesh's space when its world isn't identity)
function bindSpace(body) {
  const W = body.meshWorld;
  if (!W) return { p: (x, y, z, o) => { o[0] = x; o[1] = y; o[2] = z; return o; }, d: (x, y, z, o) => { o[0] = x; o[1] = y; o[2] = z; return o; } };
  return {
    p: (x, y, z, o) => { o[0] = W[0] * x + W[4] * y + W[8] * z + W[12]; o[1] = W[1] * x + W[5] * y + W[9] * z + W[13]; o[2] = W[2] * x + W[6] * y + W[10] * z + W[14]; return o; },
    d: (x, y, z, o) => { o[0] = W[0] * x + W[4] * y + W[8] * z; o[1] = W[1] * x + W[5] * y + W[9] * z; o[2] = W[2] * x + W[6] * y + W[10] * z; return o; },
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

// one surface over every inner part, with outward normals, for nearest-point queries
function innerSurface(inner, skin, space, body) {
  // but for a part worn out over whatever is over its garment (a hood, ./build.js hoodOf: `part.out`)
  const parts = inner.flatMap((g) => g.parts).filter((p) => !p.out);
  let nv = 0, nt = 0;
  for (const p of parts) { nv += p.count; nt += p.index.length; }
  const verts = new Float32Array(nv * 3), normals = new Float32Array(nv * 3), tris = new Int32Array(nt);
  const out = outwardNormals(parts, skin, space, body);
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

function neighboursOf(part) {
  const list = Array.from({ length: part.count }, () => new Set());
  const ix = part.index;
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t], b = ix[t + 1], c = ix[t + 2];
    list[a].add(b); list[a].add(c); list[b].add(a); list[b].add(c); list[c].add(a); list[c].add(b);
  }
  return list.map((s) => Int32Array.from(s));
}

function recomputeNormals(part) {
  const pos = part.position, ix = part.index, n = new Float32Array(pos.length);
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    const ux = pos[c] - pos[b], uy = pos[c + 1] - pos[b + 1], uz = pos[c + 2] - pos[b + 2];
    const vx = pos[a] - pos[b], vy = pos[a + 1] - pos[b + 1], vz = pos[a + 2] - pos[b + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [a, b, c]) { n[i] += x; n[i + 1] += y; n[i + 2] += z; }
  }
  // keep each normal on the side the part had it (the swept parts and the shell face their own ways)
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]);
    if (!l) { n[i] = part.normal[i]; n[i + 1] = part.normal[i + 1]; n[i + 2] = part.normal[i + 2]; continue; }
    let s = 1 / l;
    if (n[i] * part.normal[i] + n[i + 1] * part.normal[i + 1] + n[i + 2] * part.normal[i + 2] < 0) s = -s;
    n[i] *= s; n[i + 1] *= s; n[i + 2] *= s;
  }
  part.normal.set(n);
}

/**
 * Move `parts` (a garment's, as makeGarment builds them) out past the inner garments' cloth, in place.
 * inner: [{ parts, cloth }] (makeGarment's results; cloth is the inner cloth's thickness value), thickness: the outer
 * cloth's thickness value, skin: the body's surface (makeSurface over body.pos). → { moved (vertices pushed), most
 * (the largest push, metres) }
 */
export function clearInner(body, parts, inner, thickness, skin) {
  const layers = inner.filter((g) => g?.parts?.length);
  if (!layers.length || !parts.length) return { moved: 0, most: 0 };
  const space = bindSpace(body);
  // each inner garment its own surface: with one surface over all of them the nearest cloth can be a deeper layer
  // while a looser one sits outside it
  const surfaces = layers.map((g) => ({ surface: innerSurface([g], skin, space, body), gap: layerGap(thickness, g.cloth ?? 0.3) }));
  const normals = outwardNormals(parts, skin, space, body);
  let moved = 0, most = 0;
  parts.forEach((part, k) => {
    const n = normals[k], pos = part.position;
    const need = new Float32Array(part.count);
    const P = [0, 0, 0];
    for (let i = 0; i < part.count; i++) {
      const j = i * 3;
      P[0] = pos[j]; P[1] = pos[j + 1]; P[2] = pos[j + 2];
      for (const { surface, gap } of surfaces) {
        const hit = nearest(surface, P, SEARCH);
        if (!hit) continue;
        const facing = hit.n[0] * n[j] + hit.n[1] * n[j + 1] + hit.n[2] * n[j + 2];
        if (facing < FACING) continue; // inner cloth facing another way (an underarm, a hem's far side)
        const d = (P[0] - hit.q[0]) * hit.n[0] + (P[1] - hit.q[1]) * hit.n[1] + (P[2] - hit.q[2]) * hit.n[2];
        if (d < gap) need[i] = Math.max(need[i], (gap - d) / Math.max(facing, 0.5));
      }
    }
    // spread the push to the neighbours, falling off, so the cloth bulges over what is under it
    const near = neighboursOf(part);
    let push = Float32Array.from(need);
    for (let pass = 0; pass < SPREAD; pass++) {
      const next = Float32Array.from(push);
      for (let i = 0; i < part.count; i++) {
        let m = need[i];
        for (const j of near[i]) m = Math.max(m, push[j] * FALLOFF);
        next[i] = m;
      }
      push = next;
    }
    let any = false;
    for (let i = 0; i < part.count; i++) {
      if (!push[i]) continue;
      const j = i * 3;
      pos[j] += n[j] * push[i]; pos[j + 1] += n[j + 1] * push[i]; pos[j + 2] += n[j + 2] * push[i];
      if (need[i]) moved++;
      most = Math.max(most, push[i]);
      any = true;
    }
    if (any) recomputeNormals(part);
  });
  return { moved, most };
}
