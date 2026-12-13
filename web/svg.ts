// Converts an uncompressed PDF of pdfTeX to SVG. It knows what the penguins and the backgrounds need, not all of PDF.
import { readFont } from './type1.ts';

type Matrix = number[];
const multiply = ([a, b, c, d, e, f]: Matrix, [A, B, C, D, E, F]: Matrix): Matrix =>
  [a * A + b * C, a * B + b * D, c * A + d * C, c * B + d * D, e * A + f * C + E, e * B + f * D + F];
const round = (n: number) => +n.toFixed(3);
const hex = (rgb: number[]) => '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
const gray = ([g]: number[]) => hex([g, g, g]);
const cmyk = ([c, m, y, k]: number[]) => hex([c, m, y].map((v) => (1 - v) * (1 - k)));
const numbers = (text = '') => (text.match(/[-+]?(\d+\.?\d*|\.\d+)/g) ?? []).map(Number);

// the few PostScript operators of a functional shading
function calculate(code: string, stack: number[]) {
  const two: Record<string, (a: number, b: number) => number> = { add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b, div: (a, b) => a / b };
  for (const t of code.match(/[^\s{}]+/g) ?? []) {
    if (two[t]) { const b = stack.pop()!; stack.push(two[t](stack.pop()!, b)); }
    else if (t === 'neg') stack.push(-stack.pop()!);
    else if (t === 'exch') stack.push(...stack.splice(-2).reverse());
    else if (t === 'copy') { const n = stack.pop()!; stack.push(...stack.slice(-n)); }
    else if (t === 'roll') {
      const by = stack.pop()!, part = stack.splice(-stack.pop()!), at = ((-by % part.length) + part.length) % part.length;
      stack.push(...part.slice(at), ...part.slice(0, at));
    } else stack.push(+t);
  }
  return stack;
}

