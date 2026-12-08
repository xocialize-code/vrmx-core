// Skin hidden under worn items (VRMXA §5.2, D37; VRMXW §7 fit.hideSkin; closet/hide.js): avatar.vrm's skin texels
// under a worn garment get alpha 0, never under see-through, lacy, loose or forbidding cloth, kept back 1.5 cm from
// every opening, recorded on each changed skin material as extras.vrmxaHidden { by, of }.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readItem, writeItem, parseGlb, buildGlb, readBundle, writeBundle, checkBundle } from '../src/index.js';
import { bufferViewBytes } from '../src/glb.js';
import { addItem, putOn, drawAvatar, redrawAvatar } from '../src/closet/index.js';
import { hideSkin, skinOf, positionMap } from '../src/closet/hide.js';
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

test('the fixture top at Bust +1 hides what the trial measured: 23.9 % of the body skin, none of the face (D37)', { skip: noSpec }, async (t) => {
  const { b, ids } = await wearing([TOP], { 'body.bustSize': 1 });
  const off = await drawAvatar(b, { spec: SPEC, hideSkin: false });
  const r = await drawAvatar(b, { spec: SPEC });
  const { json } = parseGlb(r.bytes);
  const body = imageBy(r.hidden, BODY, json), face = imageBy(r.hidden, FACE, json);
  t.diagnostic(`body ${body.hidden} texels (${body.share} %), ${Math.round(r.hidden.ms.total)} ms (${Object.entries(r.hidden.ms).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')}); file ${off.bytes.length} → ${r.bytes.length} bytes`);
  assert.ok(Math.abs(body.share - 23.93) < 0.3, `body ${body.share} %`);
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

test('a dress: the bodice hides, the skirt on its spring chains doesn\'t (it swings away from the body)', { skip: noSpec }, async (t) => {
  const { b, ids } = await wearing([DRESS]);
  const off = await drawAvatar(b, { spec: SPEC, hideSkin: false });
  const r = await drawAvatar(b, { spec: SPEC });
  const { json } = parseGlb(r.bytes);
  const body = imageBy(r.hidden, BODY, json);
  t.diagnostic(`body ${body.share} %, refused ${JSON.stringify(r.hidden.why)}, ${Math.round(r.hidden.ms.total)} ms`);
  assert.ok(body.share > 10 && body.share < 25, `${body.share} %`);
  assert.ok(r.hidden.why.loose > 1000, 'rays met the loose skirt and were refused');
  assert.deepEqual(r.hidden.by, { [ids[0]]: body.hidden });
  // under the bodice only: nothing below its hem at 0.88 m
  const ys = hiddenPoints(off.bytes, r.bytes, BODY);
  assert.ok(lo(ys) > 0.88, `lowest hidden point ${lo(ys).toFixed(3)} m`);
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
