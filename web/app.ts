import { DEFAULT, OUTFITS, SIZES, background, baseOf, colorsOf, fileName, firstValue, isCode, isOption, isText, joinText, latexSource, orderOf, partAt, readKeys, readParts, readPosition, readScenes, splitText, writePosition,
  type Item, type Part, type Penguin, type Settings } from './tex.ts';

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const CM = 72 / 2.54, ORIGIN = 20.2 * CM; // a compiled layer has its origin there, see `around` in tex.ts
const stage = $<SVGSVGElement>('#stage'), status = $('#status');

type Result = { svg?: string; error?: string; colors?: Record<string, string> };
let defaults: Record<string, string> = {}, flagsOn: string[] = [], names: Record<string, string> = {}, keys: ReturnType<typeof readKeys>;
let parts: Part[], order: string[], scenes: ReturnType<typeof readScenes>;
let penguins: Penguin[] = [structuredClone(DEFAULT)], scene = '', hidden: string[] = [], corners = 8, tints: Record<string, string> = {};
let own: string | undefined; // the code if somebody edited it, then the controls rest
let selected = 0, part = 'presets', chosen = ''; // the penguin, its part, and the item that was clicked

// the engine
const worker = new Worker('worker.js');
const waiting = new Map<number, (answer: { result?: any } & Result) => void>();
let ready = false, count = 0;
worker.onerror = () => say('The TeX engine could not start.');
worker.onmessage = ({ data }) => {
  if (data.ready) { ready = true; say(data.error ?? ''); performance.mark('ready'); return; }
  waiting.get(data.id)!(data);
  waiting.delete(data.id);
};
const ask = (source: string, svg: boolean, marks?: string) => new Promise<{ result?: any } & Result>((resolve) => {
  waiting.set(++count, resolve);
  worker.postMessage({ id: count, source, svg, marks });
});
const say = (text: string) => { status.textContent = text; };

// each penguin is a layer of its own, so a move needs no compile, and only the layers that are shown now are compiled
const layers = new Map<string, Result>();
const layerSource = (p: Penguin) => latexSource([{ ...p, x: 0, y: 0 }], undefined, order, true);
const current = () => { const found = scenes.find(({ name }) => name === scene); return found && background(found, hidden, corners, tints); };
const sceneSource = () => scene ? latexSource([], current(), order, true) : '';
// TeX tells the colors that it used for what a penguin wears: some depend on others, as the lid of a present
const report = (p: Penguin) => parts.flatMap(({ own, items }) => [own, ...items.filter((item) => item.key in p.keys)]).map((each) =>
  ('key' in each && names[each.key as string] ? `\\webmain{${names[each.key as string]}}` : '') + each.colors.filter((key) => key in defaults && key in names).map((key) => `\\webcolor{${key}}{${names[key]}}`).join('')).join('');
