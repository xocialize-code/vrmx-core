// The expression states (VRMXA §6.4, D42): the words, how a state looks, its face as VRM binds, the faces written into
// avatar.vrm, the state folders in a bundle, and the persona's names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, codes, specVrm, noSpec, SPEC_REPO, noSpecRepo } from './helpers.mjs';
import { readBundle, writeBundle, checkBundle, parseGlb, ANIMATION_SLOTS } from '../src/index.js';
import * as st from '../src/states/index.js';
import * as p from '../src/persona/index.js';
import { redrawAvatar } from '../src/closet/avatar.js';
import { encodePng } from '../src/edit/png.js';

const full = () => readBundle(fixture('characters/full.vrmxa'));
const customOf = (bytes) => parseGlb(bytes).json.extensions.VRMC_vrm.expressions;
const png = () => encodePng({ width: 4, height: 4, data: new Uint8Array(64).fill(200) });

test('the seven states, and the alias table is the specification\'s', { skip: noSpecRepo }, () => {
  assert.deepEqual(st.STATES, ['default', 'happy', 'angry', 'sad', 'confused', 'love', 'scared']);
  const spec = JSON.parse(readFileSync(join(SPEC_REPO, 'vrmx-a/state-aliases.json'), 'utf8'));
  assert.deepEqual(Object.keys(st.ALIASES).sort(), Object.keys(spec.aliases).sort());
  for (const [w, e] of Object.entries(st.ALIASES)) {
    assert.ok(st.STATES.includes(e.state), w);
    assert.ok(!st.STATES.includes(w), `${w} is a state, not an alias`);
  }
});

test('every state\'s slot is in the animation slot vocabulary (§8.2)', () => {
  for (const state of st.STATES) { const slot = st.stateLook(state, 0.6).slot; if (slot) assert.ok(ANIMATION_SLOTS.includes(slot), slot); }
});

test('a word means one state and an intensity (§6.4 Aliases)', () => {
  assert.deepEqual(st.resolveState('Furious'), { state: 'angry', intensity: 1, word: 'furious' });
  assert.deepEqual(st.resolveState('annoyed'), { state: 'angry', intensity: 0.3, word: 'annoyed' });
  assert.deepEqual(st.resolveState(' shy '), { state: 'love', intensity: 0.4, voice: 'embarrassed', eyes: 'standard', word: 'shy' });
  assert.deepEqual(st.resolveState('admiring'), { state: 'love', intensity: 0.6, voice: 'admiring', eyes: 'admiration', word: 'admiring' });
  assert.deepEqual(st.resolveState('happy'), { state: 'happy', intensity: st.DEFAULT_INTENSITY, word: 'happy' });
  assert.equal(st.resolveState('default').intensity, 0);
  assert.equal(st.resolveState('surprised').state, 'scared');
  assert.equal(st.resolveState('amazed').state, 'happy');
  assert.equal(st.resolveState('calm').state, 'default');
  assert.equal(st.resolveState('zorp'), null);
  assert.equal(st.resolveState(''), null);
  // an app's own words come first
  assert.deepEqual(st.resolveState('grumpy', { extra: { Grumpy: { state: 'sad', intensity: 0.2 } } }), { state: 'sad', intensity: 0.2, word: 'grumpy' });
  assert.deepEqual(st.resolveState('peeved', { extra: { peeved: { state: 'angry' } } }), { state: 'angry', intensity: st.DEFAULT_INTENSITY, word: 'peeved' });
  // the persona's earlier names
  assert.deepEqual(['neutral', 'relaxed', 'surprised', 'happy', 'joy'].map(st.stateName), ['default', 'default', 'scared', 'happy', null]);
});

