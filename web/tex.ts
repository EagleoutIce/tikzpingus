// The model of the page and the TeX code for it. All keys, styles and colors come from tikzpingus.sty itself.
export type Penguin = { x: number; y: number; scale: number; rotate: number; flip: boolean; shadow: boolean; says: string; where: string; tex: boolean; keys: Record<string, string> };
export type Element = { name: string; code: string };
export type Scene = { name: string; width: number; left: number; bottom: number; elements: Element[] };
export type Settings = { colors: string[]; flags: string[]; texts: string[]; numbers: string[]; positions?: string[] };
export type Item = Settings & { key: string };
export type Part = { name: string; styles: Record<string, string[]>; items: Item[]; own: Settings };

const WINGS = 'fire, water, earth, air, lightning, trail, fan, ring staff, ice cream, lollipop, flower, present, flag, pride flag, german flag, sign post, snowball, basket, fish, magnifier, microphone, ' +
  'guitar, drum stick, laptop, vr-controller, broom, hammer, plank, cane, staff, hand cast, devil fork, sword, lightsaber, light-staff, horse';
const wing = (side: string) => WINGS.replace(/[^,]+/g, (key) => `${key.trim()} ${side}`);
// which styles, settings and items belong to a part
const PARTS: [name: string, styles: string, settings: string, items: string][] = [
  ['presets', '', '', ':ghost, :ghost glow, :ghost parts, :devil, :mix, :fill, :line, :toast, :back, earth moss, water clan, fire clan, earth clan, air clan'],
  ['head', 'hairstyle', 'body head, hairs color', 'hat, strawhat, cap, detective cap, conical hat, construction helmet, graduate, wool hat, ' +
    'deer hat, santa hat, witch hat, pumpkin-hat, jack o lantern, cake-hat, crown, princess crown, mitra, space helmet, bunny ears, ' +
    'devil horns, halo, head band, headphone, topknot, marks'],
  ['eyes', 'eyes, left eye, right eye', 'eyes color, eyes second color', 'blush, glasses, sun glasses, glasses round, sun glasses round, vr-headset, ' +
    'eye patch left, eye patch right, monocle left, monocle right, eye frame'],
  ['bill', 'bill', 'bill color, bill above', 'santa beard, mask, vampire teeth'],
  ['neck', '', '', 'scarf, tie, bow tie, medal, gold medal, silver medal, bronze medal, rectmedal, beads'],
  ['left wing', 'left wing', 'left wing color, left wing item flip, left wing item angle', wing('left')],
  ['right wing', 'right wing', 'right wing color, right wing item flip, right wing item angle', wing('right')],
  ['body', 'body type, size', 'body, body front, belly text', 'heart, shirt, second shirt, pants, belt, cloak, cape, robe, mantle, water arch, water curl, wind swirl, fire aura, water aura, fire floor, water floor, air floor, earth floor, earth aura, lightning aura, sheriff star, devil wings, ' +
    'glow, cup, drums, banner, bee, rook, on horse, horse behind'],
  ['feet', 'feet', 'feet color, feet front', 'shoes, sneaker, flip-flops'],
];
const list = (text: string) => text.split(',').map((key) => key.trim()).filter(Boolean);
// cape=..., sun glasses=..., and the like set other items
export const baseOf = (key: string) => key === 'cape' ? 'cloak' : key === 'horse behind' ? 'on horse' : key.replace(/^(pride|german|gold|silver|bronze) |^sun /, '');
export const isText = (key: string) => /( text| star content)$|^(banner|says)$|^(sign post|hand cast) \w+$|^\w+ medal$/.test(key);
const NO_COLOR = /^:(ghost|line|toast|back)|^(pride|german) flag/;

