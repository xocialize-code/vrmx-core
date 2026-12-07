// @xocialize/vrmxa-core/states — the expression states (VRMXA §6.4, D42).
//
// Seven states, each first a VRM 1.0 expression: `default` is VRM's `neutral`; `happy`, `angry` and `sad` are presets;
// `confused`, `love` and `scared` are custom expressions written into avatar.vrm. A state's eye state, mouth state,
// blush, voice and slot are VRMX-A's own, in appearance/states/<state>/state.json (format vrmxa-state). Every other
// word for a feeling is an alias: the specification's shared table (vrmx-a/state-aliases.json, copied here by
// scripts/sync-schemas.mjs), with an app's own words on top.
//
// Plain functions, no renderer: an app shows a state from what `stateLook` returns, and `faceBinds` turns a state's
// face into VRM morph binds for a given model (the writer uses it for avatar.vrm, a player for the live face).

import ALIAS_TABLE from './aliases.js';
import { jsonBytes } from '../bytes.js';
import { parseGlb } from '../glb.js';
import { sha256, sha12 } from '../hash.js';
import { encodePng } from '../edit/png.js';
import { flattenEyes, pictureLoader } from '../layers/documents.js';

/** The seven states, in the specification's order (§6.4). */
export const STATES = Object.freeze(['default', 'happy', 'angry', 'sad', 'confused', 'love', 'scared']);
export const STATE_FORMAT = 'vrmxa-state';
export const STATE_VERSION = 1;
/** A state's own name, or an alias the table gives no intensity, means this weight. */
export const DEFAULT_INTENSITY = 0.6;
/** Bands (§6.4, D42c): low is below 0.4, high above 0.75. Parts that can't blend switch above 0.5, as VRM's isBinary. */
export const BANDS = Object.freeze({ low: 0.4, high: 0.75, binary: 0.5 });
/** Names the persona held before D42 (§10.1), read as states. */
export const EARLIER_NAMES = Object.freeze({ neutral: 'default', relaxed: 'default', surprised: 'scared' });

/**
 * What each state shows when its folder doesn't say (§6.4's table). `face` names VRM's presets and the base's face
 * shapes (as the edit document names them); `vrm` is the expression the state's face is in avatar.vrm.
 */
export const STATE_TABLE = Object.freeze({
  default: { vrm: 'neutral', preset: true, face: { expressions: { neutral: 1 } }, eyes: 'standard', voice: { label: 'neutral' }, slot: null },
  happy: { vrm: 'happy', preset: true, face: { expressions: { happy: 1 } }, eyes: null, voice: { label: 'happy' }, slot: 'emote.happy' },
  angry: { vrm: 'angry', preset: true, face: { expressions: { angry: 1 } }, eyes: 'angry', voice: { label: 'angry' }, slot: 'emote.angry' },
  sad: { vrm: 'sad', preset: true, face: { expressions: { sad: 1 } }, eyes: null, voice: { label: 'sad' }, slot: 'emote.sad' },
  confused: { vrm: 'confused', preset: false, face: { expressions: { neutral: 1 }, morphs: { BRW_Sorrow: 0.5, MTH_Small: 0.3 } }, eyes: 'confused', voice: { label: 'confused' }, slot: 'emote.confused' },
  love: { vrm: 'love', preset: false, face: { expressions: { happy: 0.6 } }, eyes: 'love', voice: { style: 'warm' }, slot: 'emote.love' },
  scared: { vrm: 'scared', preset: false, face: { expressions: { surprised: 0.7, sad: 0.3 } }, eyes: 'surprised', voice: { label: 'afraid' }, slot: 'emote.scared' },
});
/** The blush colour for a state when the character's edit document gives none (white is no blush; §6.4). */
export const STATE_BLUSH_COLOUR = Object.freeze([1, 0.6, 0.7]);
/** The custom expressions avatar.vrm carries for the states VRM has no preset for. */
export const CUSTOM_STATES = Object.freeze(STATES.filter((s) => !STATE_TABLE[s].preset));

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const PARTS = ['face', 'eyes', 'mouth', 'blush', 'voice', 'slot'];

