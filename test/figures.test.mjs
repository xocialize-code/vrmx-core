// The published figures (VRMX-A §5.1, D52) and the three sliders they brought (EDITS.md §4): Upper Body Length, Chest Size, Hip Size.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import list from '../src/data/figures.js';
import { FIGURES, figureById, figureOf, measureFigure, newEdits, bakeAvatar, bodyRig, bodyShape, readEdits } from '../src/edit/index.js';
import { parseGlb, readAccessor } from '../src/glb.js';
import { SPEC_DIR, noSpec, specVrm } from './helpers.mjs';

const J = (f) => JSON.parse(readFileSync(join(SPEC_DIR, f), 'utf8'));
const station = (m, id) => 100 * m.stations.find((s) => s.id === id).girth;
const baked = (body) => parseGlb(bakeAvatar(specVrm(), { ...newEdits(), body }, { bodyOnly: true }).bytes);

test('src/data/figures.js is the specification\'s assets/spec/figures.json, on the standard Spec', { skip: noSpec }, () => {
  assert.deepEqual(list, J('figures.json'));
  assert.equal(list.base.sha256, J('bases.json').bases.find((b) => b.status === 'standard').sha256);
});

test('Spec, Spec-F and Spec-M: found by id and by their values; every value is a slider\'s, inside its range', () => {
  assert.deepEqual(FIGURES.map((f) => f.id), ['spec', 'spec-f', 'spec-m']);
  assert.equal(figureOf({}).id, 'spec');
  for (const f of FIGURES) {
    const { edits, warnings } = readEdits({ format: 'vrmxa-edits', version: 7, body: { ...f.body } });
    assert.deepEqual(edits.body, { ...f.body }, `${f.id}: ${JSON.stringify(warnings)}`); // nothing unknown, nothing clamped
    assert.equal(figureOf(f.body), f);
  }
  assert.equal(figureOf({ ...figureById('spec-f').body, height: 0.1 }), null);
  assert.equal(figureById('spec-x'), null);
});

test('their published measurements come out of Spec again, to the last rounded value', { skip: noSpec }, async () => {
  for (const f of FIGURES.slice(1)) assert.equal(JSON.stringify(await measureFigure(specVrm(), f), null, 1), JSON.stringify(J(f.measurements), null, 1), f.id);
});

test('a figure keeps Spec\'s head: no corner of it moves against the head bone, and it keeps its size', { skip: noSpec }, () => {
  const a = parseGlb(specVrm()), ra = bodyRig(a.json), under = new Set();
  const all = (k) => { under.add(k); (a.json.nodes[k].children ?? []).forEach(all); };
  all(ra.bones.head);
  for (const f of FIGURES.slice(1)) {
    const b = baked(f.body), rb = bodyRig(b.json), ha = ra.rest[ra.bones.head], hb = rb.rest[rb.bones.head];
    let most = 0, corners = 0;
    a.json.nodes.forEach((node, k) => {
      if (node.mesh == null || node.skin == null) return;
      a.json.meshes[node.mesh].primitives.forEach((p, q) => {
        const p2 = b.json.meshes[b.json.nodes[k].mesh].primitives[q], joints = a.json.skins[node.skin].joints;
        const A = readAccessor(a.json, a.bin, p.attributes.POSITION), B = readAccessor(b.json, b.bin, p2.attributes.POSITION);
        const jn = readAccessor(a.json, a.bin, p.attributes.JOINTS_0), w = readAccessor(a.json, a.bin, p.attributes.WEIGHTS_0);
        for (let i = 0; i < A.length / 3; i++) {
          let on = 0, sum = 0;
          for (let c = 0; c < 4; c++) { sum += w[4 * i + c]; if (under.has(joints[jn[4 * i + c]])) on += w[4 * i + c]; }
          if (on / sum < 0.9999) continue;
          corners++;
          for (let c = 0; c < 3; c++) most = Math.max(most, Math.abs(B[3 * i + c] - hb[12 + c] - (A[3 * i + c] - ha[12 + c])));
        }
      });
    });
    assert.ok(corners > 4000 && most < 1e-6, `${f.id}: ${corners} corners, moved ${most} m`);
  }
});

test('the three sliders do what EDITS.md §4 says, and nothing at 0', { skip: noSpec }, async () => {
  const rig = bodyRig(parseGlb(specVrm()).json), of = (body) => measureFigure(specVrm(), { id: 'x', body }), spec = await of({});
  const at = (sh, bone) => ({ skin: sh.skin[rig.bones[bone]], trans: sh.trans[rig.bones[bone]] }), near = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 1e-9);
  assert.deepEqual(bodyShape(rig, { body: { chestLength: 0, chestSize: 0, hipSize: 0 } }), bodyShape(rig, { body: {} }));
  const long = bodyShape(rig, { body: { chestLength: 1 } });
  assert.ok(near(at(long, 'upperChest').trans, [1, 1.4, 1]) && near(at(long, 'neck').trans, [1, 1.4, 1]) && near(at(long, 'leftShoulder').trans, [1, 1.4, 1]) && near(at(long, 'chest').skin, [1, 1.4, 1]));
  assert.ok(near(at(long, 'chest').trans, [1, 1, 1])); // the waist stays where it is
  const l = await of({ chestLength: 1 }), c = await of({ chestSize: 1 }), h = await of({ hipSize: 1 });
  assert.equal(l.lengths.crotchHeight, spec.lengths.crotchHeight);
  assert.ok(l.lengths.stature - spec.lengths.stature > 0.08, `${l.lengths.stature}`);
  assert.ok(station(c, 'bust') - station(spec, 'bust') > 6 && Math.abs(station(c, 'hip') - station(spec, 'hip')) < 0.1);
  assert.ok(station(h, 'hip') - station(spec, 'hip') > 4 && Math.abs(station(h, 'bust') - station(spec, 'bust')) < 0.1 && station(h, 'ankleL') === station(spec, 'ankleL'));
  assert.deepEqual(h.joints, spec.joints); // the legs stay where they stand
});
