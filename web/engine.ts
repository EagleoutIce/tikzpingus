// pdfTeX of BusyTeX as a function: used by the worker in the browser and by pack.ts at build time
export type Files = Record<string, Uint8Array | string>;

// all files that TeX may read are in one folder, so a few search paths are enough
const CONFIG = `TEXMFCNF = /tex
TEXINPUTS = .;/tex
TFMFONTS = /tex
T1FONTS = /tex
ENCFONTS = /tex
TEXFONTMAPS = /tex
TEXFORMATS = .;/tex
TEXPOOL = /tex
openin_any = a
openout_any = a
main_memory = 5000000
extra_mem_top = 4000000
extra_mem_bot = 4000000
font_mem_size = 2000000
pool_size = 6000000
buf_size = 1000000
hash_extra = 100000
max_strings = 200000
string_vacancies = 90000
pool_free = 47500
max_in_open = 15
param_size = 20000
save_size = 80000
stack_size = 10000
nest_size = 1000
trie_size = 1000000
hyph_size = 8191
expand_depth = 10000
`;
// the static data of the engine: it is restored after each run, as the engine expects a new process
const STATIC = 2 ** 26;

export async function boot(busytex: (options: object) => Promise<any>, wasm: WebAssembly.Module, files: Files) {
  const lines: string[] = [];
  const m = await busytex({
    thisProgram: '/bin/busytex', noInitialRun: true, print: (l: string) => lines.push(l), printErr: (l: string) => lines.push(l),
    preRun: [(module: any) => Object.assign(module.ENV, { TEXMFCNF: '/tex', max_print_line: '1000' })],
    instantiateWasm(imports: WebAssembly.Imports, done: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) {
      WebAssembly.instantiate(wasm, imports).then((instance) => done(instance, wasm));
      return {};
    },
  });
  for (const folder of ['/bin', '/tex', '/job']) m.FS.mkdirTree(folder);
  m.FS.writeFile('/bin/busytex', '');
  for (const [name, data] of Object.entries({ 'texmf.cnf': CONFIG, ...files })) m.FS.writeFile('/tex/' + name, data);
  m.FS.chdir('/job');
  const start = m.HEAPU8.slice(0, STATIC);

  // runs pdfTeX and returns what it printed; read() gives a file that it wrote
  return {
    run(args: string[], inputs: Files = {}): string {
      for (const name of m.FS.readdir('/job')) if (!name.startsWith('.')) m.FS.unlink('/job/' + name);
      for (const [name, data] of Object.entries(inputs)) m.FS.writeFile('/job/' + name, data);
      lines.length = 0;
      const open = new Set(m.FS.streams.filter(Boolean));
      try { m.callMain(args); } catch (problem) { lines.push('! ' + problem); }
      try { m._flush_streams?.(); } catch { /* the engine has ended */ }
      for (const stream of m.FS.streams) if (stream && !open.has(stream)) m.FS.close(stream);
      m.HEAPU8.fill(0).set(start);
      return lines.join('\n');
    },
    read: (name: string): Uint8Array<ArrayBuffer> | undefined => m.FS.analyzePath(name).exists ? m.FS.readFile(name) : undefined,
  };
}
export type Engine = Awaited<ReturnType<typeof boot>>;