// ---- words ------------------------------------------------------------------------------------------------------

/** The shared alias table: word → { state, intensity, voice?, eyes? }. */
export const ALIASES = Object.freeze(Object.fromEntries(Object.entries(ALIAS_TABLE.aliases).map(([w, e]) => [w, Object.freeze({ ...e })])));

/**
 * The state a word means (§6.4 "Aliases"): a state's own name, an earlier persona name (§10.1), or an alias from
 * the shared table, with an app's own words (`extra`, the same shape) taking precedence. Case and surrounding space
 * don't matter. → { state, intensity, voice?, eyes?, word } or null for a word nobody knows.
 */
export function resolveState(word, { extra = null } = {}) {
  if (typeof word !== 'string') return null;
  const w = word.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!w) return null;
  const own = extra && Object.entries(extra).find(([k]) => k.toLowerCase() === w)?.[1];
  if (own && STATES.includes(own.state)) return { ...own, intensity: own.intensity ?? DEFAULT_INTENSITY, word: w };
  if (STATES.includes(w)) return { state: w, intensity: w === 'default' ? 0 : DEFAULT_INTENSITY, word: w };
  const hit = ALIASES[w] ?? Object.entries(ALIASES).find(([k]) => k.toLowerCase() === w)?.[1];
  if (hit) return { ...hit, word: w };
  return null;
}

/** A persona name read as a state (§10.1): a state stays, an earlier name maps, anything else → null. */
export function stateName(name) {
  if (STATES.includes(name)) return name;
  return EARLIER_NAMES[name] ?? null;
}

// ---- how a state looks -------------------------------------------------------------------------------------------

/** The band an intensity falls in: 'low', 'high' or null (the state's own keys). */
export function bandOf(intensity) {
  if (intensity < BANDS.low) return 'low';
  if (intensity > BANDS.high) return 'high';
  return null;
}

/**
 * What a state shows at an intensity (§6.4), from its document (or none) and the table:
 *   { state, intensity, vrm, face, eyes, showEyes, mouth, showMouth, mouthFree, blush, voice, slot }
 * - A band's keys replace the state's own, and `null` removes one.
 * - `eyes` is an eye state's name, `{ kind }` or `{ baked, hide }`; absent, the table's kind (an app uses it when the
 *   character has an eye state of that kind). An alias's eye kind (`alias.eyes`) comes first, and its voice label
 *   (`alias.voice`) replaces the state's.
 * - `mouth` is a mouth state's name, or the state's own mouth document `{ file }` (D44).
 * - An eye or mouth state shows above 0.5, unless a band names it (then it shows within that band).
 * - `blush` goes from the character's own (`rest`, its blush strength, 0 when it has none) to the state's with the
 *   intensity, as a VRM colour bind does in avatar.vrm (D45): rest + (blush − rest) × intensity. null when the state
 *   gives none (the character's own shows). `mouthFree` says the face must leave the mouth to the mouth state.
 */
export function stateLook(state, intensity = DEFAULT_INTENSITY, { doc = null, alias = null, rest = 0 } = {}) {
  if (!STATES.includes(state)) throw new Error(`"${state}" is not one of the seven expression states`);
  const t = STATE_TABLE[state];
  const k = Math.max(0, Math.min(1, Number.isFinite(intensity) ? intensity : DEFAULT_INTENSITY));
  const own = isObj(doc) ? doc : {};
  const band = bandOf(k);
  const b = band && isObj(own.bands?.[band]) ? own.bands[band] : {};
  const pick = (key) => (key in b ? b[key] : own[key]);
  const face = pick('face') ?? t.face;
  let eyes = pick('eyes');
  if (eyes === undefined) eyes = t.eyes ? { kind: t.eyes } : null;
  if (alias?.eyes) eyes = { kind: alias.eyes, else: eyes };
  const mouth = pick('mouth') ?? null;
  const showEyes = eyes != null && ('eyes' in b || k > BANDS.binary);
  const showMouth = mouth != null && ('mouth' in b || k > BANDS.binary);
  const voice = { ...(pick('voice') ?? t.voice) };
  if (alias?.voice) voice.label = alias.voice;
  const r = Number.isFinite(rest) ? Math.max(0, Math.min(1, rest)) : 0;
  const blush = Number.isFinite(pick('blush')) ? r + (pick('blush') - r) * k : null;
  return {
    state, intensity: k, vrm: t.vrm, face: clone(face), eyes: clone(eyes), showEyes, mouth, showMouth, mouthFree: showMouth,
    blush, voice, slot: pick('slot') ?? t.slot,
  };
}

