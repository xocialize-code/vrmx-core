// The question a picture reader is asked (src/outfit/reading.js READING_QUESTION): it is the text the reader's scores
// were measured with, so its bytes are held here, and every word of its lists is one fromReading takes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { READING_QUESTION, fromReading, COLOUR_NAMES, PATTERN_TYPES, FIELDS, PRESETS, FAMILIES } from '../src/outfit/index.js';
import { LENGTH_BINS, SLEEVE_BINS } from '../src/outfit/levels.js';

// "kind, one of:\na, b (gloss), c" and "color (…), one of: a, b" → the names
const listOf = (name) => {
  const m = new RegExp(`^${name}[^\\n]*?one of:[ \\n]([^\\n]+)$`, 'm').exec(READING_QUESTION);
  assert.ok(m, `the question lists ${name}`);
  return m[1].split(/, (?![^(]*\))/).map((s) => s.trim()); // a gloss may hold a comma: "jacket (jacket, open at the front)"
};

test('the question is the measured one, byte for byte', () => {
  assert.equal(READING_QUESTION.length, 1320);
  assert.equal(createHash('sha256').update(READING_QUESTION).digest('hex'), '7b8c7606d3371ffc8447d0cc02a18c9919550be020fabbbe340e1e1cdf80d726');
  assert.ok(READING_QUESTION.endsWith('items.\n'));
});

test('every garment the question names is one a reading makes, with its gloss or without', () => {
  const kinds = listOf('kind');
  assert.equal(kinds.length, 21);
  for (const said of kinds) {
    const bare = said.replace(/\s*\(.*\)$/, '');
    assert.ok(PRESETS[bare] || FAMILIES[bare], `${bare} is a preset or a family`);
    for (const kind of [said, bare]) {
      const r = fromReading({ garments: [{ kind, color: 'blue' }] });
      assert.equal(r.recipes.length, 1, `"${kind}" makes a recipe`);
      assert.deepEqual(r.triggers, [], `"${kind}" raises no trigger`);
    }
  }
});

test('the question\'s colours, patterns and bins are the ones a reading takes', () => {
  assert.deepEqual(listOf('color'), Object.keys(COLOUR_NAMES));
  assert.deepEqual(listOf('pattern'), PATTERN_TYPES.filter((p) => p !== 'image'));
  assert.deepEqual(listOf('length'), [...LENGTH_BINS, 'n/a']);
  assert.deepEqual(listOf('sleeve'), [...SLEEVE_BINS, 'n/a']);
  assert.deepEqual(listOf('neckline'), [...FIELDS.neckline.values, 'n/a']);
});
