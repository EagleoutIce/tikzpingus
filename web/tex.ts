// The model of the page and the TeX code for it. All keys, styles and colors come from tikzpingus.sty itself.
export type Penguin = { x: number; y: number; scale: number; flip: boolean; keys: Record<string, string> };
export type Scene = { name: string; width: number; left: number; bottom: number; code: string };
export type Item = { key: string; colors: string[]; flags: string[]; texts: string[] };
export type Part = { name: string; styles: Record<string, string[]>; colors: string[]; items: Item[] };

const WINGS = 'ice cream, lollipop, flower, present, flag, pride flag, german flag, snowball, basket, fish, magnifier, microphone, ' +
  'guitar, drum stick, laptop, vr-controller, sign post, broom, hammer, plank, cane, staff, hand cast, devil fork, sword, ' +
  'lightsaber, light-staff, horse';
// which styles, colors and items belong to a part; an item with + goes along with the others
const PARTS: [name: string, styles: string, colors: string, items: string][] = [
  ['head', 'hairstyle', 'body head, hairs color', 'hat, strawhat, cap, detective cap, conical hat, construction helmet, graduate, wool hat, ' +
    'deer hat, santa hat, witch hat, pumpkin-hat, jack o lantern, cake-hat, crown, princess crown, mitra, space helmet, +bunny ears, ' +
    '+devil horns, +halo, +head band, +headphone'],
  ['eyes', 'eyes', 'eyes color, eyes second color', '+blush, glasses, sun glasses, glasses round, sun glasses round, vr-headset, ' +
    '+eye patch left, +eye patch right, +monocle left, +monocle right, +eye frame'],
  ['bill', 'bill', 'bill color', '+santa beard, +mask, +vampire teeth'],
  ['neck', '', '', '+scarf, +tie, +bow tie, +medal, +rectmedal'],
  ['left wing', 'left wing', 'left wing color', WINGS.replace(/[\w -]+/g, (key) => key.trim() + ' left')],
  ['right wing', 'right wing', 'right wing color', WINGS.replace(/[\w -]+/g, (key) => key.trim() + ' right')],
  ['body', 'body type, size', 'body, body front', '+heart, +shirt, +second shirt, +pants, +belt, +cloak, +cape, +sheriff star, +devil wings, ' +
    '+glow, +cup, +drums, +banner, +bee, +rook, on horse, horse behind'],
  ['feet', 'feet', 'feet color', 'shoes, sneaker, flip-flops'],
];
export const together = (key: string) => PARTS.some((part) => part[3].split(', ').includes('+' + key));
const list = (text: string) => text.split(',').map((key) => key.replace('+', '').trim()).filter(Boolean);

export function readKeys(sty: string) {
  const text = sty.replace(/\\@lr\\space\s?/g, '§ ').replace(/\\@lr/g, '§');
  const find = (pattern: RegExp) => [...new Set(Array.from(text.matchAll(pattern), (m) => m[1].trim()))]
    .flatMap((key) => key.includes('§') ? [key.replace('§', 'left'), key.replace('§', 'right')] : [key]);
  const key = String.raw`(?:^|,)[ \t]*([a-z][\w§ -]*)\/`;
  return {
    items: find(RegExp(key + String.raw`\.code\s*=\s*\{?\\pingu@set@extra`, 'gm')),
    presets: find(RegExp(key + String.raw`\.(?:style|default)`, 'gm')),
    colors: find(RegExp(key + String.raw`\.code\s*=\s*\{?\\pingu@color\{`, 'gm')),
    colorNames: Object.fromEntries(Array.from(text.matchAll(RegExp(key + String.raw`\.code\s*=\s*\{?(?:\\pingu@set@extra\{[^}]*\}\{true\})?\\pingu@color\{([^}]*)\}`, 'gm')))
      .flatMap(([, k, name]) => ['left', 'right'].map((side) => [k.trim().replace('§', side), name.replace('§', side).replace(' ', '')]))),
    flags: find(RegExp(key + String.raw`\.is if`, 'gm')),
    texts: find(/(?:^|,)[ \t]*([\w§ -]+ text)\/\.code/gm),
    styles: (name: string) => [...new Set(Array.from(sty.matchAll(RegExp(String.raw`^\\@?pingu@${name}\{([\w -]+)\}`, 'gm')), (m) => m[1]))],
  };
}