/**
 * The mouth part of a state's face, as face shapes by their edit-document names (`{ MTH_Angry: 1 }`): its mouth and
 * teeth shapes, and the mouth part of each whole-face shape (on Spec, `Fcl_ALL_<X>` is BRW + EYE + MTH, §6.4). What
 * the face shows of the mouth, so a mouth made for the state can start from it: once a mouth state is shown, the face
 * leaves the mouth to it (D42d). `baseJson` is the base's glTF JSON, whose expressions are read.
 */
export function mouthPartOf(face, baseJson) {
  const { weights } = faceWeights(face, baseJson);
  const table = morphTable(baseJson);
  const out = {};
  const add = (name, w) => { if (table.has(name)) { const k = name.slice(4); out[k] = Math.round(Math.min(1, (out[k] || 0) + w) * 1e4) / 1e4; } };
  for (const [name, w] of weights) {
    const all = /^Fcl_ALL_(.+)$/.exec(name);
    if (all) add(`Fcl_MTH_${all[1]}`, w);
    else if (/^Fcl_(MTH|HA)_/.test(name)) add(name, w);
  }
  for (const k of Object.keys(out)) if (!(out[k] > 0)) delete out[k];
  return out;
}

// ---- the face as VRM binds ---------------------------------------------------------------------------------------

/** A mesh's morph target names (glTF extras, on the mesh or its first primitive). */
function targetNames(json, meshIndex) {
  const m = json.meshes?.[meshIndex];
  return m?.extras?.targetNames || m?.primitives?.[0]?.extras?.targetNames || [];
}

/** Every named morph target in the model → [{ node, index, name }], first node that shows each mesh. */
function morphTable(json) {
  const out = new Map();
  (json.nodes || []).forEach((n, node) => {
    if (n.mesh == null) return;
    targetNames(json, n.mesh).forEach((name, index) => {
      const key = String(name).split('.').pop();
      if (!out.has(key)) out.set(key, { node, index, name: key });
    });
  });
  return out;
}

// the edit document's shape name (BRW_Sorrow, EYE_Close_L) → the VRoid target name (Fcl_BRW_Sorrow)
const fclName = (shape) => (String(shape).startsWith('Fcl_') ? shape : `Fcl_${shape}`);

// a face's target weights (target name → summed weight) on the base: its expressions' binds times their weights, plus
// its morphs; and what wasn't found
function faceWeights(face, baseJson) {
  const ex = baseJson?.extensions?.VRMC_vrm?.expressions || {};
  const nameOf = new Map();
  for (const [k, v] of morphTable(baseJson)) nameOf.set(`${v.node}:${v.index}`, k);
  const weights = new Map();
  const missing = [];
  const add = (name, w) => weights.set(name, (weights.get(name) || 0) + w);
  for (const [name, w] of Object.entries(face?.expressions || {})) {
    const e = ex.preset?.[name] ?? ex.custom?.[name];
    if (!e) { missing.push(name); continue; }
    for (const bnd of e.morphTargetBinds || []) {
      const n = nameOf.get(`${bnd.node}:${bnd.index}`);
      if (n) add(n, (bnd.weight ?? 1) * w);
      else missing.push(`${name}#${bnd.node}:${bnd.index}`);
    }
  }
  for (const [shape, w] of Object.entries(face?.morphs || {})) add(fclName(shape), w);
  return { weights, missing };
}

