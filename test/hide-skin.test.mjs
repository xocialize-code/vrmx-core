// Skin hidden under worn items (VRMXA §5.2, D37; VRMXW §7 fit.hideSkin; closet/hide.js): avatar.vrm's skin texels
// under a worn garment get alpha 0, never under see-through, lacy or forbidding cloth, under cloth that swings only far
// above its hem, kept back 1.5 cm from every opening (but for skin that has come out through the cloth), recorded on each changed skin material as extras.vrmxaHidden { by, of }.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readItem, writeItem, parseGlb, buildGlb, readBundle, writeBundle, checkBundle } from '../src/index.js';
import { bufferViewBytes } from '../src/glb.js';
import { addItem, putOn, drawAvatar, redrawAvatar } from '../src/closet/index.js';
import { HIDE, coverage, garmentsOf, hideSkin, skinOf, skinOutside, positionMap, shouldersOf } from '../src/closet/hide.js';
import { createBundle } from '../src/vrmxa.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { decodePng } from '../src/edit/png.js';
import { specVrm, noSpec, fixture, codes, same } from './helpers.mjs';

const SPEC = noSpec ? null : specVrm();
const TOP = fixture('items/fitted-top.vrmxw');
const DRESS = fixture('items/fitted-dress.vrmxw');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const lo = (a) => a.reduce((m, v) => Math.min(m, v), Infinity), hi = (a) => a.reduce((m, v) => Math.max(m, v), -Infinity);
const BODY = /(^|_)Body_\d+_SKIN/i, FACE = /(^|_)Face_\d+_SKIN/i;

async function wearing(items, edits = null) {
  const b = createBundle({ avatar: SPEC });
  const ids = [];
  for (const bytes of items) { const { id } = await addItem(b, bytes); await putOn(b, id); ids.push(id); }
  if (edits) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
  return { b, ids };
}
const imageBy = (rep, re, json) => rep.images.find((im) => im.materials.some((mi) => re.test(json.materials[mi].name)));
async function item(bytes, change) {
  const it = await readItem(bytes);
  change(it.manifest);
  return writeItem(it);
}

// the points of the body whose texels the hiding turned transparent: the skin of `off` (drawn without hiding)
// compared with `on`'s, texel by texel → [y of each hidden texel's point]
function hiddenPoints(off, on, re) {
  const A = parseGlb(off), B = parseGlb(on);
  const { skins } = skinOf(A.json, A.bin);
  const out = [];
  for (const s of skins) {
    if (!s.materials.some((mi) => re.test(A.json.materials[mi].name))) continue;
    const mi = s.materials[0];
    const pic = (g) => decodePng(bufferViewBytes(g.json, g.bin, g.json.images[g.json.textures[g.json.materials[mi].pbrMetallicRoughness.baseColorTexture.index].source].bufferView));
    const a = pic(A), b = pic(B);
    const M = positionMap(s.parts, a.width, a.height);
    for (let k = 0; k < a.width * a.height; k++) if (M.inside[k] === 1 && a.data[k * 4 + 3] > 0 && b.data[k * 4 + 3] === 0) out.push(M.pos[k * 3 + 1]);
  }
  return out;
}

test('the fixture top at Bust +1 hides what the trial measured, and along its seams: 25.5 % of the body skin, none of the face (D37)', { skip: noSpec }, async (t) => {
  const { b, ids } = await wearing([TOP], { 'body.bustSize': 1 });
  const off = await drawAvatar(b, { spec: SPEC, hideSkin: false });
  const r = await drawAvatar(b, { spec: SPEC });
  const { json } = parseGlb(r.bytes);
  const body = imageBy(r.hidden, BODY, json), face = imageBy(r.hidden, FACE, json);
  t.diagnostic(`body ${body.hidden} texels (${body.share} %), ${Math.round(r.hidden.ms.total)} ms (${Object.entries(r.hidden.ms).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')}); file ${off.bytes.length} → ${r.bytes.length} bytes`);
  // 23.9 in the trial, and until 2027-01-01: the points along its seams are a little apart, and each seam counted as two open edges. 24.8 while cloth within a
  // millimetre of an edge passed for the edge's own: the seams down her back and round the armholes still did
  assert.ok(Math.abs(body.share - 25.52) < 0.3, `body ${body.share} %`);
  assert.equal(face.hidden, 0);
  assert.equal(r.hidden.shared, 0, 'Spec\'s skin UVs show each texel one place of the body');
  assert.deepEqual(r.hidden.by, { [ids[0]]: body.hidden });
  // the record, on the body skin only; the skin still MASK, its picture the same size
  const of = sha(b.entries.get('closet/closet.json'));
  for (const [i, m] of json.materials.entries()) {
    if (BODY.test(m.name)) {
      assert.deepEqual(m.extras.vrmxaHidden, { by: [ids[0]], of });
      assert.equal(m.alphaMode, 'MASK');
      void i;
    } else assert.equal(m.extras?.vrmxaHidden, undefined, `${m.name} is not marked`);
  }
  // the picture replaced where it was, not appended: the file hardly grows
  assert.ok(Math.abs(r.bytes.length - off.bytes.length) < 64 * 1024, `${off.bytes.length} → ${r.bytes.length}`);
  // nothing hidden below the top's hem (0.9 m) or past its 1.5 cm inset
  const ys = hiddenPoints(off.bytes, r.bytes, BODY);
  assert.equal(ys.length, body.hidden);
  assert.ok(lo(ys) > 0.9 + 0.012, `lowest hidden point ${lo(ys).toFixed(3)} m`);
});