const colorNow = (key: string) => layers.get(layerSource(penguins[selected]))?.colors?.[key] ?? defaults[key];
function tellColors() {
  for (const input of document.querySelectorAll<HTMLInputElement>('#panel input[data-key]')) {
    const key = input.dataset.key!, now = colorNow(key);
    if (now && penguins[selected].keys[key]?.[0] !== '#') input.value = now;
  }
}
let busy = false;
async function compile() {
  if (busy) return;
  busy = true;
  const wanted = () => own !== undefined ? [own] : [penguins[selected], ...penguins].map(layerSource).concat(sceneSource() || []);
  for (let next; (next = wanted().find((source) => !layers.has(source)));) {
    if (ready) say('Drawing');
    const p = penguins.find((each) => layerSource(each) === next);
    const { result, error, colors } = await ask(next, true, next === own ? undefined : p ? report(p) : '');
    layers.set(next, { svg: result, error: error?.split('\n\n')[0].replace(/^! (Package \w+ Error: )?/, '').replace(/'\/(pgf|pingu|tikz)\//, "'"), colors });
    if (layers.size > 300) layers.delete(layers.keys().next().value!);
    if (next === own) showOwn(); else draw();
  }
  busy = false;
  tellColors();
  if (ready) say(wanted().map((source) => layers.get(source)?.error).find(Boolean) ?? '');
}

// the code that somebody wrote: the whole drawing in one piece
function showOwn() {
  for (const id of ['#scene', '#penguins', '#frame', '#turn']) $(id).style.visibility = own === undefined ? '' : 'hidden';
  for (const e of [$('#controls'), $('#tools'), $('#placing'), $('#speech'), $('#backgrounds')]) e.inert = own !== undefined;
  $('#detached').hidden = own === undefined;
  const svg = own === undefined ? '' : layers.get(own)?.svg;
  if (own === undefined) $('#own').replaceChildren();
  if (!svg) return;
  $('#own').innerHTML = inner(svg);
  stage.setAttribute('viewBox', /viewBox="([^"]*)"/.exec(svg)![1]);
}

const inner = (svg: string) => svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>'));
const groups = new Map<Penguin, SVGGElement>();
// the drawing of a penguin was made with some scale, turn and flip: they are taken back, and then the current ones are applied
const place = (p: Penguin) => {
  const group = groups.get(p)!, [scale, rotate, flip] = group.dataset.shown!.split(' ').map(Number);
  group.setAttribute('transform', `translate(${p.x * CM} ${-p.y * CM}) rotate(${-p.rotate}) scale(${p.scale / scale * (p.flip ? -1 : 1) * flip} ${p.scale / scale}) rotate(${rotate * (p.flip ? -1 : 1) * flip * (p.flip ? -1 : 1) * flip}) translate(${-ORIGIN} ${-ORIGIN})`);
};
const shown = (p: Penguin) => `${p.scale} ${p.rotate} ${p.flip ? -1 : 1}`;

function draw() {
  for (const [p, group] of groups) if (!penguins.includes(p)) { group.remove(); groups.delete(p); }
  for (const [i, p] of penguins.entries()) {
    let group = groups.get(p);
    if (!group) {
      group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      group.tabIndex = 0;
      group.setAttribute('role', 'button');
      group.dataset.shown = shown(p);
      groups.set(p, group);
      listen(p, group);
    }
    const source = layerSource(p), svg = layers.get(source)?.svg;
    if (svg && group.dataset.source !== source) {
      group.innerHTML = inner(svg);
      Object.assign(group.dataset, { source, shown: shown(p) });
    }
    group.setAttribute('aria-label', `Penguin ${i + 1}`);
    place(p);
  }
  // the order of the drawing: a focused penguin keeps the focus if it does not move in the tree
  const now = [...$('#penguins').children], wanted = penguins.map((p) => groups.get(p)!);
  if (wanted.some((group, i) => now[i] !== group)) {
    const focus = document.activeElement as SVGElement;
    $('#penguins').append(...wanted);
    focus?.focus({ preventScroll: true });
  }
  const back = layers.get(sceneSource())?.svg, layer = $('#scene');
  if (!scene) layer.replaceChildren();
  else if (back && layer.dataset.source !== sceneSource()) layer.innerHTML = inner(back);
  if (!scene || back) layer.dataset.source = sceneSource();
  frame();
}

// the frame of the selected penguin with a knob to turn it, and a second knob for what a wing holds
function frame() {
  const p = penguins[selected];
  $('#frame').setAttribute('transform', `translate(${p.x * CM} ${-p.y * CM}) rotate(${-p.rotate}) scale(${p.scale * CM})`);
  fit(p);
  const spot = turning(), knob = $('#turn');
  knob.style.display = spot ? '' : 'none';
  if (!spot) return;
  const { from, to } = spot;
  $('#turn line').setAttribute('x1', String(from.x)); $('#turn line').setAttribute('y1', String(from.y));
  for (const [name, value] of Object.entries({ x2: to.x, y2: to.y })) $('#turn line').setAttribute(name, String(value));
  $('#turn circle').setAttribute('cx', String(to.x)); $('#turn circle').setAttribute('cy', String(to.y));
}

// the frame holds the body and all items; the knob is above it, or below if the picture ends before
const boxes = new Map<string, number[]>();
function fit(p: Penguin) {
  const group = groups.get(p), outline = $<SVGGElement>('#frame');
  const key = `${group?.dataset.source}${p.flip}`;
  let [left, top, right, bottom] = boxes.get(key) ?? [-1.35, -2.95, 1.35, .25];
  if (group && !boxes.has(key)) {
    const back = outline.getCTM()!.inverse(), turned = p.rotate % 90;
    for (const item of group.querySelectorAll<SVGGraphicsElement>('[data-item]')) {
      if (item.closest('[mask]') || item.closest('[clip-path]')) continue;
      // the box of a turned shape is too large, so points of its outline are used
      for (const shape of turned ? (item.matches('path') ? [item] : item.querySelectorAll<SVGGraphicsElement>('path')) : [item]) {
        const { x, y, width, height } = shape.getBBox(), matrix = back.multiply(shape.getCTM()!);
        const length = turned && shape instanceof SVGGeometryElement ? shape.getTotalLength() : 0;
        const points = length ? Array.from({ length: 40 }, (_, i) => (shape as SVGGeometryElement).getPointAtLength(i / 40 * length)) : [[x, y], [x + width, y], [x, y + height], [x + width, y + height]].map(([a, b]) => new DOMPoint(a, b));
        if (width + height) for (const point of points) {
          const at = point.matrixTransform(matrix);
          [left, top, right, bottom] = [Math.min(left, at.x - .1), Math.min(top, at.y - .1), Math.max(right, at.x + .1), Math.max(bottom, at.y + .1)];
        }
      }
    }
    if (boxes.size > 300) boxes.clear();
    if (group.childElementCount) boxes.set(key, [left, top, right, bottom]);
  }
  for (const [name, value] of Object.entries({ x: left, y: top, width: right - left, height: bottom - top })) $('#frame rect').setAttribute(name, value.toFixed(3));
  const picture = stage.viewBox.baseVal, up = new DOMPoint(0, top - .5).matrixTransform(outline.transform.baseVal.consolidate()!.matrix);
  const inside = up.x > picture.x && up.x < picture.x + picture.width && up.y > picture.y && up.y < picture.y + picture.height;
  const [edge, end] = inside ? [top, top - .35] : [bottom, bottom + .35];
  $('#frame path').setAttribute('d', `M0 ${edge}V${end}`);
  $('#frame circle').setAttribute('cy', String(end));
}

// where the chosen item of a wing is held, and the point behind its middle
function turning() {
  const side = /^(left|right) wing$/.exec(part)?.[1], group = groups.get(penguins[selected]);
  if (!side || !group) return;
  const id = Object.entries(keys.ids).find(([, key]) => baseOf(key) === baseOf(chosen))?.[0];
  const pivot = group.querySelector<SVGCircleElement>(`[data-pivot="${id}"]`);
  if (!pivot || !(chosen in penguins[selected].keys)) return;
  const boxes = [...group.querySelectorAll<SVGGElement>(`[data-item="${id}"]`)].filter((g) => !g.hasAttribute('mask')).map((g) => g.getBBox()).filter((box) => box.width + box.height);
  if (!boxes.length) return;
  const ends = (low: number[], high: number[]) => (Math.min(...low) + Math.max(...high)) / 2;
  const matrix = group.transform.baseVal.consolidate()!.matrix, from = new DOMPoint(pivot.cx.baseVal.value, pivot.cy.baseVal.value).matrixTransform(matrix);
  const middle = new DOMPoint(ends(boxes.map((b) => b.x), boxes.map((b) => b.x + b.width)), ends(boxes.map((b) => b.y), boxes.map((b) => b.y + b.height))).matrixTransform(matrix);
  let [dx, dy] = [middle.x - from.x, middle.y - from.y], far = Math.hypot(dx, dy);
  if (far < 2) [dx, dy, far] = [0, -1, 1];
  const reach = Math.max(28 * penguins[selected].scale, 1.7 * far) / far;
  return { side, from, to: { x: from.x + dx * reach, y: from.y + dy * reach } };
}

// a knob: `turn` gets the angle, counterclockwise and in degrees, between the pointer and where it started
const stagePoint = ({ clientX, clientY }: PointerEvent, matrix = stage.getScreenCTM()!.inverse()) => new DOMPoint(clientX, clientY).matrixTransform(matrix);
function knob(circle: SVGElement, center: () => { x: number; y: number }, begin: () => (angle: number) => void) {
  circle.onpointerdown = (event) => {
    event.stopPropagation();
    circle.setPointerCapture(event.pointerId);
    const { x, y } = center(), matrix = stage.getScreenCTM()!.inverse(), turn = begin();
    const angle = (e: PointerEvent) => { const at = stagePoint(e, matrix); return -Math.atan2(at.y - y, at.x - x) * 180 / Math.PI; };
    const start = angle(event);
    circle.onpointermove = (e) => turn(angle(e) - start);
    circle.onpointerup = circle.onpointercancel = () => { circle.onpointermove = circle.onpointerup = circle.onpointercancel = null; view(); frame(); panel(); };
  };
}
const normal = (angle: number) => Math.round(((angle + 180) % 360 + 360) % 360 - 180);

// the frame of the background, or all penguins with some space around them, the middle stays where it is
function view() {
  const found = scenes.find(({ name }) => name === scene);
  let [left, top, width] = [-3.2, 3.75, 6.8];
  if (found) [left, top, width] = [found.left, found.bottom + .75 * found.width, found.width];
  else {
    const xs = penguins.map((p) => p.x), middle = (Math.min(...xs) + Math.max(...xs)) / 2;
    let side = 3.4, low = -1.35, high = 3.75;
    for (const [p, group] of groups) {
      if (!group.childElementCount) continue;
      const { x, y, width, height } = group.getBBox(), matrix = group.transform.baseVal.consolidate()!.matrix;
      const points = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]].map(([a, b]) => new DOMPoint(a, b).matrixTransform(matrix));
      for (const point of points) {
        side = Math.max(side, Math.abs(point.x / CM - middle) + .5);
        [low, high] = [Math.min(low, -point.y / CM - .5), Math.max(high, -point.y / CM + .75)];
      }
    }
    width = Math.min(20, Math.max(2 * side, (high - low) / .75));
    [left, top] = [middle - width / 2, (high + low) / 2 + .375 * width];
  }
  stage.setAttribute('viewBox', [left, -top, width, .75 * width].map((v) => (v * CM).toFixed(2)).join(' '));
  frame();
}

