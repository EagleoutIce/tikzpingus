import { DEFAULT, fileName, latexSource, orderOf, partAt, readParts, readScenes, together, type Item, type Part, type Penguin } from './tex.ts';

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const CM = 72 / 2.54, ORIGIN = 20.2 * CM; // a compiled layer has its origin there, see `around` in tex.ts
const stage = $<SVGSVGElement>('#stage'), status = $('#status');

type Result = { svg?: string; error?: string };
let defaults: Record<string, string> = {};
let parts: Part[], order: string[], scenes: ReturnType<typeof readScenes>;
let penguins: Penguin[] = [structuredClone(DEFAULT)], scene = '', selected = 0, part = 'head';

// the engine
const worker = new Worker('worker.js');
const waiting = new Map<number, (answer: { result?: any; error?: string }) => void>();
let ready = false, count = 0;
worker.onerror = () => say('The TeX engine could not start.');
worker.onmessage = ({ data }) => {
  if (data.ready) { ready = true; say(data.error ?? ''); performance.mark('ready'); return; }
  waiting.get(data.id)!(data);
  waiting.delete(data.id);
};
const ask = (source: string, svg: boolean) => new Promise<{ result?: any; error?: string }>((resolve) => {
  waiting.set(++count, resolve);
  worker.postMessage({ id: count, source, svg });
});
const say = (text: string) => { status.textContent = text; };

// each penguin is a layer of its own, so a move needs no compile, and only the layers that are shown now are compiled
const layers = new Map<string, Result>();
const layerSource = (p: Penguin) => latexSource([{ ...p, x: 0, y: 0 }], '', order, true, !!scene);
let busy = false;
async function compile() {
  if (busy) return;
  busy = true;
  for (let next; (next = [penguins[selected], ...penguins].map(layerSource).find((source) => !layers.has(source)));) {
    if (ready) say('Compiling');
    const { result, error } = await ask(next, true);
    layers.set(next, { svg: result, error });
    if (layers.size > 300) layers.delete(layers.keys().next().value!);
    draw();
  }
  busy = false;
  if (ready) say(penguins.map((p) => layers.get(layerSource(p))?.error).find(Boolean) ?? '');
}

const inner = (svg: string) => svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>'));
const groups = new Map<Penguin, SVGGElement>();
const place = (p: Penguin) => {
  const group = groups.get(p)!, shown = +group.dataset.scale!, flip = group.dataset.flip === String(p.flip) ? 1 : -1;
  group.setAttribute('transform', `translate(${p.x * CM} ${-p.y * CM}) scale(${p.scale / shown * flip} ${p.scale / shown}) translate(${-ORIGIN} ${-ORIGIN})`);
};

function draw() {
  for (const [p, group] of groups) if (!penguins.includes(p)) { group.remove(); groups.delete(p); }
  for (const [i, p] of penguins.entries()) {
    let group = groups.get(p);
    if (!group) {
      group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      group.tabIndex = 0;
      group.setAttribute('role', 'button');
      group.dataset.scale = String(p.scale);
      group.dataset.flip = String(p.flip);
      groups.set(p, group);
      listen(p, group);
    }
    const source = layerSource(p), svg = layers.get(source)?.svg;
    if (svg && group.dataset.source !== source) {
      group.innerHTML = inner(svg);
      Object.assign(group.dataset, { source, scale: p.scale, flip: p.flip });
    }
    group.setAttribute('aria-label', `Penguin ${i + 1}`);
    place(p);
  }
  // the order of the drawing: a focused penguin keeps the focus if it does not move in the tree
  const shown = [...$('#penguins').children], wanted = penguins.map((p) => groups.get(p)!);
  if (wanted.some((group, i) => shown[i] !== group)) {
    const focus = document.activeElement as SVGElement;
    $('#penguins').append(...wanted);
    focus?.focus({ preventScroll: true });
  }
  frame();
}

function frame() {
  const p = penguins[selected], s = p.scale * CM, box = $('#frame');
  for (const [name, value] of Object.entries({ x: p.x * CM - 1.35 * s, y: -p.y * CM - 2.95 * s, width: 2.7 * s, height: 3.2 * s })) box.setAttribute(name, String(value));
  box.toggleAttribute('hidden', penguins.length < 2);
  (box as HTMLElement).style.display = penguins.length < 2 ? 'none' : '';
}

