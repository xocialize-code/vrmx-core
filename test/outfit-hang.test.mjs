// What hangs over a skirt (VRMX-W FITTING §5.5; src/outfit/clear.js clearHung): a top worn out or a jacket over a
// flared skirt is cleared of it level, from the skirt's middle, its push falls off along the cloth by distance, its
// cloth is spread even there, and it goes with the skirt. Before it, a long sleeve worn out over a wide skirt was left
// up to 98 mm inside it at the hem (the clearing looks 60 mm for cloth), and stood out in a ledge above that.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRecipe, outfitBody, makeGarment, buildOutfit, outfitItem, outfitItems } from '../src/outfit/index.js';
import { AS_BEFORE, BEFORE_HANG } from '../src/outfit/then.js';
import { makeSurface, rayTriangle } from '../src/fit/geom.js';
import { addItem, putOn, drawAvatar } from '../src/closet/index.js';
import { newEdits, setEdits } from '../src/edit/index.js';
import { createBundle } from '../src/vrmxa.js';
import { parseGlb, readAccessor } from '../src/glb.js';
import { specVrm, noSpec } from './helpers.mjs';

const META = { authors: ['Test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' };
const HEAVY = { 'body.physique': 1, 'body.bustSize': 1, 'body.waistSize': 1 };
let BODY;
const body = () => (BODY ??= outfitBody(parseGlb(specVrm())));
const mk = (id, values = {}) => { const r = newRecipe(id); Object.assign(r.values, values); return r; };
const SKIRT = () => mk('skirt', { flare: 0.6 }), LONG = () => mk('longsleeve', { tuck: 'out', length: 1 });
const CASES = () => [['a long sleeve worn out', [SKIRT(), LONG()]], ['a shirt worn out', [mk('skirt', { flare: 0.5, length: 0.6 }), mk('shirt', { tuck: 'out', length: 0.9 })]],
  ['a jacket over a sweatshirt', [mk('hoodie'), SKIRT(), mk('jacket', { length: 1 })]], ['a jacket over a dress', [mk('dress', { flare: 0.6 }), mk('jacket', { length: 1 })]]];
const skirtOf = (built) => built.flatMap((g) => g.parts).find((p) => p.name === 'skirt');
const mm = (x) => +(x * 1000).toFixed(1);

// the skirt's points the cloth over it is inside of: from each, level in toward the body's middle, as far as `reach`
function through(skirt, part) {
  const S = makeSurface(part.position, Int32Array.from(part.index), { cell: 0.03 }), P = skirt.position;
  let n = 0, most = 0;
  for (let i = 0; i < skirt.count; i++) {
    const x = P[i * 3], z = P[i * 3 + 2], l = Math.hypot(x, z), h = l > 1e-6 && rayTriangle(S, [x, P[i * 3 + 1], z], [-x / l, 0, -z / l], Math.max(0, l - 0.03));
    if (h && h.t > 5e-4) { n++; most = Math.max(most, h.t); }
  }
  return { n, most };
}

test('a skirt does not come through what hangs over it, however wide it is', { skip: noSpec }, (t) => {
  for (const [name, rs] of CASES()) {
    const built = buildOutfit(body(), rs), now = through(skirtOf(built), built.at(-1).parts[0]);
    const before = buildOutfit(body(), rs, { [AS_BEFORE]: BEFORE_HANG }), was = through(skirtOf(before), before.at(-1).parts[0]);
    assert.equal(now.n, 0, `${name}: ${now.n} of the skirt's points come through, by up to ${mm(now.most)} mm`);
    t.diagnostic(`${name}: before, ${was.n} points, by up to ${mm(was.most)} mm`);
  }
});

test('it hangs without a ledge: its cloth is not drawn out, nor folded over', { skip: noSpec }, (t) => {
  for (const [name, rs] of CASES()) {
    const g = buildOutfit(body(), rs).at(-1).parts[0], A = makeGarment(body(), rs.at(-1)).parts[0].position, B = g.position, I = g.index;
    let grown = 0;
    for (let k = 0; k < I.length; k += 3) for (let c = 0; c < 3; c++) {
      const a = I[k + c] * 3, b = I[k + (c + 1) % 3] * 3, l = (P) => Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]);
      grown = Math.max(grown, l(B) - l(A));
    }
    // (before: 109 mm on the long sleeve)
    assert.ok(grown < 0.04, `${name}: an edge is ${mm(grown)} mm longer than the garment has alone`);
    t.diagnostic(`${name}: an edge grows by ${mm(grown)} mm at the most`);
  }
});