function listen(p: Penguin, group: SVGGElement) {
  group.addEventListener('pointerdown', (event) => {
    if (event.button) return;
    const matrix = stage.getScreenCTM()!.inverse(), at = (e: PointerEvent) => stagePoint(e, matrix);
    const start = at(event), { x, y } = p, item = (event.target as Element).closest<SVGElement>('[data-item]')?.dataset.item;
    let moved = false;
    select(p);
    group.setPointerCapture(event.pointerId);
    group.onpointermove = (event) => {
      const now = at(event), dx = now.x - start.x, dy = now.y - start.y;
      moved ||= Math.hypot(dx, dy) > 3;
      if (!moved) return;
      group.classList.add('dragged');
      [p.x, p.y] = [x + dx / CM, y - dy / CM].map((v) => Math.round(v * 20) / 20);
      place(p);
      frame();
    };
    group.onpointerup = group.onpointercancel = () => {
      group.onpointermove = group.onpointerup = group.onpointercancel = null;
      group.classList.remove('dragged');
      if (moved) return change();
      const [dx, dy] = [start.x / CM - p.x, -start.y / CM - p.y], a = -p.rotate / 180 * Math.PI;
      const local = [(dx * Math.cos(a) - dy * Math.sin(a)) / p.scale * (p.flip ? -1 : 1), (dx * Math.sin(a) + dy * Math.cos(a)) / p.scale];
      if (!item && p.says && (local[1] > 2.75 || local[1] < -.2)) return $('#says').focus();
      hit(item, local[0], local[1]);
    };
  });
  group.addEventListener('focus', () => select(p));
  group.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    select(p);
    openMenu(event.pageX, event.pageY);
  });
  group.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? .5 : .1, move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key];
    if (move) { p.x = +(p.x + move[0]).toFixed(2); p.y = +(p.y + move[1]).toFixed(2); change(); }
    else if (event.key === ']') reorder(selected + 1);
    else if (event.key === '[') reorder(selected - 1);
    else if (event.key === 'Delete') remove();
    else return;
    event.preventDefault();
  });
}