/**
 * A state's face as VRM morph binds on a model: `face.expressions` resolved to the base's own expressions' binds
 * (presets, then custom expressions the base itself has) times their weights, plus `face.morphs`, summed and held to
 * 0..1. `baseJson` is the base's glTF JSON (spec.vrm's), whose expressions are read; `json` the model the binds are
 * for (often the same). With `mouthFree`, a whole-face shape `Fcl_ALL_<X>` becomes its brow and eye shapes and the
 * mouth and teeth shapes are dropped (§6.4 "A mouth state takes the mouth"; on Spec, Fcl_ALL_<X> is exactly
 * BRW + EYE + MTH, and `Neutral` is EYE_Natural + MTH_Neutral).
 * → { binds: [{ node, index, weight }], missing: [names not found] }
 */
export function faceBinds(face, baseJson, { json = baseJson, mouthFree = false } = {}) {
  const table = json === baseJson ? morphTable(baseJson) : morphTable(json);
  const { weights, missing } = faceWeights(face, baseJson);
  const add = (name, w) => weights.set(name, (weights.get(name) || 0) + w);
  if (mouthFree) {
    for (const [name, w] of [...weights]) {
      const all = /^Fcl_ALL_(.+)$/.exec(name);
      if (all) {
        weights.delete(name);
        const parts = all[1] === 'Neutral' ? ['Fcl_EYE_Natural'] : [`Fcl_BRW_${all[1]}`, `Fcl_EYE_${all[1]}`];
        for (const p of parts) if (table.has(p)) add(p, w);
      } else if (/^Fcl_(MTH|HA)_/.test(name)) weights.delete(name);
    }
  }
  const binds = [];
  for (const [name, w] of weights) {
    const t = table.get(name);
    if (!t) { missing.push(name); continue; }
    const weight = Math.round(Math.max(0, Math.min(1, w)) * 1e6) / 1e6;
    if (weight > 0) binds.push({ node: t.node, index: t.index, weight });
  }
  binds.sort((a, b) => a.node - b.node || a.index - b.index);
  return { binds, missing };
}

/**
 * Write the states' faces into a VRM's glTF JSON (§6.4 "Writing avatar.vrm"), in place: the three custom
 * expressions `confused`, `love` and `scared` always (from their documents, else the table), and a preset only when
 * its state's document gives a face. Other custom expressions are left alone. `baseJson` is the base's JSON, whose
 * own expressions the faces are made of (pass a copy taken before this call when `json` is the base itself).
 * → { written: [names], missing: [names not found] }
 */
export function writeStateExpressions(json, baseJson, docs = {}) {
  const ex = json?.extensions?.VRMC_vrm?.expressions;
  if (!ex) return { written: [], missing: [] };
  const written = [];
  const missing = [];
  for (const state of STATES) {
    const t = STATE_TABLE[state];
    const doc = isObj(docs[state]) ? docs[state] : null;
    if (t.preset && !doc?.face) continue;
    const face = doc?.face ?? t.face;
    const r = faceBinds(face, baseJson, { json });
    missing.push(...r.missing.map((m) => `${state}: ${m}`));
    const e = {
      isBinary: !!face.isBinary,
      morphTargetBinds: r.binds,
      overrideBlink: face.overrideBlink ?? 'none',
      overrideLookAt: face.overrideLookAt ?? 'none',
      overrideMouth: face.overrideMouth ?? 'none',
    };
    if (t.preset) {
      ex.preset ||= {};
      ex.preset[t.vrm] = e;
    } else {
      ex.custom ||= {};
      ex.custom[t.vrm] = e;
    }
    written.push(t.vrm);
  }
  return { written, missing };
}