test('drawn twice, the same bytes; with nothing worn, nothing changes', { skip: noSpec }, async () => {
  const { b } = await wearing([TOP]);
  const r1 = await drawAvatar(b, { spec: SPEC }), r2 = await drawAvatar(b, { spec: SPEC });
  assert.ok(same(r1.bytes, r2.bytes));
  const bare = createBundle({ avatar: SPEC });
  const a = await drawAvatar(bare, { spec: SPEC }), c = await drawAvatar(bare, { spec: SPEC, hideSkin: false });
  assert.equal(a.hidden, null);
  assert.ok(same(a.bytes, c.bytes));
});

test('the record\'s closet hash is the saved closet.json\'s, and the character checks clean (§5.2)', { skip: noSpec }, async () => {
  const { b } = await wearing([TOP]);
  await redrawAvatar(b, { spec: SPEC });
  const bytes = await writeBundle(b);
  assert.deepEqual(codes(await checkBundle(bytes)), []);
  const back = await readBundle(bytes);
  const { json } = parseGlb(back.entries.get(back.manifest.avatar.file || 'avatar.vrm'));
  const rec = json.materials.find((m) => BODY.test(m.name)).extras.vrmxaHidden;
  assert.equal(rec.of, back.manifest.avatar.of.closet);
});

test('see-through cloth and an item that forbids it hide nothing (fit.hideSkin: false, VRMXW §7)', { skip: noSpec }, async () => {
  const { b, ids } = await wearing([TOP]);
  const off = await drawAvatar(b, { spec: SPEC, hideSkin: false });
  const on = await drawAvatar(b, { spec: SPEC });
  const mats = on.hidden.items[0].materials;
  assert.ok(mats.length >= 1);
  // the same file with the top's materials made BLEND
  const g = parseGlb(off.bytes);
  for (const mi of mats) g.json.materials[mi].alphaMode = 'BLEND';
  const blend = hideSkin(buildGlb(g.json, g.bin), [{ id: ids[0], materials: mats }], { of: 'a'.repeat(64) });
  assert.ok(blend.report.why.seeThrough > 100000);
  assert.ok(blend.report.images.every((im) => im.hidden === 0));
  // forbidden by the item: through the manifest, as the closet reads it
  const { b: b2 } = await wearing([await item(TOP, (m) => { m.fit = { ...(m.fit || {}), hideSkin: false }; })]);
  const r = await drawAvatar(b2, { spec: SPEC });
  assert.ok(r.hidden.why.forbidden > 100000);
  assert.ok(r.hidden.images.every((im) => im.hidden === 0));
  assert.ok(same(r.bytes, (await drawAvatar(b2, { spec: SPEC, hideSkin: false })).bytes), 'nothing hidden, nothing rewritten');
});

test('a dress: the bodice hides, the skirt on its spring chains only far above its hem (a skirt that flies up shows the thighs)', { skip: noSpec }, async (t) => {
  const { b, ids } = await wearing([DRESS]);
  const off = await drawAvatar(b, { spec: SPEC, hideSkin: false });
  const r = await drawAvatar(b, { spec: SPEC });
  const { json } = parseGlb(r.bytes);
  const body = imageBy(r.hidden, BODY, json);
  t.diagnostic(`body ${body.share} %, refused ${JSON.stringify(r.hidden.why)}, ${Math.round(r.hidden.ms.total)} ms`);
  assert.ok(body.share > 10 && body.share < 25, `${body.share} %`);
  assert.deepEqual(r.hidden.by, { [ids[0]]: body.hidden });
  assert.ok(r.hidden.why.underLoose > 1000, 'and the hips under it count as covered');
  // under the skirt too, but nothing within `deep` of its hem
  const g = garmentsOf(json, parseGlb(r.bytes).bin, [{ id: 'dress', materials: json.materials.map((m, i) => i).filter((i) => !/SKIN|FACE|EYE|HAIR/i.test(json.materials[i].name)) }]).filter((x) => x.loose?.includes(1));
  const hem = Math.min(...g.map((x) => { let y = Infinity; for (let i = 1; i < x.pos.length; i += 3) y = Math.min(y, x.pos[i]); return y; }));
  const ys = hiddenPoints(off.bytes, r.bytes, BODY);
  t.diagnostic(`hem at ${hem.toFixed(3)} m, lowest hidden point ${lo(ys).toFixed(3)} m`);
  assert.ok(lo(ys) > hem + HIDE.deep - 0.02 && lo(ys) < 0.88, `lowest hidden point ${lo(ys).toFixed(3)} m, hem ${hem.toFixed(3)} m`);
  // as it was, with nothing hidden under loose cloth: the bodice alone, down to 0.88 m
  const old = hideSkin(off.bytes, [{ id: ids[0], materials: g.map((x) => x.material) }], { deep: Infinity });
  assert.ok(lo(hiddenPoints(off.bytes, old.bytes, BODY)) > 0.88);
  assert.ok(parseGlb(old.bytes) && hideSkin(off.bytes, [{ id: ids[0], materials: g.map((x) => x.material) }], { deep: Infinity }).report.why.loose > 1000, 'rays met the skirt and were refused');
});