test('how a state looks: the table, bands, the 0.5 switch, the blush, an alias\'s own eyes and voice (§6.4)', () => {
  const plain = st.stateLook('angry', 0.6);
  assert.deepEqual(plain.face, { expressions: { angry: 1 } });
  assert.deepEqual(plain.eyes, { kind: 'angry' });
  assert.equal(plain.showEyes, true);
  assert.equal(plain.slot, 'emote.angry');
  assert.deepEqual(plain.voice, { label: 'angry' });
  assert.equal(st.stateLook('angry', 0.5).showEyes, false, 'eyes switch above 0.5, as VRM\'s isBinary');
  const doc = {
    format: 'vrmxa-state', version: 1, state: 'angry', mouth: 'scowl', blush: 0.4, voice: { label: 'angry', style: 'serious' },
    bands: { low: { eyes: null, mouth: null }, high: { eyes: 'glare', voice: { label: 'angry', intensity: 1 } } },
  };
  const low = st.stateLook('angry', 0.3, { doc });
  assert.equal(low.eyes, null, 'a band\'s null removes a part');
  assert.equal(low.mouth, null);
  assert.equal(low.mouthFree, false);
  assert.ok(Math.abs(low.blush - 0.12) < 1e-9, 'with no blush of its own, the state\'s scales with the intensity');
  // from the character's own to the state's (D45), as a VRM colour bind: above it and below it
  assert.ok(Math.abs(st.stateLook('angry', 0.5, { doc, rest: 0.2 }).blush - 0.3) < 1e-9);
  assert.ok(Math.abs(st.stateLook('angry', 0.5, { doc: { ...doc, blush: 0.1 }, rest: 0.5 }).blush - 0.3) < 1e-9);
  assert.equal(st.stateLook('angry', 0.5, { rest: 0.5 }).blush, null, 'a state with no blush leaves the character\'s own');
  const mid = st.stateLook('angry', 0.6, { doc });
  assert.equal(mid.mouth, 'scowl');
  assert.equal(mid.showMouth, true);
  assert.equal(mid.mouthFree, true, 'a mouth state takes the mouth');
  assert.deepEqual(mid.voice, { label: 'angry', style: 'serious' });
  const high = st.stateLook('angry', 0.9, { doc });
  assert.equal(high.eyes, 'glare');
  assert.deepEqual(high.voice, { label: 'angry', intensity: 1 });
  // a band that names an eye state shows it within the band, below the switch
  assert.equal(st.stateLook('sad', 0.2, { doc: { state: 'sad', bands: { low: { eyes: 'teary' } } } }).showEyes, true);
  // an alias's eye kind and voice label (shy: love with the standard eyes, embarrassed)
  const shy = st.stateLook('love', 0.7, { alias: st.resolveState('shy') });
  assert.deepEqual(shy.eyes, { kind: 'standard', else: { kind: 'love' } });
  assert.deepEqual(shy.voice, { style: 'warm', label: 'embarrassed' });
  assert.throws(() => st.stateLook('bored'), /seven/);
});

test('a state\'s face as VRM binds on Spec, and the mouth left free (§6.4)', { skip: noSpec }, () => {
  const { json } = parseGlb(specVrm());
  const names = json.meshes[json.nodes[59].mesh].extras?.targetNames ?? json.meshes[json.nodes[59].mesh].primitives[0].extras.targetNames;
  const named = (r) => Object.fromEntries(r.binds.map((b) => [names[b.index], b.weight]));
  assert.deepEqual(named(st.faceBinds(st.STATE_TABLE.scared.face, json)), { Fcl_ALL_Sorrow: 0.3, Fcl_ALL_Surprised: 0.7 });
  assert.deepEqual(named(st.faceBinds(st.STATE_TABLE.confused.face, json)), { Fcl_ALL_Neutral: 1, Fcl_BRW_Sorrow: 0.5, Fcl_MTH_Small: 0.3 });
  assert.deepEqual(named(st.faceBinds({ expressions: { happy: 1 } }, json, { mouthFree: true })), { Fcl_BRW_Joy: 1, Fcl_EYE_Joy: 1 });
  assert.deepEqual(named(st.faceBinds({ expressions: { neutral: 1 }, morphs: { MTH_Angry: 1 } }, json, { mouthFree: true })), { Fcl_EYE_Natural: 1 });
  assert.deepEqual(named(st.faceBinds({ expressions: { happy: 0.8 }, morphs: { ALL_Joy: 0.5 } }, json)), { Fcl_ALL_Joy: 1 }, 'summed and held to 1');
  assert.deepEqual(st.faceBinds({ expressions: { smirk: 1 }, morphs: { MTH_Smirk: 1 } }, json).missing, ['smirk', 'Fcl_MTH_Smirk']);
});

