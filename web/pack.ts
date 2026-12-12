// Build step: dumps the format with the same engine as the browser, and draws the previews. node pack.ts ENGINE CACHE SITE
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import { boot, type Files } from './engine.ts';
import { pdfToSvg } from './svg.ts';
import { DEFAULT, PREAMBLE, engineSource, fileName, latexSource, orderOf, readKeys, readParts, readScenes, thumbOf } from './tex.ts';

const [engineFolder, work, site] = process.argv.slice(2);
const local = new URL('.', import.meta.url).pathname;
const sty = readFileSync(local + '../tex/tikzpingus.sty', 'utf8');
const parts = readParts(sty), order = orderOf(parts), scenes = readScenes(readFileSync(local + 'scenery.tex', 'utf8'));

// A format cannot hold the PDF objects of fadings, so \webfadings declares them again in each document
const preload = `${PREAMBLE}\\usetikzlibrary{calc,positioning,shapes.symbols,decorations.markings}\\makeatletter
\\def\\webfadings{\\makeatletter}\\let\\web@declare\\pgfdeclarefading
\\def\\pgfdeclarefading#1#2{\\g@addto@macro\\webfadings{\\pgfdeclarefading{#1}{#2}}}
\\usetikzlibrary{fadings}\\let\\web@fading\\tikzfading\\def\\tikzfading[#1]{\\g@addto@macro\\webfadings{\\tikzfading[#1]}}
\\usepackage{tikzpingus}\\let\\pgfdeclarefading\\web@declare\\let\\tikzfading\\web@fading
\\g@addto@macro\\webfadings{\\makeatother}\\makeatother\\csname sys_ensure_backend:\\endcsname`.replace('\\usepackage{tikzpingus}\n', '');

// one page for the default, each preview, and each background
const thumbs = parts.filter((part) => part.name !== 'right wing').flatMap((part) => thumbOf(part));
const pages = [latexSource([DEFAULT], '', order, true), ...thumbs.map((t) => latexSource([{ ...DEFAULT, keys: t.keys }], '', order, true)),
  ...scenes.map((scene) => latexSource([], scene.code, order, true))];
// the files that TeX reads for the formats and the pages, as the local TeX Live sees them
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const pdflatex = (...args: string[]) => execFileSync('pdflatex', ['-recorder', '-interaction=nonstopmode', '-halt-on-error', ...args],
  { cwd: work, env: { ...process.env, TEXINPUTS: local + '../tex:' }, maxBuffer: 2 ** 28 });
const inputs = (job: string) => Array.from(readFileSync(`${work}/${job}.fls`, 'utf8').matchAll(/^INPUT (\/.*)$/gm), (m) => m[1]).filter((f) => !/\.(fmt|cnf)$/.test(f));
writeFileSync(work + '/page.tex', preload + '\\dump');
// all drawings but the backgrounds in one document, and the background that has text
const join = (some: string[]) => {
  const split = some.map((page) => page.replace(PREAMBLE, '').split('\\begin{document}\n'));
  return `${split.map(([head]) => head).join('')}\\begin{document}\n${split.map(([, body]) => body.replace('\\end{document}', '')).join('')}\\end{document}\n`;
};
const drawings = pages.slice(0, 1 + thumbs.length);
const probe = `${preload}\\webfadings${join([...drawings, ...pages.filter((page) => page.includes('ttfamily'))])}`;
writeFileSync(work + '/probe.tex', probe);
pdflatex('-ini', '-etex', '-jobname=pdflatex', '*pdflatex.ini');
pdflatex('-ini', '-jobname=page', '&./pdflatex', 'page.tex');
pdflatex('probe.tex');
const files: Files = Object.fromEntries(['pdflatex', 'page', 'probe'].flatMap(inputs).map((f) => [f.split('/').pop()!, readFileSync(f)]));
files['language.dat'] = 'english hyphen.tex\n'; // other languages only make the format larger

const busytex = createRequire(import.meta.url)(engineFolder + '/busytex.cjs');
const engine = await boot(busytex, await WebAssembly.compile(readFileSync(engineFolder + '/busytex.wasm')), files);
function tex(output: string, args: string[], given: Files = {}) {
  const log = engine.run(['pdftex', '-interaction=nonstopmode', '-halt-on-error', ...args], given), result = engine.read('/job/' + output);
  if (!result || /^!/m.test(log)) throw new Error(/^!.*(\n.*){0,12}/m.exec(log)?.[0] ?? log.slice(-3000));
  return result;
}
const base = tex('pdflatex.fmt', ['-ini', '-etex', '-jobname=pdflatex', 'pdflatex.ini']);
const format = tex('page.fmt', ['-ini', '-jobname=page', '&pdflatex', 'page.tex'], { 'pdflatex.fmt': base, 'page.tex': preload + '\\dump' });

