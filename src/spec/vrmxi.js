// The specification's checker for items beside check.js (VRMX-I §13, VRMX-W §13 World form), Node only:
//
//   .vrmxi       container (VRMX-A §3.2, §3.5) with vrmxi.json first; vrmxi.json against schemas/vrmxi.schema.json
//                (code schema.vrmxi); the model: a GLB without VRMC_vrm, self-contained, requiring only §5's extensions;
//                node names unique where the manifest names nodes (item core §5, IC5), and every name it gives a node's;
//                implicit shapes only (§5.2); animated colliders kinematic (§5.1); joints, states, verbs, seat and spawn
//                (§6–§8); the type's needs (§2); nothing embedded (§3, I21)
//   .vrmxw       check.js's checks, unchanged, then the world form (VRMX-W §5.6): world.glb passes the same model and
//                world-section checks as a .vrmxi's model; without world, no world section; model.glb carries no
//                physics extension
//
// Kept apart from check.js so the VRMX-A and VRMX-W checker the reference library mirrors byte for byte is unchanged.
// Each finding: { severity, code, where, rule, section, message }, as check.js reports them.

import { createHash } from 'node:crypto';
import { createSchemaChecker } from './validate.js';
import { readDirectory, readEntry } from './zip.js';

const sha256 = (u8) => createHash('sha256').update(u8).digest('hex');
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (isObj(v) ? v : {});
const join = (...p) => p.filter((x) => x !== '' && x != null).join(' → ');

export const VRMXI_SCHEMA = 'vrmxi.schema.json';
export const VRMXI_TYPES = ['prop', 'door', 'container', 'pickup', 'switch', 'seat', 'spawnPoint', 'vehicle'];
export const VRMXI_LATER_TYPES = ['ladder', 'screen'];
const VERB_SLOT = { open: 'use', take: 'take', use: 'use', sit: 'sit', talk: 'talk' };
const TYPE_NEEDS = { door: 'open', container: 'open', pickup: 'take', switch: 'use', seat: 'sit', vehicle: 'sit' };
const PHYSICS = ['KHR_physics_rigid_bodies', 'KHR_implicit_shapes', 'KHR_collision_shapes'];
const ALLOWED_EXTENSIONS = new Set(['KHR_physics_rigid_bodies', 'KHR_implicit_shapes', 'KHR_collision_shapes', 'VRMC_materials_mtoon', 'KHR_materials_unlit', 'KHR_texture_transform', 'KHR_materials_emissive_strength']);