test('lace hides nothing: the lace dress\'s yoke (above 1.15 m) keeps its skin', { skip: noSpec }, async (t) => {
  const { dressSample } = await import('../scripts/lib/fitted.mjs');
  const plain = await wearing([DRESS]);
  const lace = await wearing([await dressSample(SPEC, { lace: true })]);
  const off = await drawAvatar(lace.b, { spec: SPEC, hideSkin: false });
  const rp = await drawAvatar(plain.b, { spec: SPEC }), rl = await drawAvatar(lace.b, { spec: SPEC });
  const hp = imageBy(rp.hidden, BODY, parseGlb(rp.bytes).json).hidden, hl = imageBy(rl.hidden, BODY, parseGlb(rl.bytes).json).hidden;
  t.diagnostic(`plain ${hp} texels, lace ${hl}; lace refusals ${rl.hidden.why.lace}`);
  assert.ok(rl.hidden.why.lace > 10000);
  assert.ok(hl < hp * 0.85, `${hl} of ${hp}`);
  const ys = hiddenPoints(off.bytes, rl.bytes, BODY);
  assert.ok(hi(ys) < 1.15, `highest hidden point under lace ${hi(ys).toFixed(3)} m`);
  assert.ok(hi(hiddenPoints((await drawAvatar(plain.b, { spec: SPEC, hideSkin: false })).bytes, rp.bytes, BODY)) > 1.17, 'without the lace the yoke hides');
});

test('skin and cloth are compared in one space: an edited, taller body raised by shoes hides about as much', { skip: noSpec }, async (t) => {
  const { shoeSample } = await import('../scripts/lib/fitted.mjs');
  const shoes = await shoeSample(SPEC, { id: '6d1f2b9a-0c3e-4a57-8b21-5f0e9c7d4a13', lift: 0.03 });
  const plain = await wearing([DRESS, shoes]);
  const edited = await wearing([DRESS, shoes], { 'body.height': 1, 'body.bustSize': 1 });
  const rp = await drawAvatar(plain.b, { spec: SPEC }), re = await drawAvatar(edited.b, { spec: SPEC });
  assert.ok(re.lift > 0.02, `lift ${re.lift}`);
  const hp = imageBy(rp.hidden, BODY, parseGlb(rp.bytes).json), he = imageBy(re.hidden, BODY, parseGlb(re.bytes).json);
  t.diagnostic(`plain ${hp.share} %, edited and raised ${he.share} %; by ${JSON.stringify(re.hidden.by)}`);
  assert.ok(Math.abs(he.share - hp.share) < 3, `${hp.share} % → ${he.share} %`);
  assert.equal(Object.keys(re.hidden.by).length, 2, 'the dress and the shoes both hide');
});

