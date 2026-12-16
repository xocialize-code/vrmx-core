// A held thing's recipe: which parts, their sizes, and what they are painted with. Named starting points, our own.

import { HILTS, BLADES, HEADS, HANDLES } from './parts.js';
import { HANDLE_FINISHES } from './paint.js';

export const HELD_VERSION = 1;
export const HELD_KINDS = Object.freeze(['sword', 'staff', 'wand']);
/** Metres, and shares of a part's own size. */
export const HELD_LIMITS = Object.freeze({ length: [0.15, 1.4], width: [0.6, 1.6], size: [0.6, 1.5], glow: [0, 1] });
export const HELD_COLORS = Object.freeze(['handle', 'second', 'metal', 'accent', 'blade', 'gem']);

const c = (handle, second, metal, accent, blade, gem) => ({ handle, second, metal, accent, blade, gem });
export const HELD_PRESETS = Object.freeze({
  knight: { label: 'Knight’s sword', kind: 'sword', hilt: 'knight', blade: 'long', colors: c('#5b3524', '#2c1a12', '#d9b45a', '#f1dd9a', '#cfdae8', '#d8324a') },
  dagger: { label: 'Dagger', kind: 'sword', hilt: 'knight', blade: 'long', length: 0.26, width: 0.8, colors: c('#2f3a4a', '#1a222e', '#b9c3d0', '#e7edf4', '#d6e0ec', '#3fa7d6') },
  eastern: { label: 'Curved sword', kind: 'sword', hilt: 'eastern', blade: 'curved', colors: c('#1f2430', '#efe6d2', '#3a3d49', '#d9b45a', '#dbe4ee', '#d8324a') },
  great: { label: 'Great sword', kind: 'sword', hilt: 'eastern', finish: 'wrap', blade: 'great', colors: c('#6e2430', '#2c1a12', '#4b5160', '#c9ced8', '#aeb9c9', '#d8324a') },
  winged: { label: 'Winged sword', kind: 'sword', hilt: 'winged', blade: 'long', width: 1.15, colors: c('#2b4a9b', '#f0d074', '#f0d074', '#fff3c9', '#e6eefb', '#4fc3f7') },
  rapier: { label: 'Rapier', kind: 'sword', hilt: 'cup', blade: 'needle', colors: c('#2a2230', '#c9ced8', '#c9ced8', '#8d5bd0', '#e3e9f2', '#8d5bd0') },
  flame: { label: 'Flame blade', kind: 'sword', hilt: 'winged', finish: 'scales', blade: 'wave', colors: c('#7c1f1f', '#2c1a12', '#a0522d', '#f0a13a', '#f2a27e', '#ff7a2f') },
  crystal: { label: 'Crystal sword', kind: 'sword', hilt: 'star', blade: 'crystal', colors: c('#f4f1fb', '#f5a9c8', '#f5d27a', '#f57fb0', '#e6eefb', '#8fd8ff') },
  globe: { label: 'Globe staff', kind: 'staff', head: 'globe', finish: 'wood', colors: c('#7a4b2c', '#4e2d18', '#d9b45a', '#f1dd9a', '#cfdae8', '#4aa8ff') },
  crystals: { label: 'Crystal staff', kind: 'staff', head: 'crystal', finish: 'marble', colors: c('#e9ecf4', '#8b93b5', '#9aa6c4', '#d4dbee', '#cfdae8', '#b07cff') },
  moon: { label: 'Moon staff', kind: 'staff', head: 'moon', finish: 'spiral', colors: c('#27305e', '#f0d074', '#f0d074', '#fff3c9', '#cfdae8', '#a9d8ff') },
  star: { label: 'Star staff', kind: 'staff', head: 'star', finish: 'spiral', colors: c('#4b3f8f', '#a8e0e8', '#c9cfe6', '#ffd873', '#cfdae8', '#6f5bd6') },
  rings: { label: 'Ringed staff', kind: 'staff', head: 'rings', finish: 'diamond', colors: c('#8c2f2f', '#f3e6c8', '#e0b23a', '#f7dd8e', '#cfdae8', '#e8553f') },
  wings: { label: 'Winged staff', kind: 'staff', head: 'wings', finish: 'plain', colors: c('#f5f2ea', '#d9b45a', '#e9c766', '#fff3c9', '#cfdae8', '#35c79a') },
  crook: { label: 'Wizard’s crook', kind: 'staff', head: 'crook', finish: 'wood', colors: c('#5d4330', '#3a281b', '#8a8f9c', '#c9ced8', '#cfdae8', '#7be07b') },
  wand: { label: 'Star wand', kind: 'wand', head: 'star', colors: c('#eaf6f4', '#7fcfc4', '#c9cfe6', '#ffd873', '#cfdae8', '#34b8a6') },
});

/** A whole recipe from a preset's name, with changes laid over it ({ …, look: { finish, colors, glow } }). */
export function newHeld(preset, changes = {}) {
  const p = HELD_PRESETS[preset];
  if (!p) throw new Error(`no held preset "${preset}"`);
  const { look = {}, ...rest } = changes, kind = rest.kind || p.kind, part = kind === 'sword' ? ['hilt', 'blade'] : ['head'];
  const first = { hilt: 'knight', blade: 'long', head: 'globe' }, r = { version: HELD_VERSION, kind, preset, name: rest.name || p.label };
  for (const k of part) r[k] = rest[k] || p[k] || first[k];
  if (kind === 'sword') { const b = BLADES[r.blade]; Object.assign(r, { length: rest.length ?? (rest.blade && rest.blade !== p.blade ? null : p.length) ?? b?.length, width: rest.width ?? p.width ?? 1 }); } else r.size = rest.size ?? p.size ?? 1;
  const own = kind === 'sword' ? HILTS[r.hilt] : HANDLES[kind];
  r.look = { finish: look.finish || (rest.hilt && rest.hilt !== p.hilt ? null : p.finish) || own?.finish, glow: look.glow ?? 0.2, colors: { ...p.colors, ...(look.colors || {}) } };
  return r;
}

/** What is wrong with a recipe: [{ where, message }], none when it can be made. */
export function checkHeld(r) {
  const out = [], bad = (where, message) => out.push({ where, message });
  if (!r || typeof r !== 'object') return [{ where: 'recipe', message: 'is not a recipe' }];
  if (r.version !== HELD_VERSION) bad('version', `must be ${HELD_VERSION}`);
  const one = (where, v, of) => { if (typeof v !== 'string' || !Object.hasOwn(of, v)) bad(where, `must be one of ${Object.keys(of).join(', ')}`); };
  const size = (where, v, k = where) => { const [lo, hi] = HELD_LIMITS[k]; if (!(typeof v === 'number' && v >= lo && v <= hi)) bad(where, `must be a number from ${lo} to ${hi}`); };
  if (!HELD_KINDS.includes(r.kind)) bad('kind', `must be one of ${HELD_KINDS.join(', ')}`);
  else if (r.kind === 'sword') { one('hilt', r.hilt, HILTS); one('blade', r.blade, BLADES); size('length', r.length); size('width', r.width); } else { one('head', r.head, HEADS); size('size', r.size); }
  one('look.finish', r.look?.finish, HANDLE_FINISHES);
  size('look.glow', r.look?.glow, 'glow');
  for (const k of HELD_COLORS) if (!/^#[0-9a-f]{6}$/i.test(r.look?.colors?.[k] ?? '')) bad(`look.colors.${k}`, 'must be a colour, #rrggbb');
  return out;
}