// `prefix` keeps the ids of several pictures in one page apart; `view` replaces the box of the page
export function pdfToSvg(bytes: Uint8Array, prefix = 'p', view?: number[], index = 0): string {
  const pdf = new TextDecoder('latin1').decode(bytes);
  const at = new Map(Array.from(pdf.matchAll(/(?<=^|\n)(\d+) 0 obj\s/g), (m) => [m[1], m.index + m[0].length]));
  const object = (id = '') => at.has(id) ? pdf.slice(at.get(id), pdf.indexOf('endobj', at.get(id))) : '';
  const all = [...at.keys()];
  const forms = new Map(Array.from(pdf.matchAll(/(\/Fm\d+) (\d+) 0 R/g), (m) => [m[1], m[2]]));
  const states = new Map(Array.from(pdf.matchAll(/(\/pgf[\w@.]+) << (.*?)>>(?= ?(?:\/pgf|>>|\n))/g), (m) => [m[1], m[2]]));
  const patterns = new Map(Array.from(pdf.matchAll(/(\/pgfpat\w+) (\d+) 0 R/g), (m) => [m[1], m[2]]));
  const fontIds = new Map(Array.from(pdf.matchAll(/(\/F\d+) (\d+) 0 R/g), (m) => [m[1], m[2]]));
  const page = all.map(object).filter((o) => /\/Type \/Page\b/.test(o))[index] ?? '';
  const [left, bottom, right, top] = numbers(/\/MediaBox \[([^\]]*)\]/.exec(page)?.[1]);
  const base: Matrix = [1, 0, 0, -1, -left, top];

  const fonts = new Map<string, { width: (code: number) => number; path: (code: number) => string }>();
  const font = (name: string) => {
    if (!fonts.has(name)) {
      const dict = object(fontIds.get(name)), ref = (key: string, from = dict) => RegExp(`/${key} (\\d+) 0 R`).exec(from)?.[1];
      const id = ref('FontFile', object(ref('FontDescriptor')))!, start = pdf.indexOf('stream', at.get(id)) + 7;
      const { codes, outline } = readFont(bytes.subarray(start, pdf.indexOf('endstream', start)));
      let code = 0;
      for (const [, n, glyph] of object(ref('Encoding')).matchAll(/(\d+)|\/(?!Type|Encoding|Differences)([\w.]+)/g)) if (n) code = +n; else codes.set(code++, glyph);
      const first = +(/\/FirstChar (\d+)/.exec(dict)?.[1] ?? 0), widths = numbers(/\[([^\]]*)/.exec(object(ref('Widths')))?.[1]);
      fonts.set(name, { width: (c) => widths[c - first] ?? 0, path: (c) => outline(codes.get(c) ?? '') });
    }
    return fonts.get(name)!;
  };

  let count = 0;
  const defs: string[] = [];
  const define = (tag: string, attributes: string, content: string) => {
    const id = `${prefix}${++count}`;
    defs.push(`<${tag} id="${id}" ${attributes}>${content}</${tag}>\n`);
    return `url(#${id})`;
  };

  const initial = { fill: '#000000', stroke: '#000000', width: 1, cap: 0, join: 0, dash: [] as number[], ca: 1, CA: 1, clip: '', mask: '', matrix: [1, 0, 0, 1, 0, 0] };
  function run(id: string | undefined, inherited: typeof initial, plain = false): string {
    const [dict, content] = object(id).split(/\bstream\r?\n/);
    if (!content || dict.includes('/Filter')) throw new Error('This PDF cannot be converted to SVG.');
    const own = !plain && /\/Matrix \[([^\]]*)\]/.exec(dict);
    let state = { ...inherited, matrix: own ? multiply(numbers(own[1]), inherited.matrix) : inherited.matrix };
    const stack: typeof state[] = [];
    const marks: string[] = []; // the items that are being drawn, see pack.ts
    let svg = '', group = '', path = '', args: string[] = [], rule = '', face = '', size = 1, line: Matrix = [], cursor: Matrix = [];

    const put = (element: string, attributes = '') => {
      attributes += (state.clip && ` clip-path="${state.clip}"`) + (state.mask && ` mask="${state.mask}"`) + (marks.length ? ` data-item="${marks.at(-1)}"` : '');
      if (attributes !== group) svg += (group && '</g>\n') + (attributes && `<g${attributes}>\n`);
      group = attributes;
      svg += element + '\n';
    };
    const points = (v: number[], [a, b, c, d, e, f] = state.matrix) => {
      const out = [];
      for (let i = 0; i < v.length; i += 2) out.push(round(a * v[i] + c * v[i + 1] + e), round(b * v[i] + d * v[i + 1] + f));
      return out.join(' ');
    };
    const paint = (fill: boolean, stroke: boolean, even = false) => {
      const [a, b, c, d] = state.matrix, scale = Math.sqrt(Math.abs(a * d - b * c));
      let attributes = ` fill="${fill ? state.fill : 'none'}"`;
      if (even) attributes += ' fill-rule="evenodd"';
      if (fill && state.ca !== 1) attributes += ` fill-opacity="${state.ca}"`;
      if (stroke) {
        attributes += ` stroke="${state.stroke}" stroke-width="${round(state.width * scale)}"` +
          ` stroke-linecap="${['butt', 'round', 'square'][state.cap]}" stroke-linejoin="${['miter', 'round', 'bevel'][state.join]}"`;
        if (state.dash.length) attributes += ` stroke-dasharray="${state.dash.map((v) => round(v * scale)).join(' ')}"`;
        if (state.CA !== 1) attributes += ` stroke-opacity="${state.CA}"`;
      }
      if (path && (fill || stroke)) put(`<path d="${path}"/>`, attributes);
      if (rule) state.clip = define('clipPath', state.clip && `clip-path="${state.clip}"`, `<path d="${path || 'M0 0'}"${rule === 'W*' ? ' clip-rule="evenodd"' : ''}/>`);
      path = rule = '';
    };
    // a tile of a pattern without colors of its own is painted in the given one
    const tiling = (v: number[]) => {
      const id = patterns.get(args.at(-1)!), dict = object(id).split(/\bstream\r?\n/)[0], value = (key: string) => numbers(RegExp(`/${key} \\[?([^\\]/]*)`).exec(dict)?.[1]);
      const [x, y] = value('BBox'), own = value('Matrix'), color = args.length > 1 ? [gray, , hex, cmyk][args.length - 2]!(v.slice(0, -1)) : '#000000';
      return define('pattern', `patternUnits="userSpaceOnUse" x="${x}" y="${y}" width="${value('XStep')[0]}" height="${value('YStep')[0]}" ` +
        `patternTransform="matrix(${multiply(own.length ? own : [1, 0, 0, 1, 0, 0], base).map(round).join(' ')})"`, run(id, { ...initial, fill: color, stroke: color }, true));
    };
    const shade = () => {
      const shading = object(/\/Resources (\d+)/.exec(dict)?.[1]), matrix = `matrix(${state.matrix.map(round).join(' ')})`;
      const coords = numbers(/\/Coords \[([^\]]*)/.exec(shading)?.[1]), domain = numbers(/\/Domain \[([^\]]*)/.exec(shading)?.[1])[1];
      let fill: string;
      if (!coords.length) { // a surface in four colors: its center is close enough
        const code = object(/\/Function (\d+)/.exec(shading)?.[1]).split(/\bstream\r?\n/)[1]?.split('endstream')[0];
        fill = hex(calculate(code ?? '1 1 1', [50, 50]).slice(-3));
      } else {
        const colors = Array.from(shading.matchAll(/\/C([01]) \[([^\]]*)/g), (m) => hex(numbers(m[2])));
        const bounds = [0, ...numbers(/\/Bounds \[([^\]]*)/.exec(shading)?.[1]), domain];
        const stops = colors.map((c, i) => `<stop offset="${round(bounds[(i + 1) >> 1] / domain)}" stop-color="${c}"/>`).join('');
        const [x, y, r, X, Y, R] = coords;
        fill = coords.length === 4 ? define('linearGradient', `gradientUnits="userSpaceOnUse" x1="${x}" y1="${y}" x2="${r}" y2="${X}"`, stops)
          : define('radialGradient', `gradientUnits="userSpaceOnUse" cx="${X}" cy="${Y}" r="${R}" fx="${x}" fy="${y}"`, stops);
      }
      const [, , width, height] = numbers(/\/BBox \[([^\]]*)/.exec(dict)?.[1]);
      put(`<rect width="${width}" height="${height}" fill="${fill}"${state.ca !== 1 ? ` opacity="${state.ca}"` : ''} transform="${matrix}"/>`);
    };
    const show = () => {
      const { width, path: glyph } = font(face);
      for (const [, text, move] of args.join(' ').matchAll(/\(((?:\\[^]|[^\\)])*)\)|([-+\d.]+)/g)) {
        if (move) { cursor = multiply([1, 0, 0, 1, -move * size / 1000, 0], cursor); continue; }
        for (const [c] of text.matchAll(/\\\d{1,3}|\\[^]|[^]/g)) {
          const code = c[0] !== '\\' ? c.charCodeAt(0) : /\d/.test(c[1]) ? parseInt(c.slice(1), 8) : { n: 10, r: 13, t: 9, b: 8, f: 12 }[c[1]] ?? c.charCodeAt(1);
          const matrix = multiply([size / 1000, 0, 0, size / 1000, 0, 0], multiply(cursor, state.matrix));
          path = glyph(code).replace(/[-\d.]+ [-\d.]+/g, (pair) => points(pair.split(' ').map(Number), matrix));
          paint(true, false);
          cursor = multiply([1, 0, 0, 1, width(code) * size / 1000, 0], cursor);
        }
      }
    };
    const operators: Record<string, (v: number[]) => unknown> = {
      q: () => stack.push({ ...state }),
      Q: () => state = stack.pop() ?? state,
      cm: (v) => state.matrix = multiply(v, state.matrix),
      m: (v) => path += 'M' + points(v),
      l: (v) => path += 'L' + points(v),
      c: (v) => path += 'C' + points(v),
      h: () => path += 'Z',
      re: ([x, y, w, h]) => path += `M${points([x, y, x + w, y, x + w, y + h, x, y + h])}Z`,
      f: () => paint(true, false),
      'f*': () => paint(true, false, true),
      S: () => paint(false, true),
      s: () => { path += 'Z'; paint(false, true); },
      B: () => paint(true, true),
      'B*': () => paint(true, true, true),
      b: () => { path += 'Z'; paint(true, true); },
      n: () => paint(false, false),
      W: () => rule = 'W',
      'W*': () => rule = 'W*',
      w: ([v]) => state.width = v,
      J: ([v]) => state.cap = v,
      j: ([v]) => state.join = v,
      M: () => {}, i: () => {}, ri: () => {}, cs: () => {}, CS: () => {},
      scn: (v) => state.fill = args.at(-1)?.startsWith('/') ? tiling(v) : [gray, , hex, cmyk][v.length - 1]!(v),
      BMC: () => marks.push(args[0].slice(1)), EMC: () => marks.pop(),
      DP: ([x, y]) => put(`<circle r="0" data-pivot="${args[2].slice(1)}" cx="${points([x, y]).replace(' ', '" cy="')}"/>`),
      d: () => state.dash = numbers(args[0]),
      g: (v) => state.fill = gray(v),
      G: (v) => state.stroke = gray(v),
      rg: (v) => state.fill = hex(v),
      RG: (v) => state.stroke = hex(v),
      k: (v) => state.fill = cmyk(v),
      K: (v) => state.stroke = cmyk(v),
      gs: () => {
        const dict = states.get(args[0]) ?? '', value = (key: string) => RegExp(`/${key} ([\\d.]+)`).exec(dict)?.[1];
        state.ca = +(value('ca') ?? state.ca);
        state.CA = +(value('CA') ?? state.CA);
        const mask = /\/G (\d+) 0 R/.exec(dict)?.[1];
        if (mask) state.mask = define('mask', 'maskUnits="userSpaceOnUse" x="-9999" y="-9999" width="19998" height="19998"', run(mask, { ...initial, matrix: state.matrix }));
        else if (dict.includes('/SMask /None')) state.mask = '';
      },
      Do: () => {
        const form = forms.get(args[0]), together = /\/S \/Transparency/.test(object(form).split('stream')[0]);
        if (!together) return put(run(form, { ...state, clip: '', mask: '' }).trimEnd());
        put(`<g${state.ca !== 1 ? ` opacity="${state.ca}"` : ''}>\n${run(form, { ...state, clip: '', mask: '', ca: 1, CA: 1 })}</g>`);
      },
      sh: shade,
      BT: () => line = cursor = [1, 0, 0, 1, 0, 0],
      ET: () => {},
      Tf: () => [face, size] = [args[0], +args[1]],
      Td: (v) => line = cursor = multiply([1, 0, 0, 1, v[0], v[1]], line),
      Tm: (v) => line = cursor = v,
      Tj: show,
      TJ: show,
    };
    for (const [token] of content.split('endstream')[0].matchAll(/\[(?:\((?:\\[^]|[^\\)])*\)|[^\]])*\]|\((?:\\[^]|[^\\)])*\)|\/?[^\s[\]()/]+/g)) {
      if (/^[-+.\d[/(]/.test(token)) { args.push(token); continue; }
      if (!operators[token]) throw new Error(`This PDF cannot be converted to SVG (operator ${token}).`);
      operators[token](args.map(Number));
      args = [];
    }
    return svg + (group && '</g>\n');
  }

  const body = run(/\/Contents (\d+)/.exec(page)?.[1], { ...initial, matrix: base });
  const [x, y, width, height] = view ?? [0, 0, round(right - left), round(top - bottom)];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}pt" height="${height}pt" viewBox="${x} ${y} ${width} ${height}">\n` +
    `${defs.length ? `<defs>\n${defs.join('')}</defs>\n` : ''}${body}</svg>\n`;
}