test('positions are read at the file\'s rest pose: cloth moved in its own space, its bind matrices moved back, hides the same', { skip: noSpec }, async () => {
  const { b, ids } = await wearing([DRESS]);
  const off = await drawAvatar(b, { spec: SPEC, hideSkin: false });
  const on = await drawAvatar(b, { spec: SPEC });
  const g = parseGlb(off.bytes);
  const bin = g.bin.slice();
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const mats = new Set(on.hidden.items[0].materials);
  const D = 0.1, skins = new Set(), done = new Set();
  g.json.nodes.forEach((node) => {
    if (node.mesh == null) return;
    for (const p of g.json.meshes[node.mesh].primitives) {
      if (!mats.has(p.material)) continue;
      skins.add(node.skin);
      const a = g.json.accessors[p.attributes.POSITION];
      if (done.has(p.attributes.POSITION)) continue;
      done.add(p.attributes.POSITION);
      const v = g.json.bufferViews[a.bufferView], stride = v.byteStride || 12, at = (v.byteOffset || 0) + (a.byteOffset || 0);
      for (let i = 0; i < a.count; i++) dv.setFloat32(at + i * stride, dv.getFloat32(at + i * stride, true) + D, true);
      if (a.min) { a.min[0] += D; a.max[0] += D; }
    }
  });
  // IBM' = IBM · T(−D): world · IBM' · (p + D) = world · IBM · p
  for (const s of skins) {
    const a = g.json.accessors[g.json.skins[s].inverseBindMatrices], v = g.json.bufferViews[a.bufferView], at = (v.byteOffset || 0) + (a.byteOffset || 0);
    for (let j = 0; j < a.count; j++) {
      const o = at + j * 64, m = (i) => dv.getFloat32(o + i * 4, true);
      for (let r = 0; r < 3; r++) dv.setFloat32(o + (12 + r) * 4, m(12 + r) - D * m(r), true);
    }
  }
  const moved = buildGlb(g.json, bin);
  const r = hideSkin(moved, [{ id: ids[0], materials: [...mats] }], { of: 'a'.repeat(64) });
  const share = (rep, json) => imageBy(rep, BODY, json).share;
  assert.ok(Math.abs(share(r.report, g.json) - share(on.hidden, parseGlb(on.bytes).json)) < 0.05, `${share(on.hidden, parseGlb(on.bytes).json)} % → ${share(r.report, g.json)} %`);
});

test('skin that has come out through cloth is left out up to the very edge, right beside a neckline too (2026-12-26)', { skip: noSpec }, async (t) => {
  // the fixture top with a dent beside its neckline: the cloth there lies 3 mm under the skin
  const { b, ids } = await wearing([TOP]);
  const off = await drawAvatar(b, { spec: SPEC, hideSkin: false }), { json, bin } = parseGlb(off.bytes);
  const mats = json.materials.map((m, i) => i).filter((i) => !/SKIN|FACE|EYE|HAIR/i.test(json.materials[i].name)), items = [{ id: ids[0], materials: mats }];
  const [g] = garmentsOf(json, bin, items), { skins } = skinOf(json, bin), top = Math.max(...Array.from({ length: g.pos.length / 3 }, (_, i) => (g.pos[i * 3 + 2] > 0 ? g.pos[i * 3 + 1] : 0)));
  // the point of its front that lies 1 cm under the neckline's lowest place, and what is within 8 mm of it
  const front = Array.from({ length: g.pos.length / 3 }, (_, i) => i).filter((i) => g.pos[i * 3 + 2] > 0.03 && Math.abs(g.pos[i * 3]) < 0.01).sort((a, c) => g.pos[c * 3 + 1] - g.pos[a * 3 + 1]);
  const mid = front.find((i) => g.pos[i * 3 + 1] < g.pos[front[0] * 3 + 1] - 0.008), P = [0, 1, 2].map((c) => g.pos[mid * 3 + c]);
  const dents = [];
  json.nodes.forEach((n) => { if (n.mesh != null) for (const p of json.meshes[n.mesh].primitives) if (mats.includes(p.material)) dents.push(p.attributes.POSITION); });
  for (const at of new Set(dents)) {
    const acc = json.accessors[at], view = json.bufferViews[acc.bufferView], step = view.byteStride || 12, D = new DataView(bin.buffer, bin.byteOffset + (view.byteOffset || 0) + (acc.byteOffset || 0));
    for (let i = 0; i < acc.count; i++) { const q = [0, 4, 8].map((o) => D.getFloat32(i * step + o, true)); if (Math.hypot(q[0] - P[0], q[1] - P[1], q[2] - P[2]) < 0.012) D.setFloat32(i * step + 8, q[2] - 0.012, true); }
  }
  const dented = buildGlb(json, bin), was = hideSkin(dented, items, { poke: 0 }), is = hideSkin(dented, items);
  t.diagnostic(`neckline at ${top.toFixed(3)} m; came out ${is.report.why.comeOut} texels; hidden ${was.report.images.map((x) => x.hidden)} → ${is.report.images.map((x) => x.hidden)}`);
  assert.ok(is.report.why.comeOut > 20 && was.report.why.comeOut === 0);
  assert.ok(is.report.images.reduce((a, x) => a + x.hidden, 0) > was.report.images.reduce((a, x) => a + x.hidden, 0) + 20);
  assert.equal(skins.length, 2);
  // and what a person sees of it is measured on the finished file: nothing any more, where the dent showed skin before
  const seen = skinOutside(dented), left = skinOutside(was.bytes), gone = skinOutside(is.bytes);
  t.diagnostic(`skin seen outside: ${JSON.stringify([seen, left, gone].map((x) => x.map((f) => [f.cm2, f.texels, f.at])))}`);
  assert.ok(seen[0].texels > 200 && seen[0].cm2 > 2, 'the dent shows skin when nothing is hidden');
  assert.equal(left[0].item, ids[0]); assert.ok(left[0].texels < seen[0].texels, 'the older rule left the part beside the neckline'); assert.ok(Math.hypot(...left[0].at.map((v, c) => v - P[c])) < 0.02); assert.deepEqual(gone, []);
});

