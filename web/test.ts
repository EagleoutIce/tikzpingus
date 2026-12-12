import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT, engineSource, latexSource, orderOf, partAt, readKeys, readParts, readScenes, thumbOf, together } from './tex.ts';
import { pdfToSvg } from './svg.ts';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const sty = read('../tex/tikzpingus.sty'), keys = readKeys(sty), parts = readParts(sty), order = orderOf(parts);
const items = parts.flatMap((part) => part.items);

test('each item of the package belongs to a part, and each item of the page exists', () => {
  assert.ok(keys.items.length > 100);
  const shown = new Set(items.map((item) => item.key));
  assert.deepEqual(keys.items.filter((key) => !shown.has(key)), []);
  assert.deepEqual([...shown].filter((key) => !keys.items.includes(key) && !keys.presets.includes(key)), []);
});

test('the keys of an item come with it', () => {
  const item = (key: string) => items.find((each) => each.key === key)!;
  assert.deepEqual(item('ice cream left').colors, ['ice cream left', ...['second', 'cone', 'waffle', 'cherry'].map((key) => `ice cream left ${key}`)]);
  assert.ok(item('horse right').flags.includes('horse right reindeer') && item('on horse').flags.includes('on horse reindeer'));
  assert.deepEqual(item('medal').texts, ['medal text']);
  for (const part of parts) for (const values of Object.values(part.styles)) assert.ok(values.length > 1 && values.includes('normal'), part.name);
});

test('one hat replaces another, a scarf does not', () => assert.deepEqual(['cap', 'hat', 'scarf', 'cape'].map(together), [false, false, true, true]));

test('the names of the previews are unique', () => {
  const names = parts.filter((part) => part.name !== 'right wing').flatMap(thumbOf).map((thumb) => thumb.name);
  assert.equal(new Set(names).size, names.length);
});

test('the document names colors and keeps texts harmless', () => {
  const penguin = { x: 1, y: -.5, scale: .5, flip: true, keys: { medal: '', 'medal text': '}\\x 5%', hat: '#ff0010', 'left wing': 'wave', size: 'small' } };
  const source = latexSource([DEFAULT, penguin], '', order);
  assert.match(source, /\\definecolor\{color1\}\{HTML\}\{FF0010\}/);
  assert.match(source, /\\begin\{scope\}\[shift=\{\(1,-0\.5\)\},scale=0\.5,xscale=-1\]/);
  assert.match(source, /hat=color1,medal,medal text=\{x 5\\%\},left wing=wave,small\]/);
  assert.doesNotMatch(engineSource(source, false), /documentclass|usepackage/);
});

test('a scene comes with the pics it uses, and no others', () => {
  const scenes = readScenes(read('scenery.tex'));
  assert.ok(scenes.length >= 12);
  for (const { name, code } of scenes) {
    const [definitions, picture] = code.split('%% picture\n'), defined = [...definitions.matchAll(/pics\/([\w ]+)\//g)].map((m) => m[1]);
    for (const [, pic] of picture.matchAll(/\\pic(?:\[[^\]]*\])?(?: \([\w ]+\))?(?: at \([^)]*(?:\([^)]*\))?[^)]*\))? \{([a-z ]+)/g)) assert.ok(defined.includes(pic), `${name}: ${pic}`);
  }
  assert.ok(!scenes[0].code.includes('igloo'));
});

test('a click finds the part', () => {
  const found = [[0, 2.5], [.4, 1.8], [0, 1.4], [0, 1.2], [1.1, 1], [-1.1, 1], [0, .7], [.4, .1]].map(([x, y]) => partAt(x, y));
  assert.deepEqual(found, ['head', 'eyes', 'bill', 'neck', 'left wing', 'right wing', 'body', 'feet']);
});

test('paths, clips, opacity, and groups become SVG', () => {
  const pdf = (content: string) => new TextEncoder().encode(['1 0 obj\n<< /pgf@ca.5 << /ca .5 >>\n>>\nendobj',
    '2 0 obj\n<< /Subtype /Form /Group << /S /Transparency >> /Matrix [1 0 0 1 1 0] >>\nstream\n0 0 2 2 re f\nendstream\nendobj',
    `3 0 obj\n<< >>\nstream\n${content}\nendstream\nendobj`, '4 0 obj\n<< /XObject << /Fm1 2 0 R >> >>\nendobj',
    '5 0 obj\n<< /Type /Page\n/Contents 3 0 R /Resources 4 0 R /MediaBox [0 0 20 20] >>\nendobj'].join('\n'));
  assert.match(pdfToSvg(pdf('1 0 0 rg q 2 0 0 2 0 0 cm 0 0 2 2 re f Q')), /<g fill="#ff0000">\n<path d="M0 20 4 20 4 16 0 16Z"\/>/);
  assert.match(pdfToSvg(pdf('0 0 4 4 re W n 1 1 2 2 re f')), /<clipPath id="p1" ><path d="M0 20 [^]*clip-path="url\(#p1\)"/);
  assert.match(pdfToSvg(pdf('/pgf@ca.5 gs /Fm1 Do')), /<g opacity="0.5">\n<g fill="#000000">\n<path d="M1 20 /);
  assert.throws(() => pdfToSvg(pdf('xx')), /operator xx/);
});