export function readParts(sty: string): Part[] {
  const all = readKeys(sty), roots = [...all.items, ...PARTS.flatMap((part) => list(part[3]))];
  // the longest key that starts another one owns it: `glasses round fill` belongs to `glasses round`
  const owner = (key: string) => roots.filter((root) => key.startsWith(root + ' ')).sort((a, b) => b.length - a.length)[0];
  // cape=..., sun glasses=..., and the like set other items
  const base = (key: string) => key === 'cape' ? 'cloak' : key === 'horse behind' ? 'on horse' : key.replace(/^(pride|german) |^sun /, '');
  const styles: Record<string, string[]> = {
    hairstyle: ['normal', 'none'],
    eyes: [...all.styles('eyes@s'), 'none'],
    bill: [...all.styles('bill@s'), 'none'],
    'left wing': [...all.styles('wings@s'), 'none'],
    'right wing': [...all.styles('wings@s'), 'none'],
    'body type': [...all.styles('bodytype@add')],
    size: ['normal', 'small', 'large'],
    feet: [...all.styles('feet@s'), 'none'],
  };
  return PARTS.map(([name, kinds, colors, items]) => ({
    name,
    styles: Object.fromEntries(list(kinds).map((kind) => [kind, styles[kind]])),
    colors: list(colors),
    items: list(items).map((key) => {
      const of = (keys: string[]) => keys.filter((k) => owner(k) === base(key));
      return {
        key, colors: [...key === 'banner' ? [] : [key], ...of(all.colors)], texts: key === 'banner' ? [key] : of(all.texts),
        flags: of(all.flags).filter((flag) => /flip|donkey|reindeer|double|knot|bands|above|hatch/.test(flag) && flag !== 'pants bands'),
      };
    }),
  }));
}

// the part of an upright penguin at a point, in cm from the spot between its feet
export function partAt(x: number, y: number): string {
  const side = Math.abs(x);
  if (y < .26) return 'feet';
  if (side > .8 && y < 1.95) return x > 0 ? 'left wing' : 'right wing';
  if (side < .25 && y > 1.28 && y < 1.6) return 'bill';
  if (side < .62 && y > 1.5 && y < 2.05) return 'eyes';
  return y > 1.5 ? 'head' : y > 1.15 ? 'neck' : 'body';
}