test('skin that is seen past an opening stays: a collar that stands off the neck keeps more of it than one that lies close (2026-12-26)', () => {
  // a neck of 10 cm across and 30 cm high, and a tube of cloth round its lower half, `off` from it all round
  const tube = (r, y0, y1, rows, inward = false) => {
    const pos = [], nrm = [], uv = [], idx = [], N = 48;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= N; i++) { const a = (2 * Math.PI * i) / N, x = Math.sin(a), z = Math.cos(a); pos.push(r * x, y0 + ((y1 - y0) * j) / rows, r * z); nrm.push(x, 0, z); uv.push(0.02 + (0.96 * i) / N, 0.98 - (0.96 * j) / rows); }
    for (let j = 0; j < rows; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(...(inward ? [a, c, b, b, c, d] : [a, b, c, b, d, c])); }
    return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) };
  };
  const neck = tube(0.05, -0.15, 0.15, 30), map = positionMap([neck], 256, 256);
  // how far below the edge, at y = 0, the highest hidden place of the neck lies, in mm
  const band = (off, opts) => {
    const cloth = tube(0.05 + off, -0.15, 0, 15), g = { id: 'c-1', refuse: false, alphaMode: 'OPAQUE', skinned: true, pos: cloth.pos, idx: cloth.idx, uv: cloth.uv, loose: null, pic: null };
    const { hidden, why } = coverage([map], [g], { parts: [neck], ...opts });
    let top = -Infinity; for (let k = 0; k < hidden[0].length; k++) if (hidden[0][k] && map.inside[k] === 1) top = Math.max(top, map.pos[k * 3 + 1]);
    return { mm: -1000 * top, why };
  };
  const close = [band(0.004, { sight: 0 }), band(0.004)], wide = [band(0.028, { sight: 0 }), band(0.028)];
  assert.ok(close[1].mm > 13 && Math.abs(close[0].mm - close[1].mm) < 1.5, `lying close: ${close.map((b) => b.mm.toFixed(1))} mm`);
  // from 39 degrees above one sees 0.8 × 28 = 22 mm down behind it straight on, and farther along the side of the neck
  assert.ok(wide[0].mm < 17 && wide[1].mm > 22 && wide[1].mm < 45, `standing off: ${wide.map((b) => b.mm.toFixed(1))} mm`);
  assert.equal(wide[0].why.seenPast, 0); assert.ok(wide[1].why.seenPast > 50);
});

test('a seam of two fabrics is no opening: cloth in two materials of one item hides what it hides in one (2026-12-27)', () => {
  // a leg of 10 cm across, and a tube of cloth round its middle, in rows of 1 cm
  const tube = (r, y0, rows, { flip = false } = {}) => {
    const pos = [], nrm = [], uv = [], idx = [], N = 48;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= N; i++) { const a = (2 * Math.PI * (i % N)) / N, x = Math.sin(a), z = Math.cos(a); pos.push(r * x, y0 + j / 100, r * z); nrm.push(x, 0, z); uv.push(0.02 + (0.96 * i) / N, 0.98 - (0.96 * j) / rows); }
    for (let j = 0; j < rows; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c])); }
    return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) };
  };
  const leg = tube(0.05, -0.2, 40), map = positionMap([leg], 256, 256);
  const fabric = (t, more = {}) => ({ id: 'c-1', refuse: false, alphaMode: 'OPAQUE', skinned: true, pos: t.pos, idx: t.idx, uv: t.uv, loose: null, pic: null, ...more });
  const hides = (...cloth) => { const { hidden } = coverage([map], cloth, { parts: [leg] }), ys = []; for (let k = 0; k < hidden[0].length; k++) if (hidden[0][k] && map.inside[k] === 1) ys.push(map.pos[k * 3 + 1]); return ys; };
  const near = (ys, y, r) => ys.filter((v) => Math.abs(v - y) < r).length;
  const whole = hides(fabric(tube(0.054, -0.1, 20))), lower = tube(0.054, -0.1, 10), upper = tube(0.054, 0, 10);
  assert.ok(near(whole, 0, 0.01) > 100 && hi(whole) < 0.1 - 0.013 && lo(whole) > -0.1 + 0.013);
  assert.deepEqual(hides(fabric(lower), fabric(upper)), whole, 'two fabrics, sewn together');
  // two items that end at the same height are two garments: one may come off, or move
  assert.equal(near(hides(fabric(lower), fabric(upper, { id: 'c-2' })), 0, 0.013), 0);
  // see-through cloth goes on, but one sees the skin under it: the solid cloth ends there
  const sheer = hides(fabric(lower), fabric(upper, { alphaMode: 'BLEND' })); assert.ok(sheer.length > 100 && hi(sheer) < -0.013);
  // a lining lies on its cloth and ends with it: the hem stays an opening
  assert.equal(hides(fabric(tube(0.054, -0.1, 20)), fabric(tube(0.054, -0.1, 20, { flip: true }))).length, whole.length);
});

