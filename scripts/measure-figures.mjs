#!/usr/bin/env node
// The measurements of the published figures (the specification's assets/spec/figures.json; VRMX-A §5.1, D52): each is Spec with the
// figure's body values written into her, measured as spec.measurements.json was. test/figures.test.mjs checks that they still come out so.
//   node scripts/measure-figures.mjs [--check]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findSpecDir } from '../src/node/spec.js';
import { measureFigure } from '../src/edit/measure.js';

const dir = findSpecDir();
if (!dir) { console.error('spec.vrm was not found: set VRMXA_SPEC_DIR'); process.exit(2); }
const list = JSON.parse(readFileSync(join(dir, 'figures.json'), 'utf8')), spec = new Uint8Array(readFileSync(join(dir, 'spec.vrm')));
let stale = 0;
for (const f of list.figures) {
  if (!f.measurements || !Object.keys(f.body).length) continue; // Spec's own are spec.measurements.json
  const text = `${JSON.stringify(await measureFigure(spec, f), null, 1)}\n`, path = join(dir, f.measurements);
  if (process.argv.includes('--check')) { let same = false; try { same = readFileSync(path, 'utf8') === text; } catch { /* not there */ } if (!same) { stale++; console.error(`${f.measurements} is out of date`); } continue; }
  writeFileSync(path, text); console.log(path);
}
process.exit(stale ? 1 : 0);