const DEFAULTS: Record<string, string> = { size: 'normal' };
const escape = (text: string) => text.replace(/[^ -~]/g, '').replace(/[\\{}]/g, '').replace(/[%#&_$]/g, '\\$&').replace(/[\^~]/g, '\\$&{}');

// the options of \pingu; a value that is a color gets a name
function options(keys: Penguin['keys'], order: string[], color: (hex: string) => string) {
  return order.filter((key) => key in keys).concat(Object.keys(keys).filter((key) => !order.includes(key))).map((key) => {
    const value = keys[key];
    if (key === 'size') return value === DEFAULTS.size ? '' : value;
    if (!value) return key;
    if (value[0] === '#') return `${key}=${color(value)}`;
    return / text$|^banner$/.test(key) ? `${key}={${escape(value)}}` : `${key}=${value}`;
  }).filter(Boolean);
}

export const PREAMBLE = '\\documentclass[tikz,border=2mm]{standalone}\n\\usepackage{tikzpingus}\n';
const SHADOW = '\\begin{pgfonlayer}{background}\\fill[opacity=.16] (0,-.13) ellipse[x radius=1.03,y radius=.19];\\end{pgfonlayer}\n    ';
const round = (n: number) => +n.toFixed(2);

// the whole document; `around` fixes the page to 40cm by 40cm with the origin in its center
export function latexSource(penguins: Penguin[], scene: string, order: string[], around = false, shadows = !!scene): string {
  const colors = new Map<string, string>();
  const color = (hex: string) => colors.get(hex) ?? colors.set(hex, `color${colors.size + 1}`).get(hex)!;
  const [definitions, picture] = scene.split('%% picture\n');
  const body = penguins.map((p) => {
    let line = '', code = '\\pingu[anchor=south';
    for (const option of options(p.keys, order, color)) {
      if ((code + line + option).length - code.lastIndexOf('\n') > 100) { code += line + ',\n    '; line = option; } else line += ',' + option;
    }
    code += line + ']';
    const place = [(p.x || p.y) && `shift={(${round(p.x)},${round(p.y)})}`, p.scale !== 1 && `scale=${round(p.scale)}`, p.flip && 'xscale=-1']
      .filter(Boolean).join(',');
    if (shadows) code = SHADOW + code;
    return '  ' + (place ? `\\begin{scope}[${place}]\n    ${code}\n  \\end{scope}` : code) + '\n';
  }).join('');
  return PREAMBLE + (definitions ?? '') +
    [...colors].map(([hex, name]) => `\\definecolor{${name}}{HTML}{${hex.slice(1).toUpperCase()}}\n`).join('') +
    '\\begin{document}\n\\begin{tikzpicture}\n' + (around ? '  \\useasboundingbox (-20,-20) rectangle (20,20);\n' : '') +
    body + (picture ?? '') + (picture && !around ? '  \\pgfresetboundingbox \\useasboundingbox (scene.south west) rectangle (scene.north east);\n' : '') + '\\end{tikzpicture}\n\\end{document}\n';
}

// the file for the engine: its format has the preamble already; an uncompressed PDF is readable for svg.ts
export const engineSource = (source: string, readable: boolean) =>
  (readable ? '\\pdfcompresslevel=0 \\pdfobjcompresslevel=0 ' : '') + '\\webfadings\n' + source.replace(PREAMBLE, '');

// splits scenery.tex: each scene comes with only the pics that it uses
export function readScenes(file: string): Scene[] {
  const [head, pics, ...scenes] = file.split(/^%% /m);
  const entries: string[] = [];
  let depth = 0, entry = '';
  for (const line of pics.replace(/^pics\n/, '').split('\n')) {
    if (!line.trim() || (!depth && /^\s*%/.test(line))) continue;
    entry += line + '\n';
    for (const c of line) depth += c === '{' ? 1 : c === '}' ? -1 : 0;
    if (!depth) { entries.push(entry); entry = ''; }
  }
  const name = (code: string) => /pics\/([\w ]+)\//.exec(code)?.[1] ?? /^\s*([\w ]+)\//.exec(code)![1];
  return scenes.map((text) => {
    const [title, ...lines] = text.trimEnd().split('\n'), picture = lines.map((line) => `  ${line}\n`).join('');
    const used = new Set<string>();
    const add = (code: string) => {
      for (const e of entries) {
        if (used.has(e) || !RegExp(String.raw`(?:[{/]|\\pic.*\{|^|,)${name(e)}\s*[=}]`, 'm').test(code)) continue;
        used.add(e);
        add(e);
      }
    };
    // confetti and flowers pick a pic by a macro
    add(picture + [...picture.matchAll(/\/(tulip|daisy|bluebell|flower)/g)].map((m) => `{${m[1]}}`).join(''));
    const setting = (key: string, value: number) => +(RegExp(`${key}=(-?[\\d.]+)`).exec(/\{scenery\}(.*)/.exec(picture)![1])?.[1] ?? value);
    const width = setting('width', 8);
    const frame = head.replace(/^%.*\n/gm, '').replace(/ +%.*$/gm, '').trim().split('\n\n')
      .filter((block) => !/bunting/.test(block) || /bunting/.test(picture)).join('\n');
    return {
      name: title, width, left: setting('offset', 0) - width / 2, bottom: -.75 * width * setting('ground', .16),
      code: `\\usetikzlibrary{calc,positioning,shapes.symbols,decorations.markings}\n${frame}\n` +
        `\\tikzset{\n${entries.filter((e) => used.has(e)).join('')}}\n%% picture\n${picture}`,
    };
  });
}

// what the page starts with
export const DEFAULT: Penguin = { x: 0, y: 0, scale: 1, flip: false, keys: { 'body type': 'legacy', eyes: 'shiny', blush: '' } };
export const orderOf = (parts: Part[]) => ['body', ...parts.flatMap((part) => [...Object.keys(part.styles), ...part.colors,
  ...part.items.flatMap((item) => [item.key, ...item.flags, ...item.texts, ...item.colors])])].filter((key, i, all) => all.indexOf(key) === i);

// the previews of a part: a name, the keys, and the detail of the penguin to show, in pt of the page
const DETAILS: Record<string, number[]> = { // left, top, size in cm
  head: [-1.5, 3.6, 3], eyes: [-1, 2.6, 2], bill: [-1, 2.6, 2], neck: [-1.1, 2, 2.2], 'left wing': [-.3, 2.75, 3], body: [-1.65, 2.9, 3.3], feet: [-1.2, 1.5, 2.4],
};
export const fileName = (key: string, value = '') => `${key} ${value}`.trim().replace(/^right wing|^left wing/, 'wing').replace(/(?<!eye patch|monocle) (left|right)$/, '').replace(/\W+/g, '-');
export function thumbOf(part: Part) {
  const CM = 72 / 2.54, middle = 20.2 * CM;
  const add = (name: string, keys: Record<string, string>) => {
    const [x, y, size] = /horse/.test(name) ? [-3.6, 4.6, 7.2] : DETAILS[part.name];
    return { name, keys: { ...DEFAULT.keys, ...keys }, view: [middle + x * CM, middle - y * CM, size * CM, size * CM].map((v) => +v.toFixed(1)) };
  };
  return [
    ...Object.entries(part.styles).flatMap(([kind, values]) => values.map((value) => add(fileName(kind, value), { [kind]: value }))),
    ...part.items.map((item) => add(fileName(item.key), { [item.key]: '' })),
  ];
}