test('an edge that lies on its own garment is no opening: a pocket on a front, a collar turned down (2027-01-01)', () => {
  // round a leg of 10 cm across: a tube of cloth, and pieces of wider tubes, from angle a0 to a1, upwards from y0 in rows of 1 cm
  const part = (r, y0, rows, a0 = 0, a1 = 2 * Math.PI, { flip = false } = {}) => {
    const pos = [], nrm = [], uv = [], idx = [], N = 48, whole = a1 - a0 > 6;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= N; i++) { const a = a0 + ((a1 - a0) * (whole ? i % N : i)) / N, x = Math.sin(a), z = Math.cos(a); pos.push(r * x, y0 + j / 100, r * z); nrm.push(x, 0, z); uv.push(0.02 + (0.96 * i) / N, 0.98 - (0.96 * j) / rows); }
    for (let j = 0; j < rows; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c])); }
    return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) };
  };
  const leg = part(0.05, -0.2, 40), map = positionMap([leg], 256, 256);
  const fabric = (t, more = {}) => ({ id: 'c-1', refuse: false, alphaMode: 'OPAQUE', skinned: true, pos: t.pos, idx: t.idx, uv: t.uv, loose: null, pic: null, ...more });
  const hides = (...cloth) => { const { hidden } = coverage([map], cloth, { parts: [leg] }), at = []; for (let k = 0; k < hidden[0].length; k++) if (hidden[0][k] && map.inside[k] === 1) at.push(k); return at; }, top = (at) => at.reduce((m, k) => Math.max(m, map.pos[k * 3 + 1]), -Infinity);
  const tube = fabric(part(0.054, -0.1, 20)), plain = hides(tube), pocket = (more, at) => fabric(part(0.056, -0.04, 6, -0.6, 0.6, at), more); assert.ok(plain.length > 1000);
  assert.deepEqual(hides(tube, pocket()), plain, 'a pocket'); assert.deepEqual(hides(tube, pocket({ material: 2 }, { flip: true })), plain, 'in another fabric, facing in');
  // a strip of a pocket that all but touches the front (until 2027-01-01 cloth within a millimetre was taken for the edge's own), or that dips into it
  for (const r of [0.0545, 0.0537]) assert.deepEqual(hides(tube, fabric(part(r, -0.04, 2, -0.6, 0.6))), plain, `a strip ${(1000 * r - 54).toFixed(1)} mm off`);
  // what one of the two can do without the other keeps its band: another garment's edge, and cloth that swings
  assert.ok(hides(tube, pocket({ id: 'c-2' })).length < plain.length - 50); const p = pocket(); assert.ok(hides(tube, { ...p, loose: new Uint8Array(p.pos.length / 3).fill(1) }).length < plain.length - 50);
  // a patch that reaches over the hem is an opening there
  const low = hides(tube, fabric(part(0.056, -0.14, 8, -0.6, 0.6))).map((k) => map.pos[k * 3 + 1]); assert.ok(lo(low) > -0.14 + 0.013 && lo(low) < -0.1);
  // a collar turned down over cloth that stands off: its edge lies on the cloth, and where it is folded there is no edge at all. What one sees of the neck inside stays
  const stand = part(0.078, -0.15, 15), leaf = part(0.078, -0.04, 4, 0, 2 * Math.PI, { flip: true }); for (let i = 0; i < leaf.pos.length / 3; i++) if (leaf.pos[i * 3 + 1] < -0.001) for (const k of [0, 2]) leaf.pos[i * 3 + k] *= 82 / 78;
  const bare = -1000 * top(hides(fabric(stand))), turned = -1000 * top(hides(fabric(stand), fabric(leaf))); assert.ok(bare > 22 && Math.abs(turned - bare) < 4, `hidden from ${bare.toFixed(1)} and ${turned.toFixed(1)} mm below the top`);
});