const SECTIONS = {
  'zip.': ['VRMX-A §3.2, §3.5', 'the ZIP rules'],
  'container.manifest-first': ['item core §2; VRMX-A §3.2', 'the manifest is the first entry'],
  'container.hash': ['VRMX-A §3.2, §4 files', 'each entry\'s SHA-256 matches the manifest'],
  'container.inventory': ['VRMX-A §3.5 Inventory', 'every entry is in files, and every listed file is an entry'],
  'container.size': ['VRMX-A §3.5 Sizes', 'an entry never unpacks to more than the manifest declares'],
  'container.': ['item core §2', 'an item is a ZIP'],
  'manifest.': ['item core §3', 'the manifest is a JSON object, first'],
  'model.glb': ['VRMX-A §3.5 Models', 'a model is a GLB whose parts lie inside it'],
  'model.external': ['VRMX-A §3.5 Models', 'a model is self-contained'],
  'vrmxi.model': ['VRMX-I §5, §13 Model', 'the model is a glTF 2.0 GLB with no VRMC_vrm, requiring only §5\'s extensions'],
  'vrmxi.nodes': ['item core §5, IC5; VRMX-I §5, I8', 'node names are unique where the manifest names nodes, and every name the manifest gives is a node\'s'],
  'vrmxi.shape': ['VRMX-I §5.2, I6, §13 Shapes', 'colliders and sensors use a box, sphere, capsule or cylinder (equal radii); no plane, no mesh collider'],
  'vrmxi.body': ['VRMX-I §5.1, §13 Bodies', 'every animated node with a collider under it is in a kinematic body'],
  'vrmxi.joint': ['VRMX-I §6, I7, §13 Joints', 'a joint holds a dynamic body, by unique name, within its limits'],
  'vrmxi.state': ['item core §7; VRMX-I §7, §13 States', 'state names are unique; show, morphs, joints, play, loop and sensors name what the item has'],
  'vrmxi.verb': ['VRMX-I §8, §13 Verbs', 'a verb\'s states, to, reach and at name what the item has; a verb appears at most once in a state'],
  'vrmxi.place': ['VRMX-I §8.2, §8.3, §13 Seat, spawn', 'seat points and the spawn node are nodes of the model'],
  'vrmxi.vehicle': ['VRMX-I §8.4, §13 Vehicle', 'a vehicle\'s body is dynamic; its wheels, seats and reach are under it; a wheel drives; its driver is one of its seat points'],
  'vrmxi.type': ['VRMX-I §2, §13 Type', 'a type offers its verb: door and container open, pickup take, switch use, seat and vehicle sit'],
  'vrmxi.embedded': ['VRMX-I §3, I21, I25, §13 Nothing embedded', 'no item embeds another: no entry is a .vrmxw or a .vrmxi'],
  'vrmxw.world': ['VRMX-W §5.6, W32, §13 World form', 'world.file is an entry; without world, no world section'],
  'vrmxw.model': ['VRMX-W §5, W33, §13 Model', 'model.glb carries no physics extension: colliders and sensors are the world form\'s'],
};
export const sectionOf = (code) => {
  if (SECTIONS[code]) return SECTIONS[code];
  const k = Object.keys(SECTIONS).filter((p) => p.endsWith('.') && code.startsWith(p)).sort((a, b) => b.length - a.length)[0];
  return SECTIONS[k] || ['', ''];
};

export class Findings {
  constructor(sections = sectionOf) { this.list = []; this.sectionOf = sections; }
  add(severity, code, where, message) { const [section, rule] = this.sectionOf(code); this.list.push({ severity, code, where, rule, section, message }); }
  error(code, where, message) { this.add('error', code, where, message); }
  warn(code, where, message) { this.add('warning', code, where, message); }
}

export function parseGlb(u8) {
  if (u8.length < 20) return null;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) return null;
  const version = dv.getUint32(4, true);
  let p = 12, json = null;
  while (p + 8 <= u8.length) {
    const len = dv.getUint32(p, true), type = dv.getUint32(p + 4, true);
    if (p + 8 + len > u8.length) return null;
    if (type === 0x4e4f534a && !json) { try { json = JSON.parse(new TextDecoder().decode(u8.subarray(p + 8, p + 8 + len))); } catch { return null; } }
    p += 8 + len;
  }
  return json ? { version, json } : null;
}

/**
 * Open a container by the shared rules (VRMX-A §3.2, §3.5): `name` is its manifest, the first entry. What is wrong goes into F.
 * @returns {{ manifest: any, entries: Map<string, { data: Uint8Array, method: number }> } | null}
 */