test('avatar.vrm carries confused, love and scared, and a preset only when its state gives a face (§6.4)', { skip: noSpec }, () => {
  const { json } = parseGlb(specVrm());
  const base = JSON.parse(JSON.stringify(json));
  json.extensions.VRMC_vrm.expressions.custom = { wink: { morphTargetBinds: [] } };
  const happyBefore = JSON.stringify(json.extensions.VRMC_vrm.expressions.preset.happy);
  const r = st.writeStateExpressions(json, base, { angry: { state: 'angry', face: { expressions: { angry: 1 }, morphs: { BRW_Angry: 0.2 }, overrideMouth: 'blend' } } });
  assert.deepEqual(r, { written: ['angry', 'confused', 'love', 'scared'], missing: [] });
  const ex = json.extensions.VRMC_vrm.expressions;
  assert.deepEqual(Object.keys(ex.custom), ['wink', 'confused', 'love', 'scared'], 'other custom expressions are left alone');
  assert.equal(JSON.stringify(ex.preset.happy), happyBefore);
  assert.equal(ex.preset.angry.overrideMouth, 'blend');
  assert.equal(ex.preset.angry.morphTargetBinds.length, 2);
  assert.deepEqual(ex.custom.love, { isBinary: false, morphTargetBinds: [{ node: 59, index: 3, weight: 0.6 }], overrideBlink: 'none', overrideLookAt: 'none', overrideMouth: 'none' });
  // written again, the same
  const once = JSON.stringify(ex);
  st.writeStateExpressions(json, base, { angry: { state: 'angry', face: { expressions: { angry: 1 }, morphs: { BRW_Angry: 0.2 }, overrideMouth: 'blend' } } });
  assert.equal(JSON.stringify(ex), once);
});

test('state folders in a bundle: written, read, checked, taken out (§3.3, §6.4)', async () => {
  const b = await full();
  await st.setState(b, 'love', { eyes: 'squint', blush: 0.8, voice: { style: 'warm' } });
  await st.setState(b, 'angry', { face: { expressions: { angry: 1 } }, mouth: 'scowl', bands: { high: { eyes: { baked: { iris: '$iris' }, hide: ['highlight'] } } } }, { textures: { $iris: png() } });
  assert.deepEqual(Object.keys(b.manifest.sections.appearance.states), ['angry', 'love'], 'in §6.4\'s order');
  const iris = b.manifest.sections.appearance.states.angry && JSON.parse(new TextDecoder().decode(b.entries.get(st.statePath('angry')))).bands.high.eyes.baked.iris;
  assert.match(iris, /^appearance\/states\/angry\/[0-9a-f]{12}\.png$/, 'a texture is named by content, in the state\'s folder');
  assert.ok(b.entries.has(iris));
  const bytes = await writeBundle(b);
  assert.deepEqual(codes(await checkBundle(bytes)), []);
  const again = await readBundle(bytes);
  const docs = st.statesOf(again);
  assert.deepEqual(Object.keys(docs), ['angry', 'love']);
  assert.equal(docs.love.format, 'vrmxa-state');
  assert.equal(docs.love.state, 'love');
  // an edit of another key keeps the pictures the document still names
  const third = await readBundle(bytes);
  const angry = JSON.parse(new TextDecoder().decode(third.entries.get(st.statePath('angry'))));
  await st.setState(third, 'angry', { ...angry, voice: { label: 'angry', style: 'cold' } });
  assert.ok(third.entries.has(iris), 'the high band\'s picture stays');
  assert.deepEqual(codes(await checkBundle(await writeBundle(third))), []);
  await st.setState(third, 'angry', { ...angry, bands: {} });
  assert.ok(!third.entries.has(iris), 'a picture nothing names goes');
  // read then written, the same bytes (rule 5 of §2)
  assert.deepEqual(Buffer.from(await writeBundle(again)), Buffer.from(bytes));
  // taken out: the folder goes, textures and all
  await st.setState(again, 'angry', null);
  assert.ok(![...again.entries.keys()].some((k) => k.startsWith('appearance/states/angry/')));
  assert.deepEqual(Object.keys(again.manifest.sections.appearance.states), ['love']);
  await st.setState(again, 'love', null);
  assert.equal(again.manifest.sections.appearance.states, undefined);
  assert.deepEqual(codes(await checkBundle(await writeBundle(again))), []);
  // refused: not a state, the wrong name, a blush out of range, a band that isn't low or high
  await assert.rejects(st.setState(b, 'bored', {}), /seven/);
  await assert.rejects(st.setState(b, 'sad', { blush: 2 }), /blush/);
  await assert.rejects(st.setState(b, 'sad', { bands: { mid: {} } }), /bands/);
  assert.deepEqual(st.stateProblems({ format: 'vrmxa-state', version: 1, state: 'sad' }, 'happy'), ['it is listed as happy but says it is sad']);
});