test('and in a file: the fixture top cut in two materials hides the same texels', { skip: noSpec }, async (t) => {
  const { b, ids } = await wearing([TOP]), off = await drawAvatar(b, { spec: SPEC, hideSkin: false }), on = await drawAvatar(b, { spec: SPEC }), mats = on.hidden.items[0].materials;
  const { json, bin } = parseGlb(off.bytes), prims = json.nodes.filter((n) => n.mesh != null).flatMap((n) => json.meshes[n.mesh].primitives.map((p) => ({ p, mesh: json.meshes[n.mesh] }))).filter(({ p }) => mats.includes(p.material));
  const { p, mesh } = prims.reduce((a, c) => (json.accessors[c.p.indices].count > json.accessors[a.p.indices].count ? c : a)), A = json.accessors[p.indices], view = json.bufferViews[A.bufferView], P = json.accessors[p.attributes.POSITION], pv = json.bufferViews[P.bufferView];
  const size = { 5123: 2, 5125: 4 }[A.componentType], D = new DataView(bin.buffer, bin.byteOffset), at = (view.byteOffset || 0) + (A.byteOffset || 0), get = (k) => (size === 2 ? D.getUint16(at + k * 2, true) : D.getUint32(at + k * 4, true));
  const x = (i) => D.getFloat32((pv.byteOffset || 0) + (P.byteOffset || 0) + i * (pv.byteStride || 12), true), tris = Array.from({ length: A.count / 3 }, (_, k) => [get(3 * k), get(3 * k + 1), get(3 * k + 2)]);
  const left = tris.filter((q) => q.reduce((s, i) => s + x(i), 0) < 0), right = tris.filter((q) => q.reduce((s, i) => s + x(i), 0) >= 0);
  assert.ok(left.length > 100 && right.length > 100);
  [...left, ...right].flat().forEach((i, k) => (size === 2 ? D.setUint16(at + k * 2, i, true) : D.setUint32(at + k * 4, i, true)));
  const second = json.materials.push({ ...structuredClone(json.materials[p.material]), name: 'second fabric' }) - 1;
  A.count = 3 * left.length; json.accessors.push({ ...A, byteOffset: (A.byteOffset || 0) + 3 * left.length * size, count: 3 * right.length }); mesh.primitives.push({ ...p, indices: json.accessors.length - 1, material: second });
  const cut = buildGlb(json, bin), items = [{ id: ids[0], materials: [...mats, second] }], r = hideSkin(cut, items), share = imageBy(r.report, BODY, json), one = imageBy(on.hidden, BODY, json);
  t.diagnostic(`in one material ${one.hidden} texels, in two ${share.hidden}`);
  assert.equal(garmentsOf(json, bin, items).length, garmentsOf(json, bin, [{ id: ids[0], materials: mats }]).length + 1);
  assert.equal(share.hidden, one.hidden);
});

test('round a shoulder cloth that stands farther off covers too, away from openings and where nobody looks in (2026-12-28)', () => {
  // a limb of 10 cm across along x, and a wide tube of cloth round it, 8 cm off, that ends at `end`
  const tube = (r, x0, x1) => {
    const pos = [], nrm = [], uv = [], idx = [], N = 48, rows = Math.round((x1 - x0) * 100);
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= N; i++) { const a = (2 * Math.PI * (i % N)) / N, y = Math.cos(a), z = Math.sin(a); pos.push(x0 + j / 100, r * y, r * z); nrm.push(0, y, z); uv.push(0.02 + (0.96 * i) / N, 0.98 - (0.96 * j) / rows); }
    for (let j = 0; j < rows; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) };
  };
  const limb = tube(0.05, -0.5, 0.5), map = positionMap([limb], 256, 256), at = [[0, 0, 0]];
  const hides = (cloth, more = {}, opts = {}) => {
    const g = { id: 'c-1', refuse: false, alphaMode: 'OPAQUE', skinned: true, pos: cloth.pos, idx: cloth.idx, uv: cloth.uv, loose: null, pic: null, ...more }, { hidden, why } = coverage([map], [g], { parts: [limb], ...opts }), xs = [], ys = [];
    for (let k = 0; k < hidden[0].length; k++) if (hidden[0][k] && map.inside[k] === 1) { xs.push(map.pos[k * 3]); ys.push([map.pos[k * 3], map.pos[k * 3 + 1]]); }
    return { xs, ys, why };
  };
  const long = tube(0.13, -0.5, 0.5);
  assert.equal(hides(long).xs.length, 0, 'without a shoulder there, cloth 8 cm off hides nothing');
  const there = hides(long, {}, { shoulders: at }), rim = Math.sqrt(HIDE.shoulder ** 2 - 0.05 ** 2);
  assert.ok(there.xs.length > 500 && there.why.roundShoulder >= there.xs.length); assert.ok(hi(there.xs) < rim - 0.013 && lo(there.xs) > -rim + 0.013 && hi(there.xs) > 0.1, `from ${lo(there.xs).toFixed(3)} to ${hi(there.xs).toFixed(3)} m`);
  // near an opening it stays, cloth farther off than `reach` doesn't count, nor cloth that swings or that one sees through
  const cut = hides(tube(0.13, -0.5, 0.12), {}, { shoulders: at }).xs; assert.ok(cut.length > 100 && hi(cut) < 0.12 - 0.05, `${hi(cut).toFixed(3)} m`);
  assert.equal(hides(tube(0.05 + HIDE.reach + 0.02, -0.5, 0.5), {}, { shoulders: at }).xs.length, 0);
  assert.equal(hides(long, { loose: new Uint8Array(long.pos.length / 3).fill(1) }, { shoulders: at, over: 0 }).xs.length, 0);
  assert.equal(hides(long, { alphaMode: 'BLEND' }, { shoulders: at }).xs.length, 0);
  // a short wide sleeve: from below one looks in at its end, and what one sees there, her arm's underside, stays
  const { ys } = hides(tube(0.13, -0.16, 0.16), {}, { shoulders: at }), end = (under) => ys.filter(([x, y]) => x > 0.032 && x < 0.05 && (under ? y < -0.045 : y > 0.045)).length;
  assert.ok(end(false) > 50 && end(true) === 0, `${end(false)} above, ${end(true)} beneath`);
});