// ---- the documents in a bundle -----------------------------------------------------------------------------------

/** Where a state's document and its textures go (§3.3). */
export const statePath = (state) => `appearance/states/${state}/state.json`;
export const stateTexturePath = (state, sha) => `appearance/states/${state}/${sha}.png`;
/** Where a state's own eyes document goes (§6.4, D43): `eyes.json` for the state itself, another name for a band. */
export const stateEyesPath = (state, file = 'eyes.json') => `appearance/states/${state}/${file}`;

/** Where a state's own mouth document goes (§6.4, D44): `mouth.json` for the state itself, another name for a band. */
export const stateMouthPath = (state, file = 'mouth.json') => `appearance/states/${state}/${file}`;

// the documents a state document names for one part (`eyes: { file }`, `mouth: { file }`), its own and its bands'
function partFiles(doc, key) {
  const out = [];
  for (const part of [doc, ...Object.values(isObj(doc?.bands) ? doc.bands : {})]) {
    const f = isObj(part) && isObj(part[key]) && typeof part[key].file === 'string' ? part[key].file : null;
    if (f && !out.includes(f)) out.push(f);
  }
  return out;
}
function partDocs(bundle, doc, key) {
  const out = {};
  for (const path of partFiles(doc, key)) {
    const bytes = bundle?.entries?.get(path);
    if (!bytes) continue;
    try { const d = JSON.parse(new TextDecoder().decode(bytes)); if (isObj(d)) out[path] = d; } catch { /* the checker reports it */ }
  }
  return out;
}

/** The eyes documents a state document names (§6.4 `eyes: { file }`, its own and its bands'), as paths. */
export const stateEyesFiles = (doc) => partFiles(doc, 'eyes');
/** A state's own eyes documents in a bundle → { [path]: doc }; one missing or unreadable is left out. */
export const stateEyesOf = (bundle, doc) => partDocs(bundle, doc, 'eyes');
/** The mouth documents a state document names (§6.4 `mouth: { file }`, D44), as paths. */
export const stateMouthFiles = (doc) => partFiles(doc, 'mouth');
/** A state's own mouth documents in a bundle → { [path]: doc }; one missing or unreadable is left out. */
export const stateMouthOf = (bundle, doc) => partDocs(bundle, doc, 'mouth');
/** The mouth state a state's own mouth document holds for it: its second, after `default` (§6.4, D44). */
export const stateMouthState = (mouthDoc) => (isObj(mouthDoc) && Array.isArray(mouthDoc.states) ? mouthDoc.states[1] ?? null : null);

// the pictures an eyes document names (layers' and finished textures)
const eyesPictures = (d) => (d?.states || []).flatMap((s) => [
  ...(s.layers || []).flatMap((l) => [l.image, l.mask, ...Object.values(l.images || {}), ...Object.values(l.masks || {})]),
  ...Object.entries(s.baked || {}).filter(([k]) => k !== 'of').map(([, v]) => v),
]).filter((p) => typeof p === 'string');

// the files a mouth document names (offsets, layers' pictures, finished textures)
const mouthFiles = (d) => (d?.states || []).flatMap((s) => [s.offsets?.file, ...eyesPictures({ states: [s] })]).filter((p) => typeof p === 'string');

/** Problems with a state document beyond its schema (which the checker runs): its name, its parts. */
export function stateProblems(doc, state = doc?.state) {
  const P = [];
  if (!isObj(doc)) return ['a state document is a JSON object'];
  if (doc.format !== STATE_FORMAT) P.push(`format must be "${STATE_FORMAT}"`);
  if (!STATES.includes(doc.state)) P.push(`"${doc.state}" is not one of the seven expression states`);
  if (state !== doc.state) P.push(`it is listed as ${state} but says it is ${doc.state}`);
  if (doc.blush != null && !(doc.blush >= 0 && doc.blush <= 1)) P.push('blush is from 0 to 1');
  for (const k of Object.keys(doc.bands || {})) if (k !== 'low' && k !== 'high') P.push(`bands are low and high, not ${k}`);
  return P;
}