export function openContainer(u8, F, where, name) {
  const dir = readDirectory(u8);
  for (const p of dir.problems) F.error(p.code, join(where, p.where), p.message);
  if (!dir.entries.length) return null;
  if (dir.entries[0].name !== name) F.error('container.manifest-first', join(where, dir.entries[0].name), `the first entry must be ${name}`);
  const me = dir.entries.find((e) => e.name === name);
  if (!me) { F.error('manifest.missing', join(where, name), `there is no ${name}`); return null; }
  const mr = readEntry(u8, me);
  if (mr.problem) { F.error(mr.problem.code, join(where, name), mr.problem.message); return null; }
  let manifest;
  try { manifest = JSON.parse(new TextDecoder().decode(mr.data)); } catch (e) { F.error('manifest.json', join(where, name), `is not JSON (${e.message})`); return null; }
  if (!isObj(manifest)) { F.error('manifest.json', join(where, name), 'is not a JSON object'); return null; }
  const declared = new Map(arr(manifest.files).filter((f) => isObj(f) && typeof f.path === 'string').map((f) => [f.path, f]));
  const entries = new Map();
  const unsafe = new Set(dir.problems.filter((p) => ['zip.ratio', 'zip.entry-too-large', 'zip.entry-name', 'zip.link'].includes(p.code)).map((p) => p.where));
  for (const e of dir.entries) {
    if (e.name === name || unsafe.has(e.name)) continue;
    const rec = declared.get(e.name);
    if (!rec) { F.error('container.inventory', join(where, e.name), 'is an entry the manifest\'s files does not list (VRMX-A §3.5)'); continue; }
    if (Number.isInteger(rec.size) && e.size > rec.size) { F.error('container.size', join(where, e.name), `unpacks to ${e.size} bytes but the manifest declares ${rec.size}; not unpacked`); continue; }
    const r = readEntry(u8, e);
    if (r.problem) { F.error(r.problem.code, join(where, e.name), r.problem.message); continue; }
    if (typeof rec.sha256 === 'string' && sha256(r.data) !== rec.sha256) F.error('container.hash', join(where, e.name), 'does not match the SHA-256 the manifest declares');
    entries.set(e.name, { data: r.data, method: e.method });
  }
  const present = new Set(dir.entries.map((e) => e.name));
  for (const path of declared.keys()) if (!present.has(path)) F.error('container.inventory', join(where, path), 'is listed in the manifest\'s files but is not in the archive');
  return { manifest, entries };
}

/**
 * opts: { schemas ({ file: schema }), itemChecker (check.js's createChecker result, for a .vrmxw's own checks) }
 * → { checkGameItem(u8, { where }) → findings, checkWearable(u8, { where }) → findings }
 */