// opens what was clicked: an item, a part that the drawing names, or the part at that point
function hit(id: string | undefined, x: number, y: number) {
  const worn = penguins[selected].keys, key = keys.ids[id ?? ''];
  chosen = '';
  if (key) {
    const of = (test: (item: Item) => boolean) => parts.find(({ items }) => items.some(test));
    const items = parts.flatMap((each) => each.items).filter((item) => item.key in worn && baseOf(item.key) === baseOf(key));
    chosen = items.at(-1)?.key ?? '';
    part = of((item) => item.key === (chosen || key))?.name ?? part;
  } else part = id?.startsWith('part:') ? id.slice(5).replace('-', ' ') : partAt(x, y);
  frame();
  panel();
  $('#panel').scrollIntoView({ block: 'nearest' });
  $('#controls').scrollTop = 0;
}

// the last penguin is in front
function reorder(to: number) {
  const [p] = penguins.splice(selected, 1);
  selected = Math.min(penguins.length, Math.max(0, to));
  penguins.splice(selected, 0, p);
  change();
}

function duplicate() {
  const p = structuredClone(penguins[selected]);
  p.x = +(p.x + .8).toFixed(2);
  penguins.push(p);
  selected = penguins.length - 1;
  change();
  panel();
}

function openMenu(x: number, y: number) {
  const menu = $('#menu'), last = penguins.length - 1, entries: [string, () => void, boolean?][] = [
    ['To the front', () => reorder(last), selected === last], ['Forward', () => reorder(selected + 1), selected === last],
    ['Backward', () => reorder(selected - 1), !selected], ['To the back', () => reorder(0), !selected],
    ['Duplicate', duplicate],
    ['Flip', () => { penguins[selected].flip = !penguins[selected].flip; change(); panel(); }],
    ['Remove', remove, !last]];
  menu.replaceChildren(...entries.map(([name, action, disabled]) => {
    const button = element('button', { type: 'button', textContent: name, disabled: !!disabled, onclick: () => { menu.hidden = true; action(); } });
    button.setAttribute('role', 'menuitem');
    return button;
  }));
  menu.hidden = false;
  menu.style.left = `${Math.min(x, document.documentElement.clientWidth - menu.offsetWidth - 8)}px`;
  menu.style.top = `${y}px`;
  menu.querySelector<HTMLElement>('button:enabled')?.focus();
}

function select(p: Penguin) {
  if (penguins[selected] === p) return;
  selected = penguins.indexOf(p);
  chosen = '';
  frame();
  panel();
}

// everything starts again; as long as nothing else changes, the same button brings the old picture back
let before: { hash: string; own?: string } | undefined, clean = '';
async function reset() {
  const old = before, now = { hash: location.hash, own };
  before = undefined;
  restore(old?.hash ?? '');
  [own, selected, part, chosen] = [old?.own, 0, 'presets', ''];
  showOwn();
  panel();
  await setScene(scene);
  if (own !== undefined) { $<HTMLTextAreaElement>('#source').value = own; compile(); }
  if (!old) [before, clean] = [now, location.hash];
  $('#reset').textContent = old ? 'Reset everything' : 'Undo the reset';
}

function change() {
  const source = $<HTMLTextAreaElement>('#source');
  source.value = latexSource(penguins, current(), order);
  source.scrollTop = 1e6; // a background comes first
  history.replaceState(null, '', '#' + encodeURIComponent(JSON.stringify({ scene, hidden, corners, tints, penguins })));
  if (before && location.hash !== clean) { before = undefined; $('#reset').textContent = 'Reset everything'; }
  draw();
  view();
  compile().then(() => { if (own === undefined) view(); });
}

// the background with a switch for each of its elements; its preview is the drawing until something is switched off
async function setScene(name: string) {
  if (name !== scene) [hidden, tints] = [[], {}];
  scene = name;
  const found = scenes.find((each) => each.name === name);
  for (const button of document.querySelectorAll<HTMLElement>('#scenes button')) button.ariaPressed = String(button.dataset.name === name);
  $('#scene-name').textContent = name || 'none';
  $('#elements').replaceChildren(...found ? [range('corners', corners, 0, 60, 1, (value) => { corners = value; change(); }),
    ...found.elements.map((each) => element('div', { className: 'element' }, element('label', {}, element('input', { type: 'checkbox', checked: !hidden.includes(each.name), onchange: (e: Event) => {
      hidden = hidden.filter((other) => other !== each.name).concat((e.target as HTMLInputElement).checked ? [] : each.name);
      change();
    } }), each.name), element('span', { className: 'row' }, ...colorsOf(each).map((old, i) => {
      const key = `${each.name} ${old}`;
      return swatch(`${each.name}: color ${i + 1}`, defaults[old], tints[key], (value) => { if (value) tints[key] = value; else delete tints[key]; change(); }, '', true);
    }))))] : []);
  if (found && !hidden.length && corners === 8 && !Object.keys(tints).length) {
    const svg = await fetch(`thumbs/scene-${fileName(name)}.svg`).then((response) => response.text());
    layers.set(latexSource([], background(found), order, true), { svg });
    if (name !== scene) return;
  }
  change();
}

// the controls
function element<K extends keyof HTMLElementTagNameMap>(tag: K, properties: object, ...children: (Node | string)[]) {
  const e = Object.assign(document.createElement(tag), properties);
  e.append(...children);
  return e;
}
const tile = (label: string, image: string, pressed: boolean, onclick: () => void) => element('button', { type: 'button', ariaPressed: String(pressed), onclick },
  image ? element('img', { src: `thumbs/${image}.svg`, alt: '', loading: 'lazy' }) : element('i', {}), label);