export function readKeys(sty: string) {
  // the effects (fire aura, ...) have the same keys, a command of the package creates them
  const effect = sty.match(/\\def\\pingu@create@effect[^{]*\{([\s\S]*?)\n% #1 layer/)?.[1] ?? '';
  const effects = Array.from(sty.matchAll(/^\\pingu@create@effect\{(\w+)\}\{([\w ]+)\}\{([^}]*)\}/gm), ([, id, name, color]) =>
    effect.replaceAll('##1', '\0').replaceAll('#1', id).replaceAll('#2', name).replaceAll('#3', color).replaceAll('\0', '#1'));
  const text = [sty, ...effects].join('\n').replace(/\\@lr\\space\s?/g, '§ ').replace(/\\@lr/g, '§');
  const both = (key: string) => key.includes('§') ? [key.replaceAll('§', 'left'), key.replaceAll('§', 'right')] : [key];
  const pairs = (pattern: RegExp) => Array.from(text.matchAll(pattern)).flatMap(([, key, value]) => both(key.trim()).map((k, i) => [k, both(value.trim())[i] ?? value.trim()]));
  const find = (pattern: RegExp) => [...new Set(Array.from(text.matchAll(pattern), (m) => m[1].trim()).flatMap(both))];
  const key = String.raw`(?:^|[,{])[ \t]*(:?[a-z][\w§ -]*)\/`;
  const number = /(?:^|[{,])\s*([a-z][\w§ -]* (?:[xy]?shift|raise|angle|bend|length|size|opacity|scale|width|height|thick|radius))\s*=\s*(-?(?:\d+\.?\d*|\.\d+)(?:mm|cm|pt)?)(?=[,}\s%])/gm;
  return {
    items: find(RegExp(key + String.raw`\.code\s*=\s*\{?\\pingu@set@extra`, 'gm')),
    ids: Object.fromEntries(pairs(RegExp(key + String.raw`\.code\s*=\s*\{?\\pingu@set@extra\{([^}]*)\}`, 'gm')).reverse().map(([k, id]) => [id, k])),
    presets: find(RegExp(key + String.raw`\.(?:style|default|code)`, 'gm')),
    all: find(RegExp(key + String.raw`\.(?:code|style|is if|forward to)`, 'gm')).sort(),
    colors: find(RegExp(key + String.raw`\.code\s*=\s*\{?\\pingu@color\{`, 'gm')),
    // some keys set several colors, the first one stands for them
    colorNames: Object.fromEntries([['body', 'body@main'], ['hairs color', 'hair@a'], ['eyes color', 'eye@left'], ['eyes second color', 'eye@second@left'], ['feet color', 'foot@left'],
      ['left wing color', 'left@wing'], ['right wing color', 'right@wing'], ['bill color', 'bill'], ...pairs(RegExp(key + String.raw`\.code\s*=\s*\{?(?:\\pingu@set@extra\{[^}]*\}\{true\})?\\pingu@color\{([^}]*)\}`, 'gm'))
      .map(([k, name]) => [k, name.replace(' ', '')])]),
    flags: Object.fromEntries(pairs(RegExp(key + String.raw`\.is if\s*=\s*([\w@§ ]+)`, 'gm')).map(([k, name]) => [k, name.replace(' ', '')])),
    numbers: Object.fromEntries(pairs(number)),
    // where a hat sits: <angle>:(<x>,<y>){<scale>}, the last one is the default
    positions: Object.fromEntries(Array.from(text.matchAll(/([a-z][\w -]* position)\s*=\s*\{(-?[\d.]+:\(-?[\d.]+(?:mm|cm)?,-?[\d.]+(?:mm|cm)?\)\{?[\d.]+\}?)\}/g), (m) => [m[1].trim(), m[2]])),
    texts: find(/(?:^|,)[ \t]*([\w§ -]+ (?:text|star content))\/\.code/gm),
    // wings with a bend have their own command
    styles: (name: string) => [...new Set(Array.from(sty.matchAll(RegExp(String.raw`^\\@?pingu@${name.replace('wings@s', 'wings@(?:s|curved)')}\{([\w -]+)\}`, 'gm')), (m) => m[1]))],
  };
}

export function readParts(sty: string): Part[] {
  const all = readKeys(sty), roots = [...all.items, ...PARTS.flatMap((part) => list(part[3]))];
  // the longest key that starts another one owns it: `glasses round fill` belongs to `glasses round`
  const owner = (key: string) => roots.filter((root) => key.startsWith(root + ' ')).sort((a, b) => b.length - a.length)[0];
  const styles: Record<string, string[]> = {
    hairstyle: ['normal', 'none'],
    eyes: [...all.styles('eyes@s'), 'none'],
    'left eye': [...all.styles('eyes@s'), 'none'],
    'right eye': [...all.styles('eyes@s'), 'none'],
    bill: [...all.styles('bill@s'), 'none'],
    'left wing': [...all.styles('wings@s'), 'none'],
    'right wing': [...all.styles('wings@s'), 'none'],
    'body type': [...all.styles('bodytype@add')],
    size: ['normal', 'small', 'large'],
    feet: [...all.styles('feet@s'), 'none'],
  };
  // these styles are switches as well
  const switches = all.presets.filter((key) => /^tie (dots|stripes)$| no (stripes|buttons)$| with knob$/.test(key));
  const flags = [...Object.keys(all.flags).filter((key) => !/ has /.test(key)), ...switches];
  // the package has these options, but its drawings do not use them
  const numbers = Object.keys(all.numbers).filter((key) => !/^(magnifier \w+ handle shift|(microphone|drum stick) \w+ [xy]shift|(princess )?crown back bend|construction helmet extra height)$/.test(key));
  return PARTS.map(([name, kinds, settings, items]) => {
    const own = list(settings), of = (keys: string[], key: string) => keys.filter((k) => owner(k) === baseOf(key) && k !== key);
    return {
      name,
      styles: Object.fromEntries(list(kinds).map((kind) => [kind, styles[kind]])),
      own: { flags: own.filter((key) => key in all.flags), numbers: own.filter((key) => / angle$/.test(key)), texts: own.filter(isText),
        colors: own.filter((key) => !(key in all.flags) && !/ angle$/.test(key) && !isText(key)) },
      items: list(items).map((key) => ({
        key, colors: [...isText(key) || NO_COLOR.test(key) ? [] : [key], ...of(all.colors, key).filter((k) => !/^vr-controller \w+ second shade$/.test(k))], texts: [...isText(key) ? [key] : [], ...isText(key) && !/banner/.test(key) ? [] : of(all.texts, key)],
        flags: key === 'cape' ? [] : of(flags, key), numbers: [.../^:ghost/.test(key) ? [key] : [], ...of(numbers, key)], positions: of(Object.keys(all.positions), key),
      })),
    };
  });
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

// `-9:(1mm,2mm){1.2}` as angle, x and y in mm, and scale
export function readPosition(value: string): number[] {
  const [, angle, x, xUnit, y, yUnit, scale] = /^(-?[\d.]+):\((-?[\d.]+)(mm|cm)?,(-?[\d.]+)(mm|cm)?\)\{?([\d.]+)\}?$/.exec(value)!;
  return [+angle, +x * (xUnit === 'cm' ? 10 : 1), +y * (yUnit === 'cm' ? 10 : 1), +scale].map(round);
}
export const writePosition = ([angle, x, y, scale]: number[]) => `${round(angle)}:(${round(x)}mm,${round(y)}mm){${round(scale)}}`;

export const SIZES = ['tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large', 'LARGE', 'huge', 'Huge'];
// a text may start with a size and a color: \large\color{#ff0000}text
export function splitText(value: string) {
  const [, size = '', color = '', text = ''] = RegExp(`^(?:\\\\(${SIZES.join('|')})(?![a-zA-Z]) ?)?(?:\\\\color\\{(#[\\da-fA-F]{6})\\})?([^]*)$`).exec(value)!;
  return { size, color, text };
}
export const joinText = (size: string, color: string, text: string) => `${size && '\\' + size}${color && `\\color{${color}}`}${size && !color && text ? ' ' : ''}${text}`;

// TeX code is fine if its braces match and it stays in the drawing
export function isCode(text: string) {
  let depth = 0;
  for (const [c] of text.matchAll(/\\[^]|[{}]/g)) if ((depth += c === '{' ? 1 : c === '}' ? -1 : 0) < 0) return false;
  return !depth && !/\\$|\^\^|(^|[^\\])%|\\(write|open|read|input|include|immediate|special|pdf|catcode|csname|end|begin\s*\{document|loop|def|let|batchmode|errorstop)/.test(text);
}
const escape = (text: string, tex: boolean) => {
  const plain = text.replace(/[^ -~À-ÖØ-öø-ÿ]/g, '');
  if (tex && /[\\$]/.test(plain) && isCode(plain) && plain.replace(/\\\$/g, '').split('$').length % 2) return plain;
  return plain.replace(/[\\{}<>|^~%#&_$]/g, (c) => ({ '\\': '\\textbackslash{}', '<': '\\textless{}', '>': '\\textgreater{}', '|': '\\textbar{}', '^': '\\^{}', '~': '\\~{}' })[c] ?? '\\' + c);
};

type Color = (hex: string) => string;
const texOf = (value: string, tex: boolean, color: Color) => {
  const { size, color: hex, text } = splitText(value);
  return joinText(size, hex && color(hex), escape(text, tex));
};

// the options of \pingu; a value that is a color gets a name
function options(p: Penguin, order: string[], color: Color) {
  const { keys } = p;
  return order.filter((key) => key in keys).concat(Object.keys(keys).filter((key) => !order.includes(key))).flatMap((key) => {
    const value = keys[key];
    if (key === 'size') return value === 'normal' ? [] : value;
    if (!value) return key;
    if (value[0] === '#') return `${key}=${key === ':mix' ? '50!' : ''}${color(value)}`;
    if (key === 'banner') {
      const { size, text } = splitText(value);
      return [...size ? [`banner font=\\bfseries\\${size}`] : [], `banner={${escape(text, p.tex)}}`];
    }
    if (isText(key)) return `${key}={${p.flip ? '\\reflectbox{' : ''}${texOf(value, p.tex, color)}${p.flip ? '}' : ''}}`;
    return /[,=\s]/.test(value) && value[0] !== '{' ? `${key}={${value}}` : `${key}=${value}`;
  });
}

// keys and values that others put into a link, or somebody types
export const isOption = (key: string, value: string) => /^[:\w][\w .\/-]*$/.test(key) && (isText(key) || isCode(value));

export const PREAMBLE = '\\documentclass[tikz,border=2mm]{standalone}\n\\usepackage{tikzpingus}\n';
const CALLOUT = '\\usetikzlibrary{shapes.callouts}\n';
const round = (n: number) => +n.toFixed(2);

// what a penguin says, above its head or in a bubble next to it; it stays upright and readable
function says({ x, y, scale, rotate, flip, says, where, tex }: Penguin, color: Color) {
  const side = flip ? -1 : 1, a = rotate / 180 * Math.PI, [c, s] = [Math.cos(a), Math.sin(a)];
  const at = (dx: number, dy: number) => `(${round(x + scale * (c * dx - s * dy))},${round(y + scale * (s * dx + c * dy))})`;
  const style = 'align=center,font=\\sffamily' + (scale !== 1 ? `,scale=${round(scale)}` : ''), text = `{${texOf(says, tex, color)}};\n`;
  if (where === 'below') return `  \\node[${style},below] at ${at(0, -.15)} ${text}`;
  if (where === 'above') return `  \\node[${style},above] at ${at(0, 2.8)} ${text}`;
  return `  \\node[${style},anchor=south ${flip ? 'east' : 'west'},rectangle callout,callout absolute pointer={${at(side * .75, 2.1)}},\n` +
    `    draw=black!60,fill=white,rounded corners=1.5mm,inner sep=2mm] at ${at(side * .95, 2.35)} ${text}`;
}

// the whole document; `around` fixes the page to 40cm by 40cm with the origin in its center
export function latexSource(penguins: Penguin[], scene: { frame: string; code: string } | undefined, order: string[], around = false): string {
  const colors = new Map<string, string>();
  const color = (hex: string) => colors.get(hex) ?? colors.set(hex, `color${colors.size + 1}`).get(hex)!;
  const body = penguins.map((p) => {
    let line = '', code = '\\pingu[anchor=south';
    for (const option of options(p, order, color)) {
      if ((code + line + option).length - code.lastIndexOf('\n') > 100) { code += line + ',\n    '; line = option; } else line += ',' + option;
    }
    code += line + ']';
    const place = [(p.x || p.y) && `shift={(${round(p.x)},${round(p.y)})}`, p.rotate && `rotate=${round(p.rotate)}`, p.scale !== 1 && `scale=${round(p.scale)}`, p.flip && 'xscale=-1']
      .filter(Boolean).join(',');
    const shadow = p.shadow ? `  \\begin{pgfonlayer}{background}\\fill[opacity=.16] (${round(p.x)},${round(p.y - .13 * p.scale)}) ellipse[x radius=${round(1.03 * p.scale)},y radius=${round(.19 * p.scale)}];\\end{pgfonlayer}\n` : '';
    return shadow + '  ' + (place ? `\\begin{scope}[${place}]\n    ${code}\n  \\end{scope}` : code) + '\n' + (p.says ? says(p, color) : '');
  }).join('');
  const back = scene?.code.replace(/#[\da-f]{6}/gi, color) ?? '';
  return PREAMBLE + (penguins.some((p) => p.says && p.where === 'bubble') ? CALLOUT : '') +
    [...colors].map(([hex, name]) => `\\definecolor{${name}}{HTML}{${hex.slice(1).toUpperCase()}}\n`).join('') +
    '\\begin{document}\n\\begin{tikzpicture}\n' + (around ? '  \\useasboundingbox (-20,-20) rectangle (20,20);\n' : scene?.frame ?? '') +
    back + body + '\\end{tikzpicture}\n\\end{document}\n';
}

// the file for the engine: its format has the preamble already; an uncompressed PDF is readable for svg.ts; marks name the items
export const engineSource = (source: string, readable: boolean, marks?: string) =>
  (readable ? '\\pdfcompresslevel=0 \\pdfobjcompresslevel=0 ' : '') + (marks === undefined ? '' : `\\webmarkstrue\\def\\webreport{${marks}}`) + '\\webfadings\n' + source.replace(/\\documentclass(\[[^\]]*\])?\{\w+\}|\\usepackage(\[[^\]]*\])?\{(tikzpingus|tikz)\}/g, '');

// splits scenery.tex into the scenes and their elements
export const readScenes = (file: string): Scene[] => file.split(/^%% /m).slice(1).map((text) => {
  const [head, ...parts] = text.trimEnd().split(/\n% /), [, name, width, x, ground] = /^(.*?) ([\d.]+) ([\d.]+) ([\d.]+)$/.exec(head)!;
  return { name, width: +width, left: -x * +width, bottom: -.75 * +width * +ground, elements: parts.map((part) => {
    const end = part.indexOf('\n');
    return { name: part.slice(0, end), code: part.slice(end + 1) };
  }) };
});

// the colors in the code of an element, each can be replaced by another one
const NAME = '(?:pingu@)?(?:red|blue|green|yellow|purple|orange|brown|black|white|gray|cyan|magenta)';
const COLORS = () => RegExp(`(?<![\\w\\\\@!])${NAME}(?:!\\d+(?:!${NAME})?)*(?![\\w@])`, 'g');
export const colorsOf = (e: Element) => [...new Set(Array.from(e.code.matchAll(COLORS()), (m) => m[0]))];

// a scene without the elements that are hidden, and with other colors: `sun yellow!80!orange` to #ff0000
export function background(scene: Scene, hidden: string[] = [], corners = 8, tints: Record<string, string> = {}) {
  const { width, left, bottom, elements } = scene, height = .75 * width;
  return {
    frame: `  \\useasboundingbox (${round(left)},${round(bottom)}) rectangle (${round(left + width)},${round(bottom + height)});\n`,
    // the penguins are below the main layer
    code: `  \\begin{pgfonlayer}{very-background}\\begin{scope}[shift={(${round(left)},${round(bottom)})},x=${width}cm,y=${round(height)}cm]\n` +
      `    \\clip${corners ? `[rounded corners=${corners}pt]` : ''} (0,0) rectangle (1,1);\n` +
      elements.filter((e) => !hidden.includes(e.name)).map((e) => `    % ${e.name}\n${e.code.replace(COLORS(), (old) => tints[`${e.name} ${old}`] ?? old).replace(/^/gm, '    ')}\n`).join('') + '  \\end{scope}\\end{pgfonlayer}\n',
  };
}

// what the page starts with
export const DEFAULT: Penguin = { x: 0, y: 0, scale: 1, rotate: 0, flip: false, shadow: false, says: '', where: 'bubble', tex: true, keys: { 'body type': 'legacy', eyes: 'shiny' } };
// the fill of everything comes first and what changes the whole penguin last
export const orderOf = (parts: Part[]) => {
  const all = parts.flatMap(({ styles, own, items }) => [...Object.keys(styles), ...own.colors, ...own.flags, ...own.texts, ...own.numbers,
    ...items.map((item) => item.key), ...items.flatMap((item) => [...item.flags, ...item.texts, ...item.colors, ...item.numbers, ...item.positions ?? []])]);
  const late = (key: string) => key[0] === ':' && key !== ':fill';
  return ['body', ':fill', ...all.filter((key) => !late(key)), ...all.filter(late)].filter((key, i, keys) => keys.indexOf(key) === i);
};

// complete penguins to start from
const L = { 'body type': 'legacy' };
export const OUTFITS: Record<string, Record<string, string>> = {
  classic: { ...DEFAULT.keys },
  santa: { ...L, eyes: 'shiny', blush: '', 'santa hat': '', 'santa beard': '', 'left wing': 'hug', 'present left': '' },
  pirate: { ...L, eyes: 'shiny', 'eye patch left': '', bill: 'open', 'left wing': 'wave', 'head band': '', cape: '#5c3a2e', belt: '#1b1b1b', 'sword left': '' },
  king: { ...L, eyes: 'shiny', crown: '', cape: '#b3262e', 'staff left': '', 'left wing': 'wave', medal: '' },
  princess: { ...L, eyes: 'shiny', blush: '', 'princess crown': '', heart: '', 'right wing': 'wave', 'flower left': '' },
  wizard: { ...L, eyes: 'shiny', 'witch hat': '', cloak: '#4b2e83', 'glasses round': '', 'staff left': '', 'left wing': 'wave' },
  jedi: { ...L, eyes: 'shiny', cloak: '#7a5a3c', 'lightsaber left': '#2fbf4f', 'left wing': 'wave' },
  graduate: { ...L, eyes: 'shiny', glasses: '', graduate: '', tie: '', 'tie stripes': '' },
  builder: { ...L, eyes: 'wink', 'construction helmet': '', pants: '#2f62a8', 'pants bands': 'true', 'hammer left': '', 'left wing': 'wave' },
  detective: { ...L, eyes: 'shiny', 'detective cap': '', 'magnifier left': '', cloak: '#8a7350', 'left wing': 'wave' },
  champion: { ...L, eyes: 'wink', 'gold medal': '1', 'head band': '', 'left wing': 'raise', 'right wing': 'raise', sneaker: '' },
  musician: { ...L, eyes: 'wink', 'sun glasses': '', headphone: '', 'guitar right': '', 'left wing': 'grab', 'right wing': 'grab' },
  singer: { ...L, eyes: 'shiny', bill: 'open', 'right wing': 'grab', 'microphone right': '', shoes: '#f4305d', heart: '', 'wool hat': '#c3264a' },
  drummer: { ...L, eyes: 'wink', 'right wing': 'wave', 'left wing': 'hug', drums: '', 'drum stick left': '', 'drum stick right': '', 'flip-flops': '', tie: '#f4305d', 'conical hat': '' },
  guitarist: { ...L, eyes: 'wink', blush: '', 'left wing': 'grab', 'right wing': 'grab', 'guitar right': '', 'right wing item angle': '20', sneaker: '', 'bow tie': '#fda30d', headphone: '#30a1f7' },
  astronaut: { ...L, eyes: 'shiny', blush: '', 'space helmet': '', 'flag left': '', 'left wing': 'wave' },
  party: { ...L, eyes: 'shiny', blush: '', 'conical hat': '', 'bow tie': '', 'left wing': 'grab', 'right wing': 'grab', cup: '#f28c28' },
  winter: { ...L, eyes: 'shiny', blush: '', 'wool hat': '', scarf: '', 'snowball left': '' },
  beach: { ...L, strawhat: '', 'sun glasses': '', 'flip-flops': '', 'ice cream left': '' },
  devil: { ...L, eyes: 'devil', ':devil': '', 'devil wings': '', 'devil fork left': '' },
  'water clan': { eyes: 'shiny', 'water clan': '', topknot: '', 'left wing': 'bend', 'right wing': 'bend', 'water curl': '' },
  'fire clan': { eyes: 'angry', 'fire clan': '', topknot: '', 'topknot emblem': '', 'left wing': 'bend', 'right wing': 'guard', 'fire left': '', 'fire floor': '' },
  'earth clan': { 'earth clan': '', 'conical hat': '', 'left wing': 'wave', 'earth left': '', 'earth left moss': '' },
  'air clan': { eyes: 'wink', 'air clan': '', beads: '', marks: '', 'left wing': 'raise', 'air left': '' },
  ghost: { ...L, eyes: 'shiny', ':ghost': '', halo: '', 'left wing': 'raise', 'right wing': 'raise' },
};

// the previews of a part: a name, the keys, and the detail of the penguin to show, in pt of the page
const DETAILS: Record<string, number[]> = { // left, top, size in cm
  presets: [-1.9, 3.5, 3.8], outfits: [-2.2, 4, 4.4], head: [-1.5, 3.6, 3], eyes: [-1, 2.6, 2], bill: [-1, 2.6, 2], neck: [-1.1, 2, 2.2], 'left wing': [-.3, 2.75, 3], body: [-1.65, 2.9, 3.3], feet: [-1.2, 1.5, 2.4],
};
export const fileName = (key: string, value = '') => `${key} ${value}`.trim().replace(/^:/, 'all ').replace(/^right wing|^left wing/, 'wing').replace(/(?<!eye patch|monocle) (left|right)$/, '').replace(/\W+/g, '-');
export const firstValue = (key: string) => key === 'banner' ? 'tikzpingus' : /^sign post/.test(key) ? 'Hello' : /^hand cast/.test(key) ? 'X' : / medal$/.test(key) ? { gold: '1', silver: '2', bronze: '3' }[key.split(' ')[0]]! : '';
export function thumbOf(part: Part) {
  const CM = 72 / 2.54, middle = 20.2 * CM;
  const add = (name: string, keys: Record<string, string>, detail = part.name) => {
    const [x, y, size] = /horse/.test(name) ? [-3.6, 4.6, 7.2] : DETAILS[detail];
    return { name, keys, view: [middle + x * CM, middle - y * CM, size * CM, size * CM].map((v) => +v.toFixed(1)) };
  };
  return [
    ...part.name === 'presets' ? Object.entries(OUTFITS).map(([name, keys]) => add('outfit-' + name, keys, 'outfits')) : [],
    ...Object.entries(part.styles).filter(([kind]) => !/^(left|right) eye$/.test(kind)).flatMap(([kind, values]) => values.map((value) => add(fileName(kind, value), { ...DEFAULT.keys, [kind]: value }))),
    ...part.items.map((item) => add(fileName(item.key), { ...DEFAULT.keys, [item.key]: firstValue(item.key) })),
  ];
}