test('skin that looks along a sleeve and meets nothing is covered when cloth lies all round (2026-12-28)', () => {
  // a round patch of skin, 2.5 cm in radius, that faces along x, in a sleeve that is closed half a metre on, so that nobody looks in
  const disc = (r, x) => { const pos = [], nrm = [], uv = [], idx = [], N = 32; pos.push(x, 0, 0); nrm.push(1, 0, 0); uv.push(0.5, 0.5); for (let i = 0; i < N; i++) { const a = (2 * Math.PI * i) / N, y = Math.cos(a), z = Math.sin(a); pos.push(x, r * y, r * z); nrm.push(1, 0, 0); uv.push(0.5 + 0.45 * y, 0.5 + 0.45 * z); idx.push(0, 1 + i, 1 + ((i + 1) % N)); } return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) }; };
  // from: how far round the sleeve goes, 1 for all of it. gap: how far beyond its end it is closed; at 0 that is a seam, and no opening
  const sleeve = (r, to = 0.5, from = 1, gap = 0) => { const N = 48, pos = [], uv = [], idx = [], rows = Math.round((to + 0.3) * 50), end = disc(r, to + gap); for (let j = 0; j <= rows; j++) for (let i = 0; i < N; i++) { const a = (2 * Math.PI * i) / N; pos.push(-0.3 + j / 50, r * Math.cos(a), r * Math.sin(a)); uv.push(0.5, 0.5); } for (let j = 0; j < rows; j++) for (let i = 0; i < N * from; i++) { const a = j * N + i, b = j * N + ((i + 1) % N); idx.push(a, b, a + N, b, b + N, a + N); } const n = pos.length / 3; return { pos: Float32Array.from([...pos, ...end.pos]), uv: Float32Array.from([...uv, ...end.uv]), idx: Uint32Array.from([...idx, ...[...end.idx].map((v) => v + n)]) }; };
  const skin = disc(0.025, 0), map = positionMap([skin], 128, 128), all = map.inside.reduce((n, v) => n + (v === 1), 0);
  const hides = (cloth, opts = {}) => { const { hidden } = coverage([map], [{ id: 'c-1', refuse: false, alphaMode: 'OPAQUE', skinned: true, ...cloth, loose: null, pic: null }], { parts: [skin], shoulders: [[0, 0, 0]], ...opts }); return hidden[0].reduce((n, v, k) => n + (v && map.inside[k] === 1), 0); };
  assert.ok(hides(sleeve(0.055)) > 0.95 * all, `${hides(sleeve(0.055))} of ${all}`); assert.equal(hides(sleeve(0.055), { tilt: 0 }), 0, 'by the cloth straight ahead it would stay'); assert.equal(hides(sleeve(0.055), { shoulders: [] }), 0, 'anywhere else on her it does stay');
  assert.equal(hides(sleeve(0.16)), 0, 'in a wide sleeve too, where one looks in'); assert.equal(hides(sleeve(0.055, 0.04, 1, 0.02)), 0, 'and where the sleeve ends close by'); assert.equal(hides(sleeve(0.055, 0.5, 0.5)), 0, 'or is open along one side');
});

test('her shoulders are read at the file\'s rest pose, one on each side', { skip: noSpec }, () => {
  const s = shouldersOf(parseGlb(SPEC).json); assert.equal(s.length, 2);
  assert.ok(s[0][0] > 0.05 && Math.abs(s[0][0] + s[1][0]) < 1e-4 && Math.abs(s[0][1] - s[1][1]) < 1e-4 && s[0][1] > 1.1 && s[0][1] < 1.4, JSON.stringify(s)); assert.deepEqual(shouldersOf({ nodes: [] }), []);
});