function set(key: string, value?: string) {
  const { keys } = penguins[selected];
  if (value === undefined) delete keys[key]; else keys[key] = value;
  change();
}

// all items go together; only those that are the same thing in other colors replace each other
const settingsOf = (item: Item) => [item.key, ...item.colors, ...item.flags, ...item.texts, ...item.numbers, ...item.positions ?? []];
function toggle(item: Item, items: Item[]) {
  const { keys } = penguins[selected], on = item.key in keys;
  for (const each of items) if (baseOf(each.key) === baseOf(item.key)) for (const key of on ? settingsOf(each) : [each.key]) delete keys[key];
  if (!on) keys[item.key] = firstValue(item.key);
  chosen = on ? '' : item.key;
  change();
  panel();
}

function range(name: string, value: number, min: number, max: number, step: number, use: (value: number) => void) {
  const output = element('output', { textContent: String(value) });
  return element('label', { className: 'range' }, element('span', { textContent: name }), element('input', { type: 'range', ariaLabel: name, min, max, step, value, oninput: (e: Event) => {
    const now = +(e.target as HTMLInputElement).value;
    output.textContent = String(now);
    use(now);
  } }), output);
}
const choice = (name: string, value: string, values: [string, string][], use: (value: string) => void) => element('label', {}, element('span', { textContent: name }),
  element('select', { onchange: (e: Event) => use((e.target as HTMLSelectElement).value) }, ...values.map(([v, text]) => element('option', { value: v, textContent: text, selected: v === value }))));

// a text with its size and its color; TeX code is used as soon as it is complete
function textControl(name: string, value: string, use: (value: string) => void, id = '', extra: Node[] = []) {
  let { size, color, text } = splitText(value);
  const p = penguins[selected], send = () => { if (!p.tex || isCode(text) || !/[\\{}]/.test(text)) use(joinText(size, color, text)); };
  const tint = element('input', { type: 'color', value: color || '#000000', className: color ? '' : 'unset', title: 'Color of the text', ariaLabel: `${name}: color` });
  tint.oninput = () => { color = tint.value; tint.className = ''; send(); };
  return element('div', { className: 'text' },
    element('label', {}, element('span', { textContent: name }), element('input', { id, type: 'text', value: text, maxLength: 200, spellcheck: false, oninput: (e: Event) => { text = (e.target as HTMLInputElement).value; send(); } })),
    element('div', { className: 'row' }, ...extra,
    choice('size', size || 'normalsize', SIZES.map((each) => [each, each.replace('size', '')]), (now) => { size = now === 'normalsize' ? '' : now; send(); }),
    ...name === 'banner' ? [] : [tint],
    element('label', { title: 'Use TeX code such as \\textbf{...} or $x^2$, or show it as it is' }, element('input', { type: 'checkbox', checked: p.tex, onchange: (e: Event) => { p.tex = (e.target as HTMLInputElement).checked; change(); } }), 'TeX')));
}

// a length, an angle, or an opacity
function numberControl(name: string, key: string) {
  const { keys: worn } = penguins[selected], start = /^:ghost/.test(key) ? '.5' : keys.numbers[key] ?? '0', [, digits, unit] = /^(-?[\d.]+)(.*)$/.exec(start)!;
  const from = +digits, now = parseFloat(worn[key]), opacity = /opacity|^:ghost/.test(key), small = unit === 'cm' ? .1 : 1;
  const [low, high, step] = opacity ? [0, 1, .05] : / angle$/.test(key) ? [-180, 180, 1] : /shift|raise/.test(key) ? [from - 15 * small, from + 15 * small, small / 4]
    : / bend$/.test(key) ? [-60, 60, 1] : [0, from ? +(3 * Math.abs(from)).toFixed(2) : 10, from ? +(Math.abs(from) / 20).toFixed(3) : .25];
  return range(name, Number.isNaN(now) ? from : now, low, high, step, (value) => { set(key, value === from && key[0] !== ':' ? undefined : value + unit); frame(); });
}

// a color: the swatch shows what TeX uses, with a note if that is the default or nothing
function swatch(name: string, start: string | undefined, now: string | undefined, use: (value?: string) => void, key = '', compact = false) {
  const input = element('input', { type: 'color', value: now || start || '#ffffff' }), note = element('small', {});
  if (key) input.dataset.key = key;
  const reset = element('button', { type: 'button', textContent: 'Reset', ariaLabel: `Reset ${name}` });
  const tell = (own: boolean) => { input.className = own ? '' : start ? 'default' : 'none'; note.textContent = own ? '' : start ? 'default' : 'none'; reset.hidden = !own; };
  input.oninput = () => { tell(true); use(input.value); };
  reset.onclick = () => { tell(false); input.value = start ?? '#ffffff'; use(); };
  tell(!!now);
  if (compact) {
    Object.assign(input, { title: name, ariaLabel: name });
    Object.assign(reset, { textContent: '×', title: `Reset ${name}` });
    return element('span', { className: 'swatch' }, input, reset);
  }
  return element('span', { className: 'swatch' }, element('label', {}, input, element('span', {}, name, note)), reset);
}