/** The state documents a bundle holds → { [state]: doc }. A missing or unreadable one is left out. */
export function statesOf(bundle) {
  const listed = bundle?.manifest?.sections?.appearance?.states;
  const out = {};
  if (!isObj(listed)) return out;
  for (const [state, ref] of Object.entries(listed)) {
    const path = typeof ref === 'string' ? ref : ref?.file;
    const bytes = typeof path === 'string' ? bundle.entries.get(path) : null;
    if (!bytes) continue;
    try {
      const doc = JSON.parse(new TextDecoder().decode(bytes));
      if (isObj(doc)) out[state] = doc;
    } catch { /* the checker reports it */ }
  }
  return out;
}

/**
 * Put a state's document into the bundle, or take it out (null), with the textures it brings. `textures` maps a
 * name used in the document (`"$iris"`) to PNG bytes: each is stored once in the state's folder, named by content
 * (rule 2 of §2), and the name is replaced by its path wherever the document uses it. Pictures already in the folder
 * that the new document still names are kept; the folder's others go. Taking a state out removes its whole folder.
 * `files` puts more files in the folder, by path: bytes as they are (PNG pictures, a mouth state's offsets), the state's
 * own eyes documents (§6.4, D43) as objects, each flattened and its finished textures written beside it (`baked`), and
 * its own mouth documents (D44) as objects, `default` then the state's mouth. A document the state names but `files`
 * doesn't give is kept as it was, with its files, byte for byte. Only the states' part of the manifest changes, and avatar.vrm is marked as needing to be drawn again
 * (its faces come from the states). → Promise<the bundle>
 */