export function createGameItemChecker({ schemas, itemChecker }) {
  const S = createSchemaChecker(schemas);

  // A world model (a .vrmxi's model.glb, a .vrmxw's world.glb): glTF 2.0, no VRMC_vrm, VRMX-I §5's extensions only,
  // self-contained. → its glTF JSON, or null.
  function readWorldModel(F, u8, w) {
    const g = parseGlb(u8);
    if (!g) { F.error('model.glb', w, 'is not a GLB'); return null; }
    const json = g.json;
    if (g.version !== 2 || json.asset?.version !== '2.0') F.error('vrmxi.model', w, 'is not glTF 2.0');
    if (json.extensions?.VRMC_vrm || arr(json.extensionsUsed).includes('VRMC_vrm')) F.error('vrmxi.model', w, 'carries VRMC_vrm: an item\'s world model is a plain glTF, not a VRM');
    for (const x of arr(json.extensionsRequired)) if (!ALLOWED_EXTENSIONS.has(x)) F.error('vrmxi.model', w, `requires ${x}, which is not one of VRMX-I §5's extensions`);
    for (const b of arr(json.buffers)) if (b?.uri !== undefined) F.error('model.external', w, 'refers to a buffer outside itself');
    for (const im of arr(json.images)) if (im?.uri !== undefined && !String(im.uri).startsWith('data:')) F.error('model.external', w, 'refers to an image outside itself');
    return json;
  }

  // The names the manifest gives to nodes of the world model (item core §5): states' show, joints, verbs, seat, spawn.
  const namedNodes = (m, { show = true } = {}) => {
    const out = [];
    for (const s of arr(m.states)) if (show) out.push(...arr(s?.show).filter((x) => typeof x === 'string'));
    for (const j of arr(m.joints)) out.push(j?.body, j?.to);
    for (const v of arr(m.verbs)) out.push(v?.reach, v?.at);
    for (const p of arr(m.seat?.points)) out.push(p?.node, p?.exit);
    out.push(m.spawn?.node, m.vehicle?.body);
    for (const v of arr(m.vehicle?.wheels)) out.push(v?.node);
    return out.filter((x) => typeof x === 'string');
  };

  /**
   * The world sections against a world model (VRMX-I §5.1–§8, §2's needs).
   * o: { where (path of the model), at (k → where of manifest key k), coreStates (check show and morphs too) }
   */
  function checkWorld(F, json, m, { where: w, at, coreStates }) {
    const nodes = arr(json?.nodes);
    const hasModel = !!json;
    const byName = new Map();
    const mustBeUnique = namedNodes(m, { show: coreStates }).length > 0;
    nodes.forEach((n, i) => {
      if (typeof n?.name !== 'string' || !n.name) return;
      if (byName.has(n.name)) { if (mustBeUnique) F.error('vrmxi.nodes', join(w, `nodes[${i}]`), `the name "${n.name}" is used by more than one node, and the manifest names nodes of this model`); }
      else byName.set(n.name, i);
    });
    const par = new Map();
    nodes.forEach((n, i) => { for (const ch of arr(n?.children)) par.set(ch, i); });
    const khr = (i) => obj(nodes[i]?.extensions?.KHR_physics_rigid_bodies);
    const bodyOf = (i) => { for (let k = i, d = 0; k !== undefined && d < 512; k = par.get(k), d++) if (isObj(khr(k).motion)) return k; return null; };
    const subtree = (i) => { const out = [i]; for (let q = 0; q < out.length && out.length < 4096; q++) for (const ch of arr(nodes[out[q]]?.children)) out.push(ch); return out; };
    const meshNames = new Set(nodes.filter((n) => n?.mesh !== undefined && typeof n.name === 'string').map((n) => n.name));
    const sensorNames = new Set(nodes.filter((n, i) => isObj(khr(i).trigger) && typeof n?.name === 'string').map((n) => n.name));
    const animNames = new Set(arr(json?.animations).map((a) => a?.name).filter((x) => typeof x === 'string'));
    const morphNames = new Set(arr(json?.meshes).flatMap((me) => arr(me?.extras?.targetNames)));
    const node = (name, where2, what) => {
      if (!hasModel || typeof name !== 'string') return null;
      if (!byName.has(name)) { F.error('vrmxi.nodes', where2, `${what} names "${name}", which is no node's name in the model`); return null; }
      return byName.get(name);
    };

    // ---- shapes and bodies (§5.1, §5.2)
    if (json) {
      const shapes = arr(json.extensions?.KHR_implicit_shapes?.shapes ?? json.extensions?.KHR_collision_shapes?.shapes);
      nodes.forEach((n, i) => {
        const k = khr(i);
        if (k.joint !== undefined) F.warn('vrmxi.joint', join(w, `nodes[${i}]`), 'carries a KHR joint, which a reader ignores: joints are in the manifest (VRMX-I §6)');
        for (const role of ['collider', 'trigger']) {
          if (!isObj(k[role])) continue;
          const g = obj(k[role].geometry);
          const here = join(w, `nodes[${i}]${n?.name ? ` (${n.name})` : ''}`, role);
          if (g.node !== undefined || g.convexHull !== undefined || (k[role].nodes !== undefined && g.shape === undefined)) { F.error('vrmxi.shape', here, 'is a mesh collider; version 1 allows implicit shapes only'); continue; }
          const s = shapes[g.shape];
          if (!isObj(s)) { F.error('vrmxi.shape', here, `names shape ${g.shape}, which is not in KHR_implicit_shapes`); continue; }
          const d = obj(s[s.type]);
          const pos = (v) => typeof v === 'number' && v > 0;
          if (s.type === 'box') { if (!(Array.isArray(d.size) && d.size.length === 3 && d.size.every(pos))) F.error('vrmxi.shape', here, 'a box\'s size is three lengths above 0'); }
          else if (s.type === 'sphere') { if (!pos(d.radius)) F.error('vrmxi.shape', here, 'a sphere\'s radius is above 0'); }
          else if (s.type === 'capsule' || s.type === 'cylinder') {
            if (!pos(d.radiusTop) || d.radiusTop !== d.radiusBottom) F.error('vrmxi.shape', here, `a ${s.type}'s radiusTop and radiusBottom are equal and above 0 (no tapered shapes in version 1)`);
            if (!(typeof d.height === 'number' && (s.type === 'capsule' ? d.height >= 0 : d.height > 0))) F.error('vrmxi.shape', here, `a ${s.type}'s height is ${s.type === 'capsule' ? '0 or more' : 'above 0'}`);
          } else F.error('vrmxi.shape', here, `uses a ${JSON.stringify(s.type)} shape; version 1 allows box, sphere, capsule and cylinder`);
        }
      });
      for (const [ai, a] of arr(json.animations).entries()) {
        const moved = new Set(arr(a?.channels).map((ch) => ch?.target?.node).filter(Number.isInteger));
        for (const n of moved) {
          if (!subtree(n).some((k) => isObj(khr(k).collider))) continue;
          const b = bodyOf(n);
          if (b === null || khr(b).motion?.isKinematic !== true) F.error('vrmxi.body', join(w, `animations[${ai}]${a?.name ? ` (${a.name})` : ''}`), `moves node ${n}${nodes[n]?.name ? ` (${nodes[n].name})` : ''}, which has a collider but is not in a kinematic body`);
        }
      }
    }

    // ---- joints (§6)
    const joints = new Map();
    for (const [i, j] of arr(m.joints).entries()) {
      if (!isObj(j)) continue;
      const here = at(`joints[${i}]`);
      if (joints.has(j.name)) F.error('vrmxi.joint', here, `the name "${j.name}" is used twice`);
      joints.set(j.name, j);
      const b = node(j.body, here, 'body');
      if (b !== null) {
        const mo = khr(b).motion;
        if (!isObj(mo) || mo.isKinematic === true) F.error('vrmxi.joint', here, `body "${j.body}" is not a node with a dynamic body (a motion without isKinematic)`);
      }
      if (typeof j.to === 'string') { const t = node(j.to, here, 'to'); if (t !== null && !isObj(khr(t).motion)) F.error('vrmxi.joint', here, `to "${j.to}" is not a node with a body`); }
      if ((j.type === 'hinge' || j.type === 'slider') && Array.isArray(j.axis) && j.axis.every((v) => v === 0)) F.error('vrmxi.joint', here, 'its axis is zero');
      const L = obj(j.limits);
      if (typeof L.min === 'number' && typeof L.max === 'number' && L.min > L.max) F.error('vrmxi.joint', here, 'its limits have min above max');
      if (isObj(j.motor) && typeof j.motor.target === 'number' && typeof L.min === 'number' && (j.motor.target < L.min || j.motor.target > L.max)) F.error('vrmxi.joint', here, 'its motor\'s target is outside its limits');
    }

    // ---- states (item core §7; VRMX-I §7)
    const states = new Map();
    for (const [i, s] of arr(m.states).entries()) {
      if (!isObj(s)) continue;
      const here = at(`states[${i}]`);
      if (coreStates && states.has(s.name)) F.error('vrmxi.state', here, `the name "${s.name}" is used twice`);
      states.set(s.name, s);
      if (hasModel) {
        if (coreStates) {
          for (const n of arr(s.show)) if (typeof n === 'string' && !meshNames.has(n)) F.error('vrmxi.state', here, `show names "${n}", which is no mesh node's name`);
          for (const k of Object.keys(obj(s.morphs))) if (!morphNames.has(k)) F.error('vrmxi.state', here, `morph "${k}" is not a morph target of the item`);
        }
        for (const k of ['play', 'loop']) if (typeof s[k] === 'string' && !animNames.has(s[k])) F.error('vrmxi.state', here, `${k} names "${s[k]}", which is not an animation of the model`);
        for (const n of arr(s.sensors)) if (typeof n === 'string' && !sensorNames.has(n)) F.error('vrmxi.state', here, `sensors names "${n}", which is not a sensor (a trigger node)`);
      }
      for (const [k, v] of Object.entries(obj(s.joints))) {
        const j = joints.get(k);
        if (!j) { F.error('vrmxi.state', here, `joints names "${k}", which is not a joint of the item`); continue; }
        const L = obj(j.limits);
        if (typeof v === 'number' && typeof L.min === 'number' && (v < L.min || v > L.max)) F.error('vrmxi.state', here, `the target for "${k}" is outside its limits`);
      }
    }

    // ---- verbs (§8)
    const offered = new Map();
    for (const [i, v] of arr(m.verbs).entries()) {
      if (!isObj(v)) continue;
      const here = at(`verbs[${i}]`);
      for (const s of arr(v.states)) if (!states.has(s)) F.error('vrmxi.verb', here, `is offered in "${s}", which is not a state of the item`);
      if (typeof v.to === 'string' && !states.has(v.to)) F.error('vrmxi.verb', here, `moves the item to "${v.to}", which is not a state of the item`);
      if (typeof v.reach === 'string' && hasModel && !sensorNames.has(v.reach)) F.error('vrmxi.verb', here, `reach names "${v.reach}", which is not a sensor (a trigger node)`);
      if (typeof v.at === 'string') node(v.at, here, 'at');
      if (typeof v.carry === 'string' && v.verb !== 'take') F.warn('vrmxi.verb', here, `carry is for take, and this verb is ${v.verb}: a reader ignores it`);
      for (const s of (v.states ? arr(v.states) : [...states.keys(), '*'])) {
        const key = `${v.verb}|${s}`;
        if (offered.has(key)) F.error('vrmxi.verb', here, `"${v.verb}" is offered twice in ${s === '*' ? 'the item' : `the state "${s}"`}`);
        offered.set(key, i);
      }
    }

    // ---- seat, spawn (§8.2, §8.3)
    for (const [i, p] of arr(m.seat?.points).entries()) { node(p?.node, at(`seat.points[${i}]`), 'node'); if (typeof p?.exit === 'string') node(p.exit, at(`seat.points[${i}]`), 'exit'); }
    if (isObj(m.spawn)) node(m.spawn.node, at('spawn'), 'node');

    // ---- vehicle (§8.4)
    if (isObj(m.vehicle)) {
      const v = m.vehicle, wheels = arr(v.wheels), points = arr(m.seat?.points), here = at('vehicle');
      if (m.type !== 'vehicle') F.warn('vrmxi.vehicle', here, `is a section of a vehicle, and the item is a ${m.type ?? 'prop'}: a reader ignores it`);
      const body = node(v.body, here, 'body');
      if (body !== null) {
        const mo = khr(body).motion, under = new Set(subtree(body).slice(1));
        if (!isObj(mo) || mo.isKinematic === true) F.error('vrmxi.vehicle', here, `body "${v.body}" is not a node with a dynamic body (a motion without isKinematic)`);
        const rides = (name, where2, what) => { if (byName.has(name) && !under.has(byName.get(name))) F.error('vrmxi.vehicle', where2, `${what} "${name}" is not under the chassis "${v.body}", so it stays behind`); };
        for (const [i, p] of points.entries()) { rides(p?.node, at(`seat.points[${i}]`), 'node'); rides(p?.exit, at(`seat.points[${i}]`), 'exit'); }
        for (const [i, b] of arr(m.verbs).entries()) if (b?.verb === 'sit') rides(b.reach, at(`verbs[${i}]`), 'reach');
        const seen = new Set();
        for (const [i, w2] of wheels.entries()) {
          const spot = at(`vehicle.wheels[${i}]`), n = node(w2?.node, spot, 'node');
          if (n === null) continue;
          if (seen.has(n)) F.error('vrmxi.vehicle', spot, `node "${w2.node}" is a wheel twice`);
          seen.add(n); rides(w2.node, spot, 'node');
          if (subtree(n).some((k) => isObj(khr(k).collider))) F.warn('vrmxi.vehicle', spot, `the wheel "${w2.node}" has a collider, which joins the chassis' body and holds it off its springs: a wheel has none`);
        }
      }
      if (wheels.length && !wheels.some((w2) => w2?.drive === true)) F.error('vrmxi.vehicle', at('vehicle.wheels'), 'no wheel drives');
      if (points.length && Number.isInteger(v.driver) && v.driver >= points.length) F.error('vrmxi.vehicle', at('vehicle.driver'), `names seat point ${v.driver}, and there are ${points.length}`);
    }
    return { meshNames, morphNames };
  }

  // §2: a type offers its verb.
  function checkTypeNeeds(F, type, m, at) {
    const need = TYPE_NEEDS[type];
    if (need && !arr(m.verbs).some((v) => v?.verb === need)) F.error('vrmxi.type', at('verbs'), `a ${type} offers "${need}"`);
  }

  function checkGameItem(u8, { where = '' } = {}) {
    const F = new Findings();
    const c = openContainer(u8, F, where, 'vrmxi.json');
    if (!c) return F.list;
    const m = c.manifest;
    const at = (k) => join(where, 'vrmxi.json', k);
    for (const p of S.check(m, VRMXI_SCHEMA, { where: join(where, 'vrmxi.json') })) F.list.push(p.code === 'schema' ? { ...p, code: 'schema.vrmxi' } : p);
    if (m.version !== 1) return F.list;

    // nothing embedded (§3, I21; a draft 0.2 item with a wearable fails here, I25)
    for (const p of c.entries.keys()) if (/\.vrmx[iw]$/.test(p)) F.error('vrmxi.embedded', join(where, p), 'is an item file inside an item: no item embeds another (draft 0.2\'s embedded wearable is brought in by VRMX-I §10)');

    const modelPath = typeof m.model?.file === 'string' ? m.model.file : null;
    const model = modelPath ? c.entries.get(modelPath)?.data : null;
    if (modelPath && !model) F.error('vrmxi.model', join(where, modelPath), 'the model entry is missing');
    const json = model ? readWorldModel(F, model, join(where, modelPath)) : null;
    checkWorld(F, json, m, { where: join(where, modelPath), at, coreStates: true });
    checkTypeNeeds(F, m.type ?? 'prop', m, at);
    return F.list;
  }

  // A .vrmxw: check.js's own checks, then the world form (VRMX-W §5.6, §13).
  function checkWearable(u8, { where = '' } = {}) {
    const own = itemChecker.checkItem(u8, { where });
    const F = new Findings();
    const c = openContainer(u8, new Findings(), where, 'vrmxw.json'); // container findings are check.js's
    if (!c) return own;
    const m = c.manifest;
    const at = (k) => join(where, 'vrmxw.json', k);
    if (m.version !== 1) return own;

    // model.glb carries no physics (§5, W33)
    const mp = typeof m.model?.file === 'string' ? m.model.file : null;
    const mg = mp && c.entries.get(mp) ? parseGlb(c.entries.get(mp).data) : null;
    if (mg) for (const x of PHYSICS) if (arr(mg.json.extensionsUsed).includes(x) || mg.json.extensions?.[x]) F.error('vrmxw.model', join(where, mp), `uses ${x}: a wearable's model carries no physics; colliders and sensors are the world form's (VRMX-W §5.6)`);

    let worldNames = null;
    if (!isObj(m.world)) {
      for (const k of ['joints', 'verbs', 'seat', 'spawn']) if (m[k] !== undefined && m[k] !== null) F.error('vrmxw.world', at(k), `is a world section, but the item has no world form (world)`);
      for (const [i, s] of arr(m.states).entries()) for (const k of ['joints', 'play', 'loop', 'sensors']) if (isObj(s) && s[k] !== undefined && s[k] !== null) F.error('vrmxw.world', at(`states[${i}].${k}`), 'is a world key, but the item has no world form (world)');
    } else {
      const wp = typeof m.world.file === 'string' ? m.world.file : null;
      const wb = wp ? c.entries.get(wp)?.data : null;
      if (!wb) F.error('vrmxw.world', join(where, wp || 'world'), 'world.file names no entry of the item');
      else {
        const json = readWorldModel(F, wb, join(where, wp));
        const r = checkWorld(F, json, m, { where: join(where, wp), at, coreStates: false });
        worldNames = r;
        checkTypeNeeds(F, m.world.type ?? 'pickup', m, at);
      }
    }

    // A state's show and morphs may name what only world.glb has (item core §7): drop check.js's finding for those,
    // and report a name that is in neither model.
    const inWorld = (msg) => {
      if (!worldNames) return false;
      const s = /show names "([^"]+)"/.exec(msg); if (s) return worldNames.meshNames.has(s[1]);
      const mo = /morph "([^"]+)" is not/.exec(msg); if (mo) return worldNames.morphNames.has(mo[1]);
      return false;
    };
    return [...own.filter((p) => !(p.code === 'item.state' && inWorld(p.message))), ...F.list];
  }

  return { checkGameItem, checkWearable, schemaChecker: S, VERB_SLOT };
}