// where a hat sits
function positionControl(key: string) {
  const start = readPosition(keys.positions[key]), now = /^-?[\d.]+:\(/.test(penguins[selected].keys[key] ?? '') ? readPosition(penguins[selected].keys[key]) : [...start];
  return ['angle', 'x', 'y', 'scale'].map((name, i) => {
    const [low, high, step] = [[-180, 180, 1], [-15, 15, .25], [-15, 15, .25], [.3, 2.5, .05]][i];
    return range(name, now[i], low, high, step, (value) => { now[i] = value; set(key, now.join() === start.join() ? undefined : writePosition(now)); });
  });
}

function controls(title: string, { colors, flags, texts, numbers, positions = [] }: Settings, off?: () => void) {
  const { keys: worn } = penguins[selected];
  const base = baseOf(title), name = (key: string) => (key === title ? isText(key) ? 'text' : /^:/.test(key) && numbers.includes(key) ? 'opacity' : 'color' : key.startsWith(title + ' ') ? key.slice(title.length + 1) : key.startsWith(base + ' ') ? key.slice(base.length + 1) : key).replace(/ color$/, '');
  const color = (key: string) => swatch(name(key), colorNow(key), worn[key]?.[0] === '#' ? worn[key] : undefined, (value) => set(key, value ?? (key === title ? '' : undefined)), key);
  const flag = (key: string) => {
    const start = flagsOn.includes(key), now = key in worn ? worn[key] !== 'false' : start;
    return element('label', {}, element('input', { type: 'checkbox', checked: now, onchange: (e: Event) => {
      const { checked } = e.target as HTMLInputElement;
      set(key, checked === start ? undefined : checked ? '' : 'false');
    } }), name(key));
  };
  const row = (className: string, all: Node[]) => all.length ? [element('div', { className }, ...all)] : [];
  const number = (key: string) => numberControl(name(key), key), more = [...colors.slice(4), ...numbers.slice(2)];
  return element('fieldset', { className: 'settings' + (title === chosen ? ' chosen' : '') },
    element('legend', {}, title.replace(/^:/, ''), ...off ? [element('button', { type: 'button', textContent: 'Remove', ariaLabel: `Remove ${title}`, onclick: off })] : []),
    ...texts.map((key) => textControl(name(key), worn[key] ?? '', (value) => set(key, value || (key === title ? ' ' : undefined)))),
    ...row('swatches', colors.slice(0, 4).map(color)), ...row('fields', numbers.slice(0, 2).map(number)), ...row('options', flags.map(flag)),
    ...positions.length ? [element('div', { className: 'fields' }, element('b', { textContent: 'Position' }), ...positions.flatMap(positionControl))] : [],
    ...more.length ? [element('details', { className: 'options', open: more.some((key) => key in worn) }, element('summary', {}, 'More settings'),
      ...row('swatches', colors.slice(4).map(color)), ...row('fields', numbers.slice(2).map(number)))] : []);
}

// any option of the package: the ones without a control of their own are listed, and the names are completed
function freeOptions() {
  const { keys: worn } = penguins[selected], free = Object.keys(worn).filter((key) => !order.includes(key));
  const input = element('input', { type: 'text', placeholder: 'left eye wink, tie length=1cm, …', spellcheck: false, autocomplete: 'off', ariaLabel: 'Option' });
  input.setAttribute('list', 'keys');
  input.oninput = () => suggest(input.value);
  const add = () => {
    // a comma in braces belongs to the value
    for (const option of input.value.match(/(?:[^,{]|\{(?:[^{}]|\{[^{}]*\})*\})+/g) ?? []) {
      const [, key, value = ''] = /^([^=]*)(?:=([^]*))?$/.exec(option.trim())!, plain = value.trim().replace(/^\{([^{}]*)\}$/, '$1');
      if (!isOption(key.trim(), plain)) return say(`This option cannot be used: ${option.trim()}`);
      if (key.trim()) worn[key.trim()] = plain;
    }
    change();
    panel();
    $<HTMLInputElement>('#option input').focus();
  };
  return element('form', { id: 'option', className: 'options', onsubmit: (e: Event) => { e.preventDefault(); add(); } }, element('label', {}, 'Option', input), element('button', { textContent: 'Add' }),
    ...free.map((key) => element('button', { type: 'button', textContent: `${key}${worn[key] && '=' + worn[key]} ×`, title: 'Remove', onclick: () => { set(key); panel(); } })));
}
function suggest(text: string) {
  const done = /^(?:.*, *)?/.exec(text)![0], option = text.slice(done.length), key = option.split('=')[0];
  const names = option.includes('=') ? [...Object.keys(OUR_COLORS), ...keys.numbers[key] ? [keys.numbers[key]] : []].map((value) => `${key}=${value}`)
    : keys.all.filter((each) => each.includes(option)).slice(0, 60).map((each) => each in keys.numbers ? `${each}=${keys.numbers[each]}` : each);
  $('#keys').replaceChildren(...names.map((name) => element('option', { value: done + name })));
}
const OUR_COLORS = Object.fromEntries(['main', 'black', 'white', 'red', 'blue', 'green', 'yellow', 'purple', 'bronze', 'silver'].map((name) => ['pingu@' + name, '']));

// the items of all parts that match
function search(text: string) {
  const { keys: worn } = penguins[selected], words = text.toLowerCase().split(/\s+/);
  const found = parts.flatMap((each) => each.items.map((item) => ({ each, item }))).filter(({ item }) => words.every((word) => item.key.includes(word)));
  $('#panel').replaceChildren(element('fieldset', { className: 'tiles' }, element('legend', { textContent: found.length ? `${found.length} found` : 'Nothing found' }), ...found.map(({ each, item }) => {
    const button = tile(item.key.replace(/^:/, ''), fileName(item.key), item.key in worn, () => {
      $<HTMLInputElement>('#search').value = '';
      part = each.name;
      if (item.key in worn) { chosen = item.key; panel(); frame(); } else toggle(item, each.items);
    });
    if (each.name === 'right wing') button.classList.add('mirrored');
    return button;
  })));
}

function panel() {
  $<HTMLInputElement>('#search').value = '';
  const p = penguins[selected], { name, styles, own, items } = parts.find((each) => each.name === part)!, worn = items.filter(({ key }) => key in p.keys);
  for (const button of document.querySelectorAll('#parts button')) button.ariaPressed = String(button.textContent === part);
  $('#placing').replaceChildren(range('Size', p.scale, .3, 2, .05, (value) => { p.scale = value; change(); }), range('Turn', p.rotate, -180, 180, 5, (value) => { p.rotate = value; change(); }));
  $('#flip').ariaPressed = String(p.flip);
  $('#shadow').ariaPressed = String(p.shadow);
  $('#speech').replaceChildren(textControl('Says', p.says, (value) => { p.says = value.trim() && value; change(); }, 'says',
    [choice('as', p.where, [['bubble', 'bubble'], ['above', 'text above'], ['below', 'text below']], (value) => { p.where = value; change(); })]));
  $<HTMLButtonElement>('#remove').disabled = penguins.length < 2;
  const isWing = / wing$/.test(name), mirrored = name === 'right wing' ? ' mirrored' : '', side = / (left|right)$/;
  const tiles = (title: string, ...content: Node[]) => element('fieldset', { className: 'tiles' + mirrored }, element('legend', { textContent: title }), ...content);
  // the clicked item comes first; the angle of a wing item makes sense with an item only
  worn.sort((a, b) => +(b.key === chosen) - +(a.key === chosen));
  const settings = isWing && !worn.length ? { ...own, flags: [], numbers: [] } : own;
  const eyes = Object.entries(styles).filter(([kind]) => / eye$/.test(kind));
  const held = tiles(name === 'presets' ? 'Effects' : isWing ? 'Put into the wing' : 'Items',
    ...items.map((item) => tile((isWing ? item.key.replace(side, '') : item.key).replace(/^:/, ''), fileName(item.key), item.key in p.keys, () => toggle(item, items))));
  const turn = isWing && worn.length ? [element('fieldset', { className: 'fields' }, element('legend', { textContent: 'Turn what the wing holds' }),
    ...settings.numbers.map((key) => numberControl('angle', key)), ...settings.flags.map((key) => element('label', {}, element('input', { type: 'checkbox', checked: key in p.keys,
      onchange: (e: Event) => set(key, (e.target as HTMLInputElement).checked ? '' : undefined) }), 'flip')))] : [];
  $('#panel').replaceChildren(
    ...turn,
    ...worn.map((item) => controls(item.key, item, () => toggle(item, items))),
    ...name === 'presets' ? [tiles('Outfits', ...Object.entries(OUTFITS).map(([outfit, its]) => tile(outfit, 'outfit-' + outfit, JSON.stringify(its) === JSON.stringify(p.keys),
      () => { p.keys = { ...its }; chosen = ''; change(); panel(); })))] : [],
    ...isWing || name === 'presets' ? [held] : [],
    ...Object.entries(styles).filter(([kind]) => !/ eye$/.test(kind)).map(([kind, values]) => tiles(isWing ? 'Pose' : kind,
      ...values.map((value) => tile(value, fileName(kind, value), (p.keys[kind] ?? 'normal') === value, () => { set(kind, value === 'normal' ? undefined : value); panel(); })))),
    ...eyes.length ? [element('div', { className: 'fields' }, ...eyes.map(([kind, values]) => choice(kind, p.keys[kind] ?? '', [['', 'same'], ...values.map((v): [string, string] => [v, v])], (value) => set(kind, value || undefined))))] : [],
    ...!isWing && name !== 'presets' && items.length ? [held] : [],
    ...own.colors.length ? [controls(name, isWing ? { ...own, flags: [], numbers: [] } : own)] : [],
    freeOptions());
}

function remove() {
  if (penguins.length < 2) return;
  penguins.splice(selected, 1);
  selected = Math.min(selected, penguins.length - 1);
  change();
  panel();
}

// the downloads come from one compile of the whole document
async function download(type: string) {
  const source = $<HTMLTextAreaElement>('#source').value;
  let blob = new Blob([source], { type: 'application/x-tex' });
  if (type !== 'tex') {
    say(`Creating the ${type.toUpperCase()}`);
    const { result, error } = await ask(source, type !== 'pdf');
    if (error) return say(error);
    blob = new Blob([result], { type: type === 'pdf' ? 'application/pdf' : 'image/svg+xml' });
    if (type === 'png') {
      const image = new Image();
      image.src = URL.createObjectURL(blob);
      await image.decode();
      const scale = 2400 / Math.max(image.naturalWidth, image.naturalHeight), canvas = element('canvas', { width: image.naturalWidth * scale, height: image.naturalHeight * scale });
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(image.src);
      blob = await new Promise((resolve) => canvas.toBlob((png) => resolve(png!)));
    }
    say('');
  }
  const link = element('a', { href: URL.createObjectURL(blob), download: `penguin.${type}` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

// the picture is in the address
function restore(hash: string) {
  [penguins, scene, hidden, corners, tints] = [[structuredClone(DEFAULT)], '', [], 8, {}];
  if (hash.length < 2) return;
  try {
    const state = JSON.parse(decodeURIComponent(hash.slice(1)));
    const number = (value: unknown, low: number, high: number) => Math.min(high, Math.max(low, Number(value) || 0));
    penguins = state.penguins.map((p: Penguin) => ({ x: number(p.x, -20, 20), y: number(p.y, -20, 20), scale: number(p.scale, .3, 2), rotate: number(p.rotate ?? 0, -180, 180),
      flip: !!p.flip, shadow: !!p.shadow, says: String(p.says ?? '').slice(0, 300), where: ['above', 'below'].includes(p.where) ? p.where : 'bubble', tex: p.tex !== false,
      keys: Object.fromEntries(Object.entries(p.keys).filter(([key, value]) => typeof value === 'string' && isOption(key, value))) }));
    const found = scenes.find(({ name }) => name === state.scene);
    if (found) {
      scene = found.name;
      hidden = found.elements.map(({ name }) => name).filter((name) => state.hidden?.includes(name));
      corners = number(state.corners ?? 8, 0, 60);
      tints = Object.fromEntries(Object.entries<string>(state.tints ?? {}).filter(([, value]) => /^#[\da-f]{6}$/i.test(value)));
    }
    if (!penguins.length) throw 0;
  } catch { penguins = [structuredClone(DEFAULT)]; }
}

async function start() {
  const text = (url: string) => fetch(url).then((response) => response.ok ? response.text() : Promise.reject(Error(`Cannot load ${url}.`)));
  say('Loading TeX');
  const [sty, scenery, first] = await Promise.all(['tikzpingus.sty', 'scenery.tex', 'ready.json'].map(text));
  keys = readKeys(sty);
  parts = readParts(sty);
  order = orderOf(parts);
  scenes = readScenes(scenery);
  const loaded = JSON.parse(first);
  defaults = loaded.colors;
  [flagsOn, names] = [loaded.flags, loaded.names];
  for (const [source, svg] of Object.entries<string>(loaded.layers)) layers.set(source, { svg });
  restore(location.hash);

  $('#parts').append(...parts.map(({ name }) => element('button', { type: 'button', textContent: name, onclick: () => { part = name; chosen = ''; panel(); frame(); } })));
  for (const name of ['', ...scenes.map((s) => s.name)]) {
    const button = tile(name || 'none', name && 'scene-' + fileName(name), false, () => setScene(name));
    button.dataset.name = name;
    $('#scenes').append(button);
  }
  $('#add').onclick = () => {
    const p: Penguin = { ...structuredClone(DEFAULT), x: +(Math.max(...penguins.map((each) => each.x)) + 2.6).toFixed(2), y: penguins[selected].y };
    const found = scenes.find(({ name }) => name === scene);
    if (found && p.x > found.left + found.width - 1) p.x = +(found.left + 1.3).toFixed(2);
    penguins.push(p);
    selected = penguins.length - 1;
    change();
    panel();
  };
  $<HTMLInputElement>('#search').oninput = () => { const { value } = $<HTMLInputElement>('#search'); if (value.trim()) search(value.trim()); else panel(); };
  let wait = 0;
  $('#source').oninput = () => {
    own = $<HTMLTextAreaElement>('#source').value;
    showOwn();
    clearTimeout(wait);
    wait = window.setTimeout(compile, 400);
  };
  $('#attach').onclick = () => { own = undefined; clearTimeout(wait); showOwn(); change(); };
  document.addEventListener('pointerdown', (event) => { if (!$('#menu').contains(event.target as Node)) $('#menu').hidden = true; });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') $('#menu').hidden = true; });
  // the form of GitHub opens with the code; nothing is sent before somebody submits it there
  $('#issue').onclick = () => {
    const code = $<HTMLTextAreaElement>('#source').value;
    $<HTMLAnchorElement>('#issue').href = 'https://github.com/EagleoutIce/tikzpingus/issues/new?' + new URLSearchParams({ body: `What happened:\n\n\nThe code:\n\`\`\`latex\n${code.length < 4000 ? code : '(too long, please add it)'}\n\`\`\`\n` });
  };
  $('#remove').onclick = remove;
  $('#flip').onclick = () => { penguins[selected].flip = !penguins[selected].flip; change(); panel(); };
  $('#duplicate').onclick = duplicate;
  $('#reset').onclick = () => { clearTimeout(wait); reset(); };
  $('#shadow').onclick = () => { penguins[selected].shadow = !penguins[selected].shadow; change(); panel(); };
  knob($('#frame circle'), () => { const p = penguins[selected]; return { x: p.x * CM, y: -p.y * CM }; }, () => {
    const p = penguins[selected], start = p.rotate;
    return (angle) => { p.rotate = Math.round(normal(start + angle) / 5) * 5; change(); panel(); };
  });
  knob($('#turn circle'), () => turning()!.from, () => {
    const p = penguins[selected], { side } = turning()!, key = `${side} wing item angle`, start = parseFloat(p.keys[key] ?? '0') || 0, sign = (side === 'left' ? 1 : -1) * (p.flip ? -1 : 1);
    return (angle) => { const now = normal(start + sign * angle); set(key, now ? String(now) : undefined); };
  });
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-type]')) button.onclick = () => download(button.dataset.type!);
  $('#copy').onclick = async () => {
    const copied = await navigator.clipboard.writeText($<HTMLTextAreaElement>('#source').value).then(() => true, () => false);
    $('#copy').textContent = copied ? 'Copied' : 'Select it below';
    setTimeout(() => $('#copy').textContent = 'Copy TeX', 1500);
  };
  $('#scene').setAttribute('transform', `translate(${-ORIGIN} ${-ORIGIN})`);
  suggest('');
  panel();
  await setScene(scene);
}
start().catch((problem) => say(String(problem.message ?? problem)));