// the colors which a penguin has without further keys, so the page can show them: each is written to the log
const names = readKeys(sty).colorNames, page = (item: string, keys: string[]) => `\\begin{tikzpicture}\\pingu[${item}${item && ','}@post={\\def\\@col{\\csname pingu@color@${names[item]}\\endcsname}${keys
  .map((key) => `\\webcolor{${key}}{${names[key]}}`).join('')}}]\\end{tikzpicture}`;
const asked = parts.flatMap((part) => [page('', part.colors.filter((key) => names[key])), ...part.items.map((item) => page(item.key, item.colors.filter((key) => names[key])))]);
// a color that cannot be computed is an error in the log, its line does not count
const log = engine.run(['pdftex', '-interaction=nonstopmode', '-fmt=page', 'main.tex'], { 'page.fmt': format, 'main.tex': `\\webfadings\\makeatletter\\def\\webcolor#1#2{\\expandafter\\ifx\\csname pingu@color@#2\\endcsname\\relax\\else\\begingroup
  \\edef\\web@c{\\csname pingu@color@#2\\endcsname}\\def\\web@n{!hide}\\ifx\\web@c\\web@n\\else\\ifx\\web@c\\@empty\\else
  \\extractcolorspec\\web@c\\web@s\\expandafter\\convertcolorspec\\web@s{HTML}\\web@h\\immediate\\write16{COLOR #1=\\web@h}\\fi\\fi\\endgroup\\fi}\\makeatother
\\begin{document}\\makeatletter${asked.join('\n')}\\end{document}` });
const colors = Object.fromEntries([...log.matchAll(/(^!(?:(?!^COLOR )[^])*)?^COLOR (.*)=([\dA-F]{6})$/gm)]
  .filter((m) => !m[1]).map((m) => [m[2], '#' + m[3].toLowerCase()]));

const read = new Set<string>();
const draw = (page: string) => {
  const pdf = tex('main.pdf', ['-fmt=page', '-recorder', 'main.tex'], { 'page.fmt': format, 'main.tex': engineSource(page, true) });
  for (const [, name] of Buffer.from(engine.read('/job/main.fls')!).toString().matchAll(/^INPUT \/tex\/(.*)$/gm)) read.add(name);
  return pdf;
};
const drawn = draw(PREAMBLE + join(drawings));
const svgs = drawings.map((_, i) => pdfToSvg(drawn, `s${i}-`, thumbs[i - 1]?.view, i));
svgs.push(...scenes.map((_, i) => pdfToSvg(draw(pages[svgs.length + i]), `b${i}-`)));

const packed: Files = { 'page.fmt': format };
for (const name of read) if (files[name]) packed[name] = files[name];
// only the fonts that are here
const map = packed['pdftex.map'];
if (map) packed['pdftex.map'] = Buffer.from(Buffer.from(map as Uint8Array).toString('latin1').split('\n').filter((line) => /<(\S+\.pfb)/.exec(line)?.[1]! in files).join('\n') + '\n');
const sizes = JSON.stringify(Object.fromEntries(Object.entries(packed).map(([name, data]) => [name, data.length])));
writeFileSync(site + '/tex.gz', gzipSync(Buffer.concat([Buffer.from(sizes + '\n'), ...Object.values(packed) as Uint8Array[]]), { level: 9 }));
mkdirSync(site + '/thumbs', { recursive: true });
thumbs.forEach((t, i) => writeFileSync(`${site}/thumbs/${t.name}.svg`, svgs[i + 1]));
scenes.forEach((scene, i) => {
  const box = [scene.left, -scene.bottom - .75 * scene.width, scene.width, .75 * scene.width].map((v, k) => ((k < 2 ? v + 20.2 : v) * 72 / 2.54).toFixed(1));
  writeFileSync(`${site}/thumbs/scene-${fileName(scene.name)}.svg`, svgs[1 + thumbs.length + i].replace(/width="[^"]*" height="[^"]*" viewBox="[^"]*"/, `viewBox="${box.join(' ')}"`));
});
// the page shows this before the engine is there
writeFileSync(site + '/ready.json', JSON.stringify({ layers: { [pages[0]]: svgs[0] }, colors }));
console.log(`${pages.length} drawings, ${Object.keys(colors).length} colors, ${Object.keys(packed).length} TeX files`);