test('a state\'s own eyes document: written and baked in its folder, kept byte for byte, taken out with its pictures (§6.4, D43)', { skip: noSpecRepo }, async () => {
  const specFull = () => new Uint8Array(readFileSync(join(SPEC_REPO, 'fixtures/characters/full.vrmxa')));
  const b = await readBundle(specFull());
  const love = st.statesOf(b).love;
  const ref = love.bands.high.eyes;
  assert.equal(ref.file, 'appearance/states/love/eyes-high.json');
  const ed = st.stateEyesOf(b, love)[ref.file];
  assert.equal(ed.states.length, 1);
  assert.match(ed.states[0].baked.iris, /^appearance\/states\/love\/[0-9a-f]{12}\.png$/); // baked by setState
  assert.deepEqual(codes(await checkBundle(specFull())), []);
  const folder = (x) => [...x.entries.keys()].filter((k) => k.startsWith('appearance/states/love/')).sort();
  const before = new Map(folder(b).map((k) => [k, b.entries.get(k)]));
  // an edit of the voice only: the eyes document and its pictures stay byte for byte
  await st.setState(b, 'love', { ...love, voice: { style: 'soft' } });
  assert.deepEqual(folder(b), [...before.keys()]);
  for (const [k, v] of before) if (!k.endsWith('state.json')) assert.deepEqual(b.entries.get(k), v, k);
  // a new eyes document for the state itself: flattened, baked beside it, its picture kept
  const mask = encodePng({ width: 1024, height: 512, data: new Uint8Array(1024 * 512 * 4).fill(255) });
  const maskPath = st.stateTexturePath('love', 'a'.repeat(12));
  const own = { ...ed, fills: { c: { type: 'solid', color: [0.1, 0.2, 0.9] } }, states: [{ name: 'default', layers: [{ id: 'l1', name: 'c', target: 'iris', kind: 'fill', eye: 'both', fill: 'c', mask: maskPath }] }] };
  await st.setState(b, 'love', { ...love, eyes: { file: st.stateEyesPath('love') } }, { files: { [maskPath]: mask, [st.stateEyesPath('love')]: own } });
  const written = st.stateEyesOf(b, st.statesOf(b).love)[st.stateEyesPath('love')];
  assert.ok(b.entries.has(written.states[0].baked.iris));
  assert.ok(b.entries.has(maskPath));
  const out = await writeBundle(b);
  assert.deepEqual(codes(await checkBundle(out)), []);
  // taken out: the documents go, and the pictures only they named
  await st.setState(b, 'love', { blush: 0.8 });
  assert.deepEqual(folder(b), ['appearance/states/love/state.json']);
  // refused: a picture outside the folder, a document the state doesn't name
  await assert.rejects(st.setState(b, 'love', { eyes: { file: st.stateEyesPath('love') } }, { files: { [st.stateEyesPath('love')]: { ...own, states: [{ name: 'default', baked: { iris: 'appearance/baked/x.png' } }] } } }), /outside the state's folder/);
  await assert.rejects(st.setState(b, 'love', { blush: 1 }, { files: { [st.stateEyesPath('love')]: own } }), /not one the state names/);
});

test('a state\'s own mouth document: written in its folder, kept byte for byte, its mouth read, and the face\'s mouth part (§6.4, D44)', { skip: noSpecRepo }, async () => {
  const specFull = () => new Uint8Array(readFileSync(join(SPEC_REPO, 'fixtures/characters/full.vrmxa')));
  const b = await readBundle(specFull());
  const angry = st.statesOf(b).angry;
  const ref = angry.bands.high.mouth;
  assert.equal(ref.file, 'appearance/states/angry/mouth-high.json');
  const md = st.stateMouthOf(b, angry)[ref.file];
  assert.deepEqual(st.stateMouthState(md), { name: 'angry', morphs: { MTH_Angry: 1, MTH_Down: 0.5 } });
  assert.deepEqual(st.stateMouthFiles(angry), [ref.file]);
  assert.deepEqual(codes(await checkBundle(specFull())), []);
  const look = st.stateLook('angry', 0.9, { doc: angry });
  assert.deepEqual(look.mouth, ref);
  assert.equal(look.showMouth, true);
  assert.equal(st.stateLook('angry', 0.6, { doc: angry }).mouth, 'scowl');
  const folder = (x) => [...x.entries.keys()].filter((k) => k.startsWith('appearance/states/angry/')).sort();
  const before = new Map(folder(b).map((k) => [k, b.entries.get(k)]));
  // a voice edit leaves the mouth document as it was
  await st.setState(b, 'angry', { ...angry, voice: { label: 'angry', style: 'cold' } });
  assert.deepEqual(folder(b), [...before.keys()]);
  for (const [k, v] of before) if (!k.endsWith('state.json')) assert.deepEqual(b.entries.get(k), v, k);
  // a new one for the state itself
  const own = { format: 'vrmxa-mouth', version: 1, states: [{ name: 'default' }, { name: 'angry', morphs: { MTH_Large: 0.4 } }] };
  await st.setState(b, 'angry', { ...angry, mouth: { file: st.stateMouthPath('angry') } }, { files: { [st.stateMouthPath('angry')]: own } });
  assert.deepEqual(st.stateMouthOf(b, st.statesOf(b).angry)[st.stateMouthPath('angry')], own);
  assert.deepEqual(codes(await checkBundle(await writeBundle(b))), []);
  // refused: one state only, a file outside the folder
  await assert.rejects(st.setState(b, 'angry', { mouth: { file: st.stateMouthPath('angry') } }, { files: { [st.stateMouthPath('angry')]: { ...own, states: [{ name: 'default' }] } } }), /two mouth states/);
  await assert.rejects(st.setState(b, 'angry', { mouth: { file: st.stateMouthPath('angry') } }, { files: { [st.stateMouthPath('angry')]: { ...own, states: [{ name: 'default' }, { name: 'angry', offsets: { file: 'appearance/mouth/shapes/x.bin', count: 0 } }] } } }), /outside the state's folder/);
  // the mouth part of a face, so a mouth made for a state can start from what its face shows
  const json = parseGlb(specVrm()).json;
  assert.deepEqual(st.mouthPartOf({ expressions: { angry: 1 } }, json), { MTH_Angry: 1 });
  assert.deepEqual(st.mouthPartOf({ expressions: { happy: 0.6 }, morphs: { MTH_Small: 0.2, BRW_Sorrow: 0.5 } }, json), { MTH_Joy: 0.6, MTH_Small: 0.2 });
});

test('the checker refuses a state that names an eye or mouth state the character hasn\'t', async () => {
  const b = await full();
  await st.setState(b, 'scared', { mouth: 'gasp', eyes: 'wide' });
  const c = codes(await checkBundle(await writeBundle(b)));
  assert.deepEqual(c, ['state.part', 'state.part']);
});

test('drawing avatar.vrm writes the states\' faces into it', { skip: noSpec, timeout: 120000 }, async () => {
  const b = await full();
  await st.setState(b, 'sad', { face: { expressions: { sad: 0.8 }, morphs: { EYE_Close: 0.2 }, overrideBlink: 'block' } });
  await redrawAvatar(b, { spec: specVrm() });
  const ex = customOf(b.entries.get(b.manifest.avatar.file));
  assert.deepEqual(Object.keys(ex.custom || {}).filter((k) => st.CUSTOM_STATES.includes(k)), ['confused', 'love', 'scared']);
  assert.equal(ex.preset.sad.overrideBlink, 'block');
  assert.equal(ex.preset.sad.morphTargetBinds.length, 2);
  assert.deepEqual(codes(await checkBundle(await writeBundle(b), { spec: specVrm() })), []);
});

test('the persona takes the state names, reads the earlier ones, and writes state names (§10.1, D42)', async () => {
  assert.deepEqual(p.personaStates({ rest_expression: 'neutral', allowed_expressions: ['happy', 'angry', 'sad', 'relaxed', 'surprised'] }),
    { rest: 'default', allowed: ['default', 'happy', 'angry', 'sad', 'confused', 'love', 'scared'] }, 'the old default list is every state (D42i)');
  assert.deepEqual(p.personaStates({ rest_expression: 'love', allowed_expressions: ['love', 'surprised'] }), { rest: 'love', allowed: ['default', 'love', 'scared'] });
  assert.deepEqual(p.personaStates({}), { rest: 'default', allowed: st.STATES });
  const b = await full();
  const r = await p.setPersona(b, { rest_expression: 'love', allowed_expressions: ['confused', 'love', 'relaxed', 'surprised'] });
  assert.equal(r.rest_expression, 'love');
  assert.deepEqual(r.allowed_expressions, ['confused', 'love', 'default', 'scared']);
  const old = ['happy', 'angry', 'sad', 'relaxed', 'surprised'];
  assert.deepEqual((await p.setPersona(b, { allowed_expressions: old })).allowed_expressions, old, 'the old default list is written back as it is: D42i is a reading');
  assert.deepEqual(codes(await checkBundle(await writeBundle(b))), []);
  await assert.rejects(p.setPersona(b, { rest_expression: 'bored' }), /expression states/);
});
