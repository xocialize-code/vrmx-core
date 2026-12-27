// How stiff a garment's fabric is (VRMXW §5, W61), extras.vrmxaCloth on its materials: nothing here reads it but the
// checker, and nothing loses it, from the item's file into the character that wears it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseGlb, buildGlb } from '../src/glb.js';
import { readItem, writeItem, checkItem } from '../src/index.js';
import { createBundle } from '../src/vrmxa.js';
import { addItem, putOn, drawAvatar } from '../src/closet/index.js';
import { specChecker } from '../src/node/spec-check.js';
import { SPEC_REPO, noSpec, noSpecRepo, specVrm } from './helpers.mjs';

const skip = noSpec || noSpecRepo;
const denim = () => new Uint8Array(readFileSync(join(SPEC_REPO, 'fixtures/items/worn-fabric.vrmxw')));
/** The same item with something else said of its fabric. */
async function saying(cloth) {
  const it = await readItem(denim()), file = it.manifest.model.file, m = parseGlb(it.entries.get(file));
  for (const mt of m.json.materials) mt.extras.vrmxaCloth = cloth;
  it.entries.set(file, buildGlb(m.json, m.bin));
  return writeItem(it);
}

test('an item says how stiff its fabric is; what breaks the rule is a warning, and the item is worn all the same', { skip }, async () => {
  const spec = specVrm(), other = specChecker();
  assert.deepEqual((await checkItem(denim(), { spec })).filter((p) => p.severity !== 'info'), []);
  for (const wrong of [{ stiffness: 1.4 }, { stiffness: -0.1 }, { stiffness: 'stiff' }, {}, 0.79]) {
    const bytes = await saying(wrong);
    for (const P of [await checkItem(bytes, { spec }), other.checkItem(bytes)]) {
      const said = P.filter((p) => p.severity !== 'info');
      assert.ok(said.length && said.every((p) => p.severity === 'warning' && p.code === 'schema.cloth'), `${JSON.stringify(wrong)}: ${JSON.stringify(said)}`);
    }
  }
  assert.deepEqual((await checkItem(await saying({ stiffness: 0, later: 1 }), { spec })).filter((p) => p.severity !== 'info'), [], 'a key of a later draft is left alone');
});

test('a character that wears it has it on the same material of avatar.vrm', { skip }, async () => {
  const spec = specVrm(), b = createBundle({ title: 'Test', avatar: spec });
  const id = await addItem(b, denim());
  await putOn(b, id.id ?? id);
  const { bytes } = await drawAvatar(b, { spec });
  const worn = parseGlb(bytes).json.materials.filter((m) => m.extras?.vrmxaCloth), own = parseGlb((await readItem(denim())).entries.get('model.glb')).json.materials;
  assert.equal(worn.length, own.length);
  for (const m of worn) assert.deepEqual(m.extras.vrmxaCloth, { stiffness: 0.79 });
});