export async function setState(bundle, state, doc, { textures = null, files = null } = {}) {
  if (!STATES.includes(state)) throw new Error(`"${state}" is not one of the seven expression states`);
  const folder = `appearance/states/${state}/`;
  const s = (bundle.manifest.sections ||= {});
  const had = new Map();
  for (const p of [...bundle.entries.keys()]) if (p.startsWith(folder)) { had.set(p, bundle.entries.get(p)); bundle.entries.delete(p); }
  bundle.avatarCurrent = false;
  if (doc === null) {
    if (isObj(s.appearance?.states)) {
      delete s.appearance.states[state];
      if (!Object.keys(s.appearance.states).length) delete s.appearance.states;
      if (s.appearance && Object.keys(s.appearance).every((k) => k === 'version')) delete s.appearance;
    }
    return bundle;
  }
  const d = { format: STATE_FORMAT, version: STATE_VERSION, ...clone(doc), state };
  const problems = stateProblems(d, state);
  if (problems.length) throw new Error(`state ${state}: ${problems.join('; ')}`);
  if (textures) {
    const paths = {};
    for (const [name, bytes] of Object.entries(textures)) {
      const path = stateTexturePath(state, sha12(await sha256(bytes)));
      bundle.entries.set(path, bytes);
      paths[name] = path;
    }
    const swap = (v) => (typeof v === 'string' && v in paths ? paths[v] : Array.isArray(v) ? v.map(swap) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v);
    Object.assign(d, swap(d));
  }
  // more files: pictures first, then the eyes documents given, each flattened over them and its finished textures named
  const given = [];
  for (const [path, v] of Object.entries(files || {})) {
    if (!path.startsWith(folder) || path.slice(folder.length).includes('/')) throw new Error(`state ${state}: ${path} is not in its folder, ${folder}`);
    if (v instanceof Uint8Array) bundle.entries.set(path, v);
    else if (isObj(v)) given.push([path, clone(v)]);
    else throw new Error(`state ${state}: ${path} is neither bytes nor a document`);
  }
  const refs = stateEyesFiles(d), mouthRefs = stateMouthFiles(d);
  for (const [path, md] of given.filter(([p]) => mouthRefs.includes(p))) {
    if (md.format !== 'vrmxa-mouth') throw new Error(`state ${state}: ${path} is not a mouth document`);
    if ((md.states || []).length !== 2 || md.states[0]?.name !== 'default') throw new Error(`state ${state}: ${path} holds two mouth states, default then the state's mouth`);
    for (const p of mouthFiles(md)) {
      if (!p.startsWith(folder)) throw new Error(`state ${state}: ${path} names ${p}, outside the state's folder`);
      if (!bundle.entries.has(p) && had.has(p)) bundle.entries.set(p, had.get(p));
    }
    bundle.entries.set(path, jsonBytes(md));
  }
  for (const [path, ed] of given.filter(([p]) => !mouthRefs.includes(p))) {
    if (!refs.includes(path)) throw new Error(`state ${state}: the document ${path} is not one the state names`);
    if (ed.format !== 'vrmxa-eyes') throw new Error(`state ${state}: ${path} is not an eyes document`);
    if ((ed.states || []).length !== 1 || ed.states[0].name !== 'default') throw new Error(`state ${state}: ${path} holds one eye state, default`);
    for (const p of eyesPictures(ed)) {
      if (!p.startsWith(folder)) throw new Error(`state ${state}: ${path} names ${p}, outside the state's folder`);
      if (!bundle.entries.has(p) && had.has(p)) bundle.entries.set(p, had.get(p));
    }
    const s0 = ed.states[0];
    if (s0.layers?.length) {
      const flat = flattenEyes(ed, pictureLoader(bundle.entries)).default;
      const painted = new Set(Object.keys(flat).filter((t) => (s0.layers || []).some((l) => l.target === t || (l.targets || []).includes(t) || t in (l.images || {}))));
      const baked = Object.fromEntries(Object.entries(s0.baked || {}).filter(([t]) => t !== 'of' && !painted.has(t)));
      for (const t of painted) {
        const png = encodePng(flat[t]);
        const p = stateTexturePath(state, sha12(await sha256(png)));
        bundle.entries.set(p, png);
        baked[t] = p;
      }
      if (Object.keys(baked).length) s0.baked = baked; else delete s0.baked;
    }
    bundle.entries.set(path, jsonBytes(ed));
  }
  // the folder's files the document still names (an edit of another key keeps them), and the pictures its eyes
  // documents name
  const named = (v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(named) : isObj(v) ? Object.values(v).flatMap(named) : []);
  for (const p of named(d)) if (p.startsWith(folder) && !bundle.entries.has(p) && had.has(p)) bundle.entries.set(p, had.get(p));
  for (const ed of Object.values(stateEyesOf(bundle, d))) for (const p of eyesPictures(ed)) if (p.startsWith(folder) && !bundle.entries.has(p) && had.has(p)) bundle.entries.set(p, had.get(p));
  for (const md of Object.values(stateMouthOf(bundle, d))) for (const p of mouthFiles(md)) if (p.startsWith(folder) && !bundle.entries.has(p) && had.has(p)) bundle.entries.set(p, had.get(p));
  bundle.entries.set(statePath(state), jsonBytes(d));
  s.appearance ||= { version: 1 };
  const listed = { ...(isObj(s.appearance.states) ? s.appearance.states : {}), [state]: { file: statePath(state), format: STATE_FORMAT, version: STATE_VERSION } };
  s.appearance.states = Object.fromEntries(STATES.filter((x) => x in listed).map((x) => [x, listed[x]]));
  return bundle;
}

/** The faces a bundle's avatar.vrm should carry, read from its spec.vrm bytes (for checks and tests). */
export function stateExpressionsFor(specBytes, docs = {}) {
  const { json } = parseGlb(specBytes);
  const base = JSON.parse(JSON.stringify(json));
  const out = JSON.parse(JSON.stringify(json));
  writeStateExpressions(out, base, docs);
  return out.extensions?.VRMC_vrm?.expressions || null;
}

export { PARTS as STATE_PARTS };
