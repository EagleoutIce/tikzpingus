#!/usr/bin/env bash
# Builds the page into web/build/site: build.sh [serve [PORT]]
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
engine=$PWD/build/engine packed=$PWD/build/packed new=$PWD/build/new site=$PWD/build/site
mkdir -p "$engine"

# pdfTeX as WebAssembly, see the footer of the page
release=https://github.com/TeXlyre/texlyre-busytex-build/releases/download/build_wasm_46ebb6216a5c1fe63dd1dc885831d1a8cef2dc86_31802832436_1
sums='875b87795162cb26b15bd93cffa2e8739bcb900d623ab904029b39402508a1a4  busytex.js
8d1988fc58cd1611c3cbd6bd986c3e607e5ff44f1d94252207ff7aae4cee72e0  busytex.wasm'
for file in busytex.js busytex.wasm; do
  [[ -f $engine/$file ]] || curl -fL --retry 4 -o "$engine/$file" "$release/$file"
done
(cd "$engine" && sha256sum --quiet -c <<< "$sums")

# the format and the previews are kept as long as the package and the code for them stay
key=$(cat ../tex/tikzpingus.sty scenery.tex engine.ts tex.ts svg.ts type1.ts pack.ts | sha256sum)
if [[ $(cat "$packed/key" 2> /dev/null) != "$key" ]]; then
  cp "$engine/busytex.js" "$engine/busytex.cjs"
  rm -rf "$packed" && mkdir -p "$packed"
  node pack.ts "$engine" "$PWD/build/work" "$packed"
  gzip -9c "$engine/busytex.wasm" > "$packed/busytex.wasm.gz"
  echo "$key" > "$packed/key"
fi

rm -rf "$new" && mkdir -p "$new"
cp -r "$packed/." index.html style.css scenery.tex ../tex/tikzpingus.sty "$engine/busytex.js" "$new"
rm "$new/key" && touch "$new/.nojekyll"
esbuild=(esbuild)
command -v esbuild > /dev/null || esbuild=(npx -y esbuild@0.28)
"${esbuild[@]}" app.ts worker.ts --bundle --minify --log-level=warning --outdir="$new"
# a page that is open keeps working until it is reloaded
rm -rf "$site.old" && { [[ ! -d $site ]] || mv "$site" "$site.old"; } && mv "$new" "$site" && rm -rf "$site.old"

if [[ ${1:-} == serve ]]; then
  exec python3 - "${2:-8001}" "$site" << 'EOF'
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()
    def log_message(self, *_): pass
print(f'http://127.0.0.1:{sys.argv[1]}/', flush=True)
ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1])), partial(Handler, directory=sys.argv[2])).serve_forever()
EOF
fi
