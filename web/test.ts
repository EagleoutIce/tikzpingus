import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT, OUTFITS, background, baseOf, colorsOf, engineSource, isCode, joinText, latexSource, orderOf, partAt, readKeys, readParts, readPosition, readScenes, splitText, thumbOf, writePosition } from './tex.ts';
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
  assert.ok(item('lightsaber left').flags.includes('lightsaber left glow') && item('tie').flags.includes('tie dots') && item('halo').positions!.includes('halo position'));
  assert.equal(keys.ids.icecreamleft, 'ice cream left');
  const wings = parts.find((part) => part.name === 'left wing')!.styles['left wing'];
  for (const wing of ['wave', 'stretch', 'push', 'arch', 'bend', 'guard']) assert.ok(wings.includes(wing), wing);
  for (const part of parts) for (const values of Object.values(part.styles)) assert.ok(values.length > 1 && values.includes('normal'), part.name);
});

test('flags replace each other, hats do not', () => {
  assert.equal(baseOf('pride flag left'), baseOf('german flag left'));
  assert.notEqual(baseOf('cap'), baseOf('hat'));
});

test('the outfits use keys of the package', () => {
  for (const [name, outfit] of Object.entries(OUTFITS)) for (const key of Object.keys(outfit)) assert.ok(order.includes(key), `${name}: ${key}`);
});

test('a hat keeps its position', () => {
  for (const value of Object.values(keys.positions)) assert.deepEqual(readPosition(writePosition(readPosition(value))), readPosition(value));
});

test('the names of the previews are unique', () => {
  const names = parts.filter((part) => part.name !== 'right wing').flatMap(thumbOf).map((thumb) => thumb.name);
  assert.equal(new Set(names).size, names.length);
});

test('the document names colors and can be turned, flipped and scaled', () => {
  const penguin = { ...DEFAULT, x: 1, y: -.5, scale: .5, rotate: 20, flip: true, shadow: true, says: 'Hi', keys: { hat: '#ff0010', 'left wing': 'wave', size: 'small', 'rook hatch': 'false' } };
  const source = latexSource([DEFAULT, penguin], undefined, order);
  assert.match(source, /\\definecolor\{color1\}\{HTML\}\{FF0010\}/);
  assert.match(source, /\\begin\{scope\}\[shift=\{\(1,-0\.5\)\},rotate=20,scale=0\.5,xscale=-1\]/);
  assert.match(source, /hat=color1,left wing=wave,small,rook hatch=false\]/);
  assert.match(source, /\\fill\[opacity=\.16\] \(1,/);
  assert.match(source, /rectangle callout/);
  assert.doesNotMatch(engineSource(source, false), /documentclass|usepackage/);
});

test('texts are TeX code only if asked and complete', () => {
  const text = (value: string, tex = true) => /medal text=(\{.*\})\]/.exec(latexSource([{ ...DEFAULT, tex, keys: { 'medal text': value } }], undefined, order))![1];
  assert.equal(text('\\textcolor{black}{1st}'), '{\\textcolor{black}{1st}}');
  assert.equal(text('\\textbf{x}', false), '{\\textbackslash{}textbf\\{x\\}}');
  assert.equal(text('5% & }\\x'), '{5\\% \\& \\}\\textbackslash{}x}');
  assert.equal(text('\\tiny\\color{#ff0000}a'), '{\\tiny\\color{color1}a}');
  assert.deepEqual([isCode('{'), isCode('\\input{x}'), isCode('$x^2$')], [false, false, true]);
  for (const value of ['a', '\\large a', '\\color{#123456}a']) { const { size, color, text } = splitText(value); assert.equal(joinText(size, color, text), value); }
});

test('the elements of a scene can be left out and get other colors', () => {
  const scenes = readScenes(read('scenery.tex'));
  assert.ok(scenes.length >= 12);
  for (const scene of scenes) {
    const names = scene.elements.map(({ name }) => name);
    assert.equal(new Set(names).size, names.length, scene.name);
    assert.ok(names.length > 1, scene.name);
  }
  const christmas = scenes.find(({ name }) => name === 'christmas')!;
  assert.match(background(christmas).code, /% christmas tree/);
  assert.doesNotMatch(background(christmas, ['christmas tree']).code, /christmas tree/);
  const stage = scenes.find(({ name }) => name === 'stage')!, lamp = colorsOf(stage.elements.find(({ name }) => name === 'spotlights')!)[0];
  assert.match(background(stage, [], 0, { [`spotlights ${lamp}`]: '#00ff00' }).code, /\{#00ff00\/\.12/);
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