test('it goes with the skirt: at its hem the legs carry it as they carry the skirt there', { skip: noSpec }, () => {
  const rs = [SKIRT(), LONG()], J = body().boneIndexOfHuman, legs = new Set([J.leftUpperLeg, J.rightUpperLeg, J.leftLowerLeg, J.rightLowerLeg]);
  const share = (p, lo, hi) => { let w = 0, n = 0; for (let i = 0; i < p.count; i++) { const y = p.position[i * 3 + 1]; if (y < lo || y > hi || Math.abs(p.position[i * 3]) > 0.4) continue; n++; for (let c = 0; c < 4; c++) if (legs.has(p.joints[i * 4 + c])) w += p.weights[i * 4 + c]; } return w / n; };
  const built = buildOutfit(body(), rs), top = built[1].parts[0];
  let hem = Infinity; for (let i = 0; i < top.count; i++) if (Math.abs(top.position[i * 3]) < 0.2) hem = Math.min(hem, top.position[i * 3 + 1]);
  const a = share(top, hem, hem + 0.02), b = share(skirtOf(built), hem - 0.02, hem + 0.04);
  assert.ok(Math.abs(a - b) < 0.12, `the legs carry ${a.toFixed(2)} of the hem and ${b.toFixed(2)} of the skirt there`);
  for (const p of [top]) for (let i = 0; i < p.count; i++) { const s = p.weights[i * 4] + p.weights[i * 4 + 1] + p.weights[i * 4 + 2] + p.weights[i * 4 + 3]; assert.ok(Math.abs(s - 1) < 1e-4); }
});

test('a garment over nothing that hangs, and one over a tucked top only, are built as they were', { skip: noSpec }, () => {
  for (const rs of [[mk('hoodie'), mk('jacket')], [mk('tshirt'), SKIRT()], [mk('hoodie'), SKIRT(), mk('robe')], [mk('shirt'), mk('pants')]]) {
    const a = buildOutfit(body(), rs), b = buildOutfit(body(), rs, { [AS_BEFORE]: BEFORE_HANG });
    a.forEach((g, k) => g.parts.forEach((p, j) => assert.deepEqual([...p.position], [...b[k].parts[j].position], `${rs[k].preset}`)));
  }
});

test('a top and a jacket made over a skirt before this are known, and drawn from the build of now', { skip: noSpec, timeout: 300000 }, async () => {
  const SPEC = specVrm();
  for (const rs of [[SKIRT(), LONG()], [mk('tshirt'), SKIRT(), mk('jacket')]]) for (const era of [BEFORE_HANG, true]) {
    const now = await outfitItems(SPEC, rs, { meta: META });
    const old = await outfitItem(SPEC, rs.at(-1), { meta: META, over: rs.slice(0, -1), [AS_BEFORE]: era });
    for (const edits of [null, HEAVY]) {
      const draw = async (last) => {
        const b = createBundle({ avatar: SPEC }), ids = [];
        for (const bytes of [...now.slice(0, -1).map((m) => m.bytes), last]) { const { id } = await addItem(b, bytes); await putOn(b, id); ids.push(id); }
        if (edits) b.docs.edits = setEdits(newEdits(), Object.entries(edits));
        const r = await drawAvatar(b, { spec: SPEC }), g = parseGlb(r.bytes), label = new RegExp(`^${rs.at(-1).family === 'outer' ? 'Jacket' : 'Long'}`);
        return { how: ids.map((id) => r.methods[id]), P: [...readAccessor(g.json, g.bin, g.json.meshes.find((m) => label.test(m.name)).primitives[0].attributes.POSITION)] };
      };
      const a = await draw(old.bytes), b = await draw(now.at(-1).bytes), at = `${rs.at(-1).preset}, ${era === true ? 'as the 1.0' : era}, ${edits ? 'heavy' : 'Spec'}`;
      assert.ok(a.how.every((m) => m === 'recipe'), `${at}: ${a.how}`);
      assert.deepEqual(a.P, b.P, `${at}: as the one made now`);
    }
  }
});
