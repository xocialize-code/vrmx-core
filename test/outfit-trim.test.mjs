// An item built again from its recipe document is built only with the garments it lies over in the order of now
// (fit/worn.js buildRecipe; vrmx-studio Docs/plans/CLOTHING-NEXT.md, "A2, the first draw trimmed"): one that lies over
// it cannot change it. Held here over random lists of every family, on Spec and on a reshaped body: the item built with
// the whole list and with the trimmed one is the same, vertex for vertex. TRIM_LISTS sets how many lists (default 40).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRecipe, outfitBody, shapedOutfitBody, buildOutfit, wornOver, PRESET_IDS } from '../src/outfit/index.js';
import { parseGlb } from '../src/index.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { shapedSkinning } from '../src/fit/index.js';
import { humanBones } from '../src/measure/bodyMeasure.js';
import { specVrm, noSpec } from './helpers.mjs';

test('an item built only with what it lies over is the item built with every garment it was made over', { skip: noSpec, timeout: 3600000 }, () => {
  const spec = specVrm(), body = outfitBody(spec);
  const glb = parseGlb(spec), sk = shapedSkinning(glb.json, glb.bin, { body: setEdits(newEdits(), Object.entries({ 'body.height': -1, 'body.legLength': -1 })).body });
  const joints = {};
  for (const [bone, node] of Object.entries(humanBones(glb.json))) if (sk.world[node]) joints[bone] = [sk.world[node][12], sk.world[node][13], sk.world[node][14]];
  const short = shapedOutfitBody(body, { Kof: sk.Kof, joints });
  let s = 9147; const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  const pick = () => {
    const id = PRESET_IDS[Math.floor(rnd() * PRESET_IDS.length)], r = newRecipe(id);
    if (r.family === 'top' && rnd() < 0.5) r.values.tuck = rnd() < 0.5 ? 'in' : 'out';
    if ((r.family === 'skirt' || r.family === 'dress') && rnd() < 0.5) r.values.swing = Math.round(rnd() * 10) / 10;
    return r;
  };
  const same = (a, b) => a.parts.length === b.parts.length && a.parts.every((p, k) => Buffer.from(p.position.buffer).equals(Buffer.from(b.parts[k].position.buffer)) && Buffer.from(p.normal.buffer).equals(Buffer.from(b.parts[k].normal.buffer)));
  const N = +(process.env.TRIM_LISTS || 40);
  let compared = 0, trimmed = 0, refused = 0; const differ = [];
  for (let n = 0; n < N; n++) {
    const list = Array.from({ length: 2 + Math.floor(rnd() * 4) }, pick);
    const under = wornOver(list).at(-1), cut = list.filter((r, i) => i === list.length - 1 || under.includes(i));
    if (cut.length < list.length) trimmed++;
    for (const on of [null, short]) {
      let full; try { full = buildOutfit(body, list, { on }).at(-1); } catch { refused++; continue; }
      const got = buildOutfit(body, cut, { on }).at(-1);
      compared++;
      if (!same(full, got)) differ.push(`${list.map((r) => r.family + '/' + r.style).join(', ')} on ${on ? 'short' : 'Spec'}`);
    }
  }
  console.log(`trim: ${N} lists, ${trimmed} trimmed, ${compared} builds compared, ${refused} not built, ${differ.length} differ`);
  assert.deepEqual(differ, []);
  assert.ok(trimmed > N / 4, 'enough lists are trimmed for the comparison to say something');
});
