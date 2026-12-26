// The specification's checker for scenes (VRMX-S §12), beside check.js (characters, worn items) and vrmxi.js (items):
//
//   container      a ZIP with vrmxs.json first: the container rules of VRMX-A §3.2 and §3.5; the document against
//                  schemas/vrmxs-container.schema.json (code schema.vrmxs); assets named by content; each file inside by its
//                  own format's checks, whose findings keep their codes; placed scenes; no code; terms
//   project form   the document alone, a JSON file: schemas/vrmxs.schema.json, nodes and connections
//
// Each finding: { severity, code, where, rule, section, message }, as check.js reports them.

import { createHash } from 'node:crypto';
import { createSchemaChecker } from './validate.js';
import { Findings, openContainer, parseGlb, sectionOf } from './vrmxi.js';
import { readDirectory, readEntry } from './zip.js';

const sha256 = (u8) => createHash('sha256').update(u8).digest('hex');
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const join = (...p) => p.filter((x) => x !== '' && x != null).join(' → ');
const extensionOf = (name) => /\.([A-Za-z0-9]+)$/.exec(name)?.[1].toLowerCase() ?? '';

export const VRMXS_SCHEMA = 'vrmxs.schema.json', VRMXS_CONTAINER_SCHEMA = 'vrmxs-container.schema.json';
/** The kinds of file a scene uses (§5), with their extensions. */
export const ASSET_FILES = { glb: ['glb'], vrmxi: ['vrmxi'], vrmxw: ['vrmxw'], vrmxa: ['vrmxa'], vrmxs: ['vrmxs'], audio: ['wav', 'mp3', 'm4a', 'ogg'], vrma: ['vrma'], texture: ['png', 'jpg', 'jpeg'] };
/** What each node type places. Types that aren't here are the engine's own business. */
const PLACES = { Model: ['glb'], Item: ['vrmxi', 'vrmxw'], Character: ['vrmxa'], Instance: ['vrmxs'], AudioPlayer: ['audio'], AudioPlayer3D: ['audio'] };
const CODE = new Set(['js', 'mjs', 'cjs', 'ts', 'wasm', 'html', 'htm', 'xhtml', 'svg', 'sh', 'command', 'py', 'exe', 'dylib', 'dll', 'so']);

const SECTIONS = {
  'container.manifest-first': ['VRMX-S §3', 'the scene document is the first entry'],
  'vrmxs.asset': ['VRMX-S §3, §5, §12 Assets', 'each asset is an entry, once, named by its content, with the extension of its type'],
  'vrmxs.node': ['VRMX-S §6, §12 Nodes', 'ids are unique, parents are nodes and make no circle, assets are the scene\'s and of a type the node takes, numbers are usable'],
  'vrmxs.scale': ['VRMX-S §6, S2, §12 Nodes', 'an item or a character, and every node above it, is scaled evenly'],
  'vrmxs.connection': ['VRMX-S §8, §12 Connections', 'a connection joins two nodes of the scene'],
  'vrmxs.placed': ['VRMX-S §7, S9, §12 Placed scenes', 'a scene in a scene is a document whose files are entries of the same container'],
  'vrmxs.world': ['VRMX-S §3; VRMX-W §5.6', 'a worn item lies in a scene by its world form'],
  'vrmxs.model': ['VRMX-S §12 What is inside', 'a model is a glTF 2.0 binary, complete in itself'],
  'vrmxs.code': ['VRMX-S §1, §12 No code', 'a scene holds data, never code'],
  'vrmxs.terms': ['VRMX-S §10, §12 Terms', 'a scene never widens what a file in it allows'],
};
const sections = (code) => SECTIONS[code] ?? sectionOf(code);

/**
 * `checkInside(bytes, name)` checks a file of another format of the family (.vrmxi, .vrmxw, .vrmxa) → findings.
 * @returns {{ checkScene(u8: Uint8Array, o?: { where?: string }): any[], checkDocument(doc: any, o?: { where?: string }): any[] }}
 */