// the frame of the background, or all penguins with some space around them, the middle stays where it is
function view() {
  const background = scenes.find(({ name }) => name === scene);
  let [left, top, width] = [-3.2, 3.45, 6.4];
  if (background) [left, top, width] = [background.left, background.bottom + .75 * background.width, background.width];
  else {
    const xs = penguins.map((p) => p.x), middle = (Math.min(...xs) + Math.max(...xs)) / 2;
    let side = 3.2, low = -1.35, high = 3.45;
    for (const [p, group] of groups) {
      if (!group.childElementCount) continue;
      const box = group.getBBox(), k = p.scale / +group.dataset.scale!, x = (box.x - ORIGIN) / CM * k, y = p.y - (box.y - ORIGIN) / CM * k;
      side = Math.max(side, middle - p.x - x + .5, p.x + x + box.width / CM * k - middle + .5);
      [low, high] = [Math.min(low, y - box.height / CM * k - .5), Math.max(high, y + .5)];
    }
    width = Math.min(20, Math.max(2 * side, (high - low) / .75));
    [left, top] = [middle - width / 2, (high + low) / 2 + .375 * width];
  }
  stage.setAttribute('viewBox', [left, -top, width, .75 * width].map((v) => (v * CM).toFixed(2)).join(' '));
}

function listen(p: Penguin, group: SVGGElement) {
  group.addEventListener('pointerdown', (event) => {
    if (event.button) return;
    const matrix = stage.getScreenCTM()!.inverse();
    const at = ({ clientX, clientY }: PointerEvent) => new DOMPoint(clientX, clientY).matrixTransform(matrix);
    const start = at(event), { x, y } = p;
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
      if (moved) return arrange();
      const local = [(start.x / CM - p.x) / p.scale * (p.flip ? -1 : 1), (-start.y / CM - p.y) / p.scale];
      part = partAt(local[0], local[1]);
      panel();
    };
  });
  group.addEventListener('focus', () => select(p));
  group.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? .5 : .1, move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key];
    if (move) { p.x = +(p.x + move[0]).toFixed(2); p.y = +(p.y + move[1]).toFixed(2); arrange(); }
    else if (event.key === 'Delete') remove();
    else return;
    event.preventDefault();
  });
}

// a penguin further down is in front
function arrange() {
  const current = penguins[selected];
  penguins.sort((a, b) => b.y - a.y);
  selected = penguins.indexOf(current);
  change();
}

function select(p: Penguin) {
  if (penguins[selected] === p) return;
  selected = penguins.indexOf(p);
  frame();
  panel();
}

function change() {
  const background = scenes.find(({ name }) => name === scene);
  $('#source').textContent = latexSource(penguins, background?.code ?? '', order);
  $('#source').scrollTop = 1e6; // the definitions of a background come first
  history.replaceState(null, '', '#' + encodeURIComponent(JSON.stringify({ scene, penguins })));
  draw();
  view();
  compile().then(view);
}

