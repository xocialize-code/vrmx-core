// A worn item's fine-tuned textures (VRMXA §6.5, D46): the document is read, checked and kept on save, its
// cross-references are reported, and an item taken out of the closet takes its targets with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readBundle, writeBundle, checkBundle, setDocument, setEntry } from '../src/index.js';
import { removeItem } from '../src/closet/index.js';
import { DOCUMENTS, documentPaths } from '../src/layout.js';
import { fixture, codes } from './helpers.mjs';

const TOP = 'b11a6647-7168-4dea-916b-70eccf5182ae'; // full.vrmxa's worn top
const PIN = '2de0bbfe-3b3f-49db-a82f-1964608c2927'; // and its pinned staff
const PIC = 'appearance/layers/aaaaaaaaaaaa.png';
const BAKED = 'appearance/baked/bbbbbbbbbbbb.png';
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function withTextures(change = (d, b) => d) {
  const b = await readBundle(fixture('characters/full.vrmxa'));
  const model = b.docs.closet.items.find((i) => i.id === TOP).model;
  const doc = {
    format: 'vrmxa-textures', version: 1,
    targets: { top: { item: TOP, of: model, image: { index: 0, name: 'Top' }, material: 'Top', size: [256, 256] } },
    layers: [{ id: 't1', name: 'Streak', kind: 'image', target: 'top', image: PIC }],
    baked: { top: BAKED },
  };
  setEntry(b, PIC, png);
  setEntry(b, BAKED, png);
  setDocument(b, 'textures', change(doc, b) ?? doc);
  return b;
}
const recheck = async (b) => checkBundle(await writeBundle(b));

test('the document has its place: appearance/tuned/textures.json, format vrmxa-textures, listed as appearance.textures', async () => {
  assert.deepEqual(DOCUMENTS.textures, { path: 'appearance/tuned/textures.json', format: 'vrmxa-textures', version: 1, section: 'appearance' });
  const b = await withTextures();
  assert.deepEqual(b.manifest.sections.appearance.textures, { file: 'appearance/tuned/textures.json', format: 'vrmxa-textures', version: 1 });
  assert.equal(documentPaths(b.manifest).textures.path, 'appearance/tuned/textures.json');
});

test('a fine-tuned texture on a closet item checks clean, and survives a save and an open', async () => {
  const b = await withTextures();
  const bytes = await writeBundle(b);
  const problems = await checkBundle(bytes);
  assert.deepEqual(codes(problems), []);
  // no warning beyond the fixture's own (its avatar.vrm is older than its closet)
  assert.deepEqual(codes(problems, 'warning'), codes(await checkBundle(fixture('characters/full.vrmxa')), 'warning'));
  const back = await readBundle(bytes);
  assert.equal(back.docs.textures.targets.top.item, TOP);
  assert.ok(back.entries.has(PIC) && back.entries.has(BAKED));
  // saved again by an app that doesn't know it (the document is only kept), it is still there
  const again = await readBundle(await writeBundle(back));
  assert.deepEqual(again.docs.textures, back.docs.textures);
});

test('cross-references: an item not in the closet, an undeclared target, a missing picture, a fill not in fills', async () => {
  const b = await withTextures((d) => ({
    ...d,
    targets: { ...d.targets, gone: { ...d.targets.top, item: '00000000-0000-4000-8000-000000000000' } },
    layers: [...d.layers, { id: 't2', name: 'Lost', kind: 'image', target: 'nowhere', image: 'appearance/layers/cccccccccccc.png' },
      { id: 't3', name: 'Tint', kind: 'fill', target: 'top', fill: 'unknown' }],
  }));
  const c = codes(await recheck(b));
  for (const code of ['textures.item', 'layers.target', 'layers.file', 'textures.fill']) assert.ok(c.includes(code), `${code} in ${c}`);
});

test('an item whose licence prohibits modification can\'t be fine-tuned (D46d)', async () => {
  const b = await withTextures();
  const closet = structuredClone(b.docs.closet);
  closet.items.find((i) => i.id === TOP).meta.modification = 'prohibited';
  setDocument(b, 'closet', closet);
  assert.ok(codes(await recheck(b)).includes('textures.terms'));
});

test('a target flattened on another revision of its item is reported, not refused (D46c)', async () => {
  const b = await withTextures((d) => { d.targets.top.of = '0'.repeat(64); return d; });
  const problems = await recheck(b);
  assert.deepEqual(codes(problems), []);
  assert.ok(codes(problems, 'info').includes('textures.stale'));
});

test('the schema: eye and band don\'t apply, and a target names its item, its model hash and its picture', async () => {
  const b = await withTextures((d) => {
    d.layers[0].band = 'on';
    delete d.targets.top.of;
    return d;
  });
  const c = codes(await recheck(b));
  assert.ok(c.some((x) => x === 'schema.textures'), String(c));
});

test('an item taken out of the closet takes its targets, their layers and their pictures with it', async () => {
  // a second target on the staff keeps the document, and a picture the eyes also name stays in the store
  const b = await withTextures((d, bb) => {
    const staff = bb.docs.closet.items.find((i) => i.id === PIN).model;
    d.targets.staff = { item: PIN, of: staff, image: { index: 0 }, material: 'Staff' };
    d.layers.push({ id: 't4', name: 'Grip', kind: 'image', target: 'staff', image: 'appearance/layers/dddddddddddd.png' });
    return d;
  });
  setEntry(b, 'appearance/layers/dddddddddddd.png', png);
  await removeItem(b, TOP, { takeOff: true });
  assert.deepEqual(Object.keys(b.docs.textures.targets), ['staff']);
  assert.deepEqual(b.docs.textures.layers.map((l) => l.id), ['t4']);
  assert.deepEqual(b.docs.textures.baked, {});
  assert.ok(!b.entries.has(PIC) && !b.entries.has(BAKED), 'the top\'s pictures are gone');
  assert.ok(b.entries.has('appearance/layers/dddddddddddd.png'));
  assert.deepEqual(codes(await recheck(b)), []);
  // the last target going takes the document
  await removeItem(b, PIN, { takeOff: true });
  assert.equal(b.docs.textures, null);
  assert.equal(b.manifest.sections.appearance.textures, undefined);
  assert.deepEqual(codes(await recheck(b)), []);
});

test('a picture another document still names stays when its layer goes', async () => {
  const b = await withTextures();
  const eyes = structuredClone(b.docs.eyes);
  eyes.states[0].layers = [...(eyes.states[0].layers || []), { id: 'x', name: 'Shared', kind: 'image', target: 'iris', image: PIC }];
  setDocument(b, 'eyes', eyes);
  await removeItem(b, TOP, { takeOff: true });
  assert.equal(b.docs.textures, null);
  assert.ok(b.entries.has(PIC), 'the eyes still use it');
  assert.ok(!b.entries.has(BAKED));
});
