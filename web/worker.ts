// The warm engine: one compile after the other, app.ts sends only what is still needed
import { boot, type Engine, type Files } from './engine.ts';
import { engineSource } from './tex.ts';
import { pdfToSvg } from './svg.ts';

declare const busytex: Parameters<typeof boot>[0];
declare function importScripts(url: string): void;

const unpack = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Cannot load ${url}.`);
  return response.body!.pipeThrough(new DecompressionStream('gzip'));
};

async function start(): Promise<Engine> {
  importScripts('busytex.js');
  const [wasm, pack] = await Promise.all([
    unpack('busytex.wasm.gz').then((body) => WebAssembly.compileStreaming(new Response(body, { headers: { 'Content-Type': 'application/wasm' } }))),
    unpack('tex.gz').then((body) => new Response(body).arrayBuffer()).then((buffer) => new Uint8Array(buffer)),
  ]);
  // a line with the names and sizes, then the files
  const end = pack.indexOf(10), files: Files = {};
  let at = end + 1;
  for (const [name, size] of Object.entries<number>(JSON.parse(new TextDecoder().decode(pack.subarray(0, end))))) files[name] = pack.subarray(at, at += size);
  return boot(busytex, wasm, files);
}

const engine = start();
engine.then(() => postMessage({ ready: true }), (problem) => postMessage({ ready: true, error: String(problem.message ?? problem) }));

onmessage = async ({ data: { id, source, svg, marks } }: MessageEvent<{ id: number; source: string; svg: boolean; marks?: string }>) => {
  try {
    const { run, read } = await engine;
    const log = run(['pdftex', '-fmt=page', '-interaction=nonstopmode', '-halt-on-error', 'main.tex'], { 'main.tex': engineSource(source, svg, marks) });
    const pdf = read('/job/main.pdf');
    if (!pdf || /^!/m.test(log)) throw new Error(/^!.*(\n.*){0,3}/m.exec(log)?.[0] ?? log.slice(-500));
    const colors = Object.fromEntries(Array.from(log.matchAll(/^COLOR (.*)=([\dA-F]{6})$/gm), (m) => [m[1], '#' + m[2].toLowerCase()]));
    postMessage({ id, result: svg ? pdfToSvg(pdf, `p${id}-`) : pdf, colors });
  } catch (problem) {
    postMessage({ id, error: String((problem as Error).message ?? problem) });
  }
};
