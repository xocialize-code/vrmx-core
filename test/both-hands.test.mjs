// A clip that says both hands are on one thing (VRMXA §8.4 `bothHands`, D54): written, kept and checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createItem, writeItem, readItem } from '../src/vrmxw.js';
import { checkItem } from '../src/checker.js';
import { readBundle } from '../src/vrmxa.js';
import * as motion from '../src/anim/index.js';
import { findSpecRepo } from '../src/node/spec.js';

const spec = findSpecRepo(), SKIP = spec ? false : 'needs the specification beside this repository';
const file = (p) => new Uint8Array(readFileSync(`${spec}/fixtures/${p}`));

test('an item keeps what its clip says of both hands, and the checker refuses anything but a hand', { skip: SKIP }, async () => {
  const from = await readItem(file('items/animated.vrmxw')), src = from.manifest.animations.clips[0], bytes = from.entries.get(src.file);
  const make = (bothHands) => createItem({ model: from.entries.get('model.glb'), name: 'Staff', type: from.manifest.type, slot: from.manifest.slot, rig: from.manifest.rig, meta: from.manifest.meta, tags: from.manifest.tags, animations: { clips: [{ bytes, name: 'Guard', duration: src.duration, loops: true, rootMotion: 'inPlace', ...(bothHands ? { bothHands } : {}) }], sets: [{ name: 'Staff', requires: from.manifest.tags, slots: { idle: [{ clip: 0 }] } }] } });
  const item = await make('rightHand'), out = await writeItem(item);
  assert.equal((await readItem(out)).manifest.animations.clips[0].bothHands, 'rightHand');
  assert.deepEqual((await checkItem(out)).filter((p) => p.severity === 'error'), []);
  assert.ok(!('bothHands' in (await make(null)).manifest.animations.clips[0]), 'a clip that says nothing gets no key');
  const wrong = await make('both').then(async (i) => (await checkItem(await writeItem(i))).filter((p) => p.severity === 'error')).catch((e) => e.problems ?? [e]);
  assert.ok(wrong.length, 'anything else is refused');
});

test('a character keeps it: brought in with a clip, changed, and taken away', { skip: SKIP }, async () => {
  const b = await readBundle(file('characters/full.vrmxa')), any = JSON.parse(new TextDecoder().decode(b.entries.get('animations/animations.json'))).clips[0];
  const c = await motion.setClipDetails(b, any.sha256, { bothHands: 'leftHand' });
  assert.equal(c.bothHands, 'leftHand');
  await assert.rejects(() => motion.setClipDetails(b, any.sha256, { bothHands: 'both' }), /rightHand/);
  assert.ok(!('bothHands' in (await motion.setClipDetails(b, any.sha256, { bothHands: null }))));
});