async function setScene(name: string) {
  scene = name;
  for (const button of document.querySelectorAll<HTMLElement>('#scenes button')) button.ariaPressed = String(button.dataset.name === name);
  change();
  const svg = name && await fetch(`thumbs/scene-${fileName(name)}.svg`).then((response) => response.text());
  if (name !== scene) return;
  const layer = $('#scene');
  layer.innerHTML = svg && inner(svg);
  layer.setAttribute('transform', `translate(${-ORIGIN} ${-ORIGIN})`);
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

function toggle(item: Item, items: Item[]) {
  const { keys } = penguins[selected], on = item.key in keys;
  const drop = (i: Item) => [i.key, ...i.colors, ...i.flags, ...i.texts].forEach((key) => delete keys[key]);
  if (on) drop(item);
  else {
    if (!together(item.key)) items.filter((i) => !together(i.key)).forEach(drop);
    keys[item.key] = item.key === 'banner' ? 'tikzpingus' : '';
  }
  change();
  panel();
}

const NONE = '#ffffff'; // a color that the package does not draw by default
function controls(title: string, { colors, flags, texts }: Omit<Item, 'key'>) {
  const { keys } = penguins[selected];
  const name = (key: string) => (key === title ? 'color' : key.startsWith(title + ' ') ? key.slice(title.length + 1) : key).replace(/ color$/, '');
  const color = (key: string) => {
    const start = defaults[key] ?? NONE;
    const input = element('input', { type: 'color', value: keys[key] || start, className: keys[key] || start !== NONE ? '' : 'unset' });
    const reset = element('button', { type: 'button', textContent: '×', title: 'Reset', ariaLabel: `Reset ${key}`, hidden: !keys[key] });
    input.oninput = () => { input.className = ''; reset.hidden = false; set(key, input.value); };
    reset.onclick = () => { input.value = start; input.className = start === NONE ? 'unset' : ''; reset.hidden = true; set(key, key === title ? '' : undefined); };
    return element('span', { className: 'row' }, element('label', {}, input, name(key)), reset);
  };
  const row = (all: string[]) => element('div', { className: 'options' }, ...all.map(color));
  const box = element('fieldset', { className: 'options' }, element('legend', { textContent: title }),
    ...texts.map((key) => element('label', {}, name(key), element('input', { type: 'text', value: keys[key] ?? '', maxLength: 30, oninput: (e: Event) => {
      const { value } = e.target as HTMLInputElement;
      set(key, value || (key === title ? ' ' : undefined));
    } }))),
    ...flags.map((key) => element('label', {}, element('input', { type: 'checkbox', checked: key in keys, onchange: (e: Event) => set(key, (e.target as HTMLInputElement).checked ? '' : undefined) }), name(key))),
    row(colors.slice(0, 4)));
  if (colors.length > 4) box.append(element('details', { className: 'options', open: colors.slice(4).some((key) => key in keys) }, element('summary', {}, 'More colors'), row(colors.slice(4))));
  return box;
}

function panel() {
  const p = penguins[selected], { name, styles, colors, items } = parts.find((each) => each.name === part)!;
  for (const button of document.querySelectorAll('#parts button')) button.ariaPressed = String(button.textContent === part);
  $<HTMLInputElement>('#scale').value = String(p.scale);
  $('#flip').ariaPressed = String(p.flip);
  $<HTMLButtonElement>('#remove').disabled = penguins.length < 2;
  const mirrored = name === 'right wing' ? ' mirrored' : '';
  const side = / (left|right)$/;
  $('#panel').replaceChildren(
    ...items.filter(({ key }) => key in p.keys).map((item) => controls(item.key, item)),
    ...Object.entries(styles).map(([kind, values]) => element('fieldset', { className: 'tiles' + mirrored }, element('legend', { textContent: kind }),
      ...values.map((value) => tile(value, fileName(kind, value), (p.keys[kind] ?? 'normal') === value, () => { set(kind, value === 'normal' ? undefined : value); panel(); })))),
    ...items.length ? [element('fieldset', { className: 'tiles' + mirrored }, element('legend', { textContent: 'Items' }),
      ...items.map((item) => tile(mirrored || name === 'left wing' ? item.key.replace(side, '') : item.key, fileName(item.key), item.key in p.keys, () => toggle(item, items))))] : [],
    ...colors.length ? [controls('colors', { colors, flags: [], texts: [] })] : []);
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
  const source = $('#source').textContent!;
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

async function start() {
  const text = (url: string) => fetch(url).then((response) => response.ok ? response.text() : Promise.reject(Error(`Cannot load ${url}.`)));
  say('Loading TeX');
  const [sty, scenery, first] = await Promise.all(['tikzpingus.sty', 'scenery.tex', 'ready.json'].map(text));
  parts = readParts(sty);
  order = orderOf(parts);
  scenes = readScenes(scenery);
  const loaded = JSON.parse(first);
  defaults = loaded.colors;
  for (const [source, svg] of Object.entries<string>(loaded.layers)) layers.set(source, { svg });
  try {
    const state = JSON.parse(decodeURIComponent(location.hash.slice(1)));
    const number = (value: unknown, low: number, high: number) => Math.min(high, Math.max(low, Number(value) || 0));
    penguins = state.penguins.map((p: Penguin) => ({ x: number(p.x, -20, 20), y: number(p.y, -20, 20), scale: number(p.scale, .3, 2), flip: !!p.flip,
      keys: Object.fromEntries(Object.entries(p.keys).filter(([key, value]) => order.includes(key) && typeof value === 'string' && (/^[\w -]*$|^#[\da-f]{6}$/i.test(value) || / text$|^banner$/.test(key)))) }));
    if (scenes.some(({ name }) => name === state.scene)) scene = state.scene;
    if (!penguins.length) throw 0;
  } catch { penguins = [structuredClone(DEFAULT)]; }

  $('#parts').append(...parts.map(({ name }) => element('button', { type: 'button', textContent: name, onclick: () => { part = name; panel(); } })));
  for (const name of ['', ...scenes.map((s) => s.name)]) {
    const button = tile(name || 'none', name && 'scene-' + fileName(name), false, () => setScene(name));
    button.dataset.name = name;
    $('#scenes').append(button);
  }
  $('#add').onclick = () => {
    const p: Penguin = { ...structuredClone(DEFAULT), x: +(Math.max(...penguins.map((each) => each.x)) + 2.6).toFixed(2), y: penguins[selected].y };
    const background = scenes.find(({ name }) => name === scene);
    if (background && p.x > background.left + background.width - 1) p.x = +(background.left + 1.3).toFixed(2);
    penguins.push(p);
    selected = penguins.length - 1;
    arrange();
    panel();
  };
  $('#remove').onclick = remove;
  $('#flip').onclick = () => { penguins[selected].flip = !penguins[selected].flip; change(); panel(); };
  $('#scale').oninput = () => { penguins[selected].scale = +$<HTMLInputElement>('#scale').value; change(); };
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-type]')) button.onclick = () => download(button.dataset.type!);
  $('#copy').onclick = async () => {
    const copied = await navigator.clipboard.writeText($('#source').textContent!).then(() => true, () => false);
    $('#copy').textContent = copied ? 'Copied' : 'Select it below';
    setTimeout(() => $('#copy').textContent = 'Copy TeX', 1500);
  };
  panel();
  await setScene(scene);
}
start().catch((problem) => say(String(problem.message ?? problem)));