export function createSceneChecker({ schemas, checkInside }) {
  const S = createSchemaChecker(schemas);
  const schemaOf = (F, doc, file, where) => { for (const p of S.check(doc, file, { where })) F.list.push(p.code === 'schema' ? { ...p, code: 'schema.vrmxs' } : p); };

  /** Nodes and connections of one document (§6 to §8). */
  function checkNodes(F, doc, where) {
    const nodes = arr(doc.nodes).filter(isObj), at = (n) => join(where, `nodes (${n.id})`), byId = new Map(), assets = new Map(arr(doc.assets).filter(isObj).map((a) => [a.id, a]));
    for (const n of nodes) { if (byId.has(n.id)) F.error('vrmxs.node', at(n), `the id "${n.id}" is used twice`); byId.set(n.id, n); }
    const uneven = (n) => { const s = n.transform?.s; return Array.isArray(s) && s.length === 3 && !(Math.abs(s[0] - s[1]) < 1e-6 && Math.abs(s[0] - s[2]) < 1e-6); };
    let surroundings = 0;
    for (const n of nodes) {
      const t = isObj(n.transform) ? n.transform : {};
      if (n.parent !== undefined && !byId.has(n.parent)) F.error('vrmxs.node', at(n), `its parent "${n.parent}" is not a node of the scene`);
      for (const k of ['p', 'q', 's']) if (Array.isArray(t[k]) && !t[k].every(Number.isFinite)) F.error('vrmxs.node', at(n), `its ${k} has a value that is no finite number`);
      if (Array.isArray(t.q) && t.q.length === 4 && Math.abs(Math.hypot(...t.q) - 1) > 1e-3) F.error('vrmxs.node', at(n), `its q has the length ${+Math.hypot(...t.q).toFixed(4)}, not 1`);
      if (Array.isArray(t.s) && t.s.some((v) => v === 0)) F.error('vrmxs.node', at(n), 'its s has a 0');
      if (n.type === 'Environment' && ++surroundings === 2) F.warn('vrmxs.node', at(n), 'is a second Environment: a reader uses one');
      if (n.asset !== undefined) {
        const a = assets.get(n.asset), takes = PLACES[n.type];
        if (!a) F.error('vrmxs.node', at(n), `its asset "${n.asset}" is not one of the scene's`);
        else if (takes && !takes.includes(a.type)) F.error('vrmxs.node', at(n), `a ${n.type} places ${takes.join(' or ')}, and "${n.asset}" is ${a.type}`);
      } else if (PLACES[n.type]) F.error('vrmxs.node', at(n), `a ${n.type} names the file it places (asset)`);
      const seen = new Set([n.id]); let round = false;
      for (let up = byId.get(n.parent); up; up = byId.get(up.parent)) { if (seen.has(up.id)) { round = true; break; } seen.add(up.id); }
      if (round) { F.error('vrmxs.node', at(n), 'is its own ancestor, or hangs on a node that is'); continue; }
      if (n.type === 'Item' || n.type === 'Character') for (let up = n; up; up = byId.get(up.parent)) if (uneven(up)) { F.error('vrmxs.scale', at(n), up === n ? `is scaled ${up.transform.s.join(' × ')}` : `hangs on "${up.id}", which is scaled ${up.transform.s.join(' × ')}`); break; }
    }
    for (const [i, c] of arr(doc.connections).entries()) for (const k of ['from', 'to']) {
      if (typeof c?.[k] !== 'string' || byId.has(c[k])) continue;
      const over = c[k].includes('/') && byId.get(c[k].split('/')[0]);
      if (over?.type !== 'Instance') F.error('vrmxs.connection', join(where, `connections[${i}]`), `${k} names "${c[k]}", which is not a node of the scene`);
    }
  }

  /** The files a document names, against the container's entries. → the entries it uses */
  function checkAssets(F, doc, entries, where, code) {
    const ids = new Set(), used = new Set(), placed = new Set(arr(doc.nodes).map((n) => n?.asset));
    for (const [i, a] of arr(doc.assets).entries()) {
      if (!isObj(a) || typeof a.ref !== 'string') continue;
      const here = join(where, `assets[${i}] (${a.id})`), e = entries.get(a.ref), ext = extensionOf(a.ref);
      if (ids.has(a.id)) F.error('vrmxs.asset', here, `the id "${a.id}" is used twice`);
      ids.add(a.id);
      if (!e) { F.error(code, here, `names ${a.ref}, which is not in the container`); continue; }
      used.add(a.ref);
      if (ASSET_FILES[a.type] && !ASSET_FILES[a.type].includes(ext)) F.error('vrmxs.asset', here, `is ${a.type}, and its file ends in .${ext}`);
      const want = `assets/${sha256(e.data).slice(0, 12)}.${ext}`;
      if (a.ref !== want) F.error('vrmxs.asset', here, `is named ${a.ref}; by its content it would be ${want}`);
      if (!placed.has(a.id) && ['glb', 'vrmxi', 'vrmxw', 'vrmxa', 'vrmxs'].includes(a.type)) F.warn('vrmxs.asset', here, 'is placed by no node');
    }
    return used;
  }

  function checkModel(F, u8, where) {
    const g = parseGlb(u8);
    if (!g || g.version !== 2 || g.json.asset?.version !== '2.0') { F.error('vrmxs.model', where, 'is not a glTF 2.0 binary'); return; }
    for (const b of arr(g.json.buffers)) if (b?.uri !== undefined) F.error('vrmxs.model', where, 'refers to a buffer outside itself');
    for (const im of arr(g.json.images)) if (im?.uri !== undefined && !String(im.uri).startsWith('data:')) F.error('vrmxs.model', where, 'refers to an image outside itself');
  }

  // only the manifest: its own checker has unpacked and hashed the rest already
  const manifestOf = (u8) => {
    const name = { vrmxi: 'vrmxi.json', vrmxw: 'vrmxw.json', vrmxa: 'vrmxa.json' }[kindOf(u8)] ?? 'vrmxi.json';
    const e = readDirectory(u8).entries.find((x) => x.name === name), r = e && readEntry(u8, e);
    if (!r?.data) return null;
    try { const m = JSON.parse(new TextDecoder().decode(r.data)); return isObj(m) ? m : null; } catch { return null; }
  };
  const kindOf = (u8) => new TextDecoder().decode(u8.subarray(30, 35));

  return {
    /** A scene in its project form. */
    checkDocument(doc, { where = '' } = {}) {
      const F = new Findings(sections); schemaOf(F, doc, VRMXS_SCHEMA, join(where, ''));
      checkNodes(F, isObj(doc) ? doc : {}, where); return F.list;
    },
    /** A scene in its container. */
    checkScene(u8, { where = '' } = {}) {
      const F = new Findings(sections), c = openContainer(u8, F, where, 'vrmxs.json');
      if (!c) return F.list;
      const { manifest: doc, entries } = c, me = join(where, 'vrmxs.json');
      schemaOf(F, doc, VRMXS_CONTAINER_SCHEMA, me); checkNodes(F, doc, me);
      const used = checkAssets(F, doc, entries, me, 'vrmxs.asset');
      // the scenes placed in it, and in those
      const documents = new Map(), ways = [...used].filter((r) => extensionOf(r) === 'vrmxs').map((r) => [r, []]);
      while (ways.length) {
        const [ref, above] = ways.pop(), here = join(where, ref);
        if (above.includes(ref)) { F.error('vrmxs.placed', here, 'contains itself'); continue; }
        if (documents.has(ref)) continue;
        const data = entries.get(ref)?.data; let inner = null;
        if (data?.[0] === 0x50 && data[1] === 0x4b) F.error('vrmxs.placed', here, 'is a container: a scene in a scene is a document');
        else try { inner = JSON.parse(new TextDecoder().decode(data)); } catch (e) { F.error('vrmxs.placed', here, `is not JSON (${e.message})`); }
        documents.set(ref, inner); if (!isObj(inner)) continue;
        schemaOf(F, inner, VRMXS_SCHEMA, here); checkNodes(F, inner, here);
        for (const r of checkAssets(F, inner, entries, here, 'vrmxs.placed')) { used.add(r); if (extensionOf(r) === 'vrmxs') ways.push([r, [...above, ref]]); }
      }
      const open = isObj(doc.meta) && doc.meta.allowRedistribution === true;
      for (const [name, { data }] of entries) {
        const ext = extensionOf(name), here = join(where, name);
        if (CODE.has(ext)) { F.error('vrmxs.code', here, `is .${ext}: a scene holds no scripts and no pages`); continue; }
        if (ext === 'glb') checkModel(F, data, here);
        if (!['vrmxi', 'vrmxw', 'vrmxa'].includes(ext)) continue;
        for (const p of checkInside(data, name)) F.list.push({ ...p, where: join(here, p.where) });
        const m = manifestOf(data);
        if (ext === 'vrmxw' && m && !m.world) F.error('vrmxs.world', here, 'has no form for lying in a scene (world)');
        if (open && isObj(m?.meta) && m.meta.allowRedistribution !== true) F.warn('vrmxs.terms', here, `"${m.name ?? name}" may not be passed on, by its own terms, and the scene says that it may be`);
      }
      return F.list;
    },
  };
}
