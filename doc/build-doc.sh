#!/usr/bin/env bash
# Builds build/tikzpingus-doc.pdf.
#   ./build-doc.sh             full build
#   ./build-doc.sh prepare     only the examples
#   NOLINKS=1 ./build-doc.sh   without code-link (faster)
#   JOBS=4 ./build-doc.sh      number of parallel example jobs (default: all cores)
set -e -o pipefail
cd "$(dirname "$0")"
mkdir -p build
JOBS=${JOBS:-$(nproc)}
# pdfTeX keeps all included images open, which are more than the usual limit of 1024 files
ulimit -n "$(ulimit -Hn)" 2> /dev/null || true
flags=""
[ -n "$NOLINKS" ] && flags='\def\pinguDocLinks{0}'
doc=tikzpingus-doc

# Every example is a job of its own (build/sub_*.tex). They share a format with the preamble of the document,
# and only those are compiled whose source, preamble, or package changed (build/examples.md5 lists the finished ones).
# A fading of the format makes pdfTeX crash or hang (seen with PGF 3.1.12), so an example with one stops and loads the preamble itself.
stop='\makeatletter\def\pgf@sys@pdf@install@mask#1{\errmessage{This needs the preamble}}\makeatother'
export stop
run() { { pdflatex "${@:2}" -halt-on-error -interaction=batchmode -jobname="$1" -output-directory=build "build/run_$1.tex"; } > /dev/null 2>&1; }
slow() { sed '$d' build/examples.tex; echo "$1"; }
compile() {
  local go="\\gdef\\TCBEXTERNALINPUT{\"$1.tex\"}\\tcbEXTERNALIZE"
  [[ $1 == sub_pic-* ]] && go="\\pinguMakeImage{$1}" # a drawing of the text
  printf '%s\n%s\n' "$stop" "$go" > "build/run_$1.tex"
  if run "$1" -fmt=build/examples || { slow "$go" > "build/run_$1.tex"; run "$1"; }
  then printf .
  else echo "example failed: $1 (see build/$1.log)" >&2; echo "$1.tex" >> build/failed; fi
  rm -f "build/run_$1.tex"
}
export -f run slow compile

indices() { for idx in build/$doc*.idx; do makeindex -q -s indexstyle.ist -o "${idx%.idx}.ind" "$idx" 2> /dev/null; done; }
preamble() { sed '/^\\tcbEXTERNALIZE/,$d' $doc.tex; }

# returns 1 if there was nothing to do
examples() {
  local key stale
  key=$({ pdflatex --version; preamble; cat ../tex/*.sty xlistings/xlistings.sty; } | md5sum)
  if [ "$key" != "$(cat build/examples.key 2> /dev/null)" ] || [ ! -f build/examples.fmt ]; then
    rm -f build/examples.md5 build/examples.key
    { echo '\gdef\TCBEXTERNALINPUT{}\gdef\TCBEXTERNALSAFETY{2mm}\gdef\TCBEXTERNALPREAMBLE{}'; preamble; echo '\dump'; } > build/examples.tex
    pdflatex -ini -halt-on-error -interaction=batchmode -output-directory=build '&pdflatex' build/examples.tex > /dev/null \
      || { echo "the format of the examples failed, see build/examples.log" >&2; exit 1; }
    echo "$key" > build/examples.key
  fi
  touch build/examples.md5
  (cd build && md5sum sub_*.tex | sort) > build/examples.new
  stale=$({ comm -23 build/examples.new build/examples.md5 | cut -c35-
            cut -c35- build/examples.new | while read -r f; do [ -f "build/${f%.tex}.pdf" ] || echo "$f"; done; } | sort -u)
  [ -z "$stale" ] && return 1
  echo "examples: compiling $(wc -l <<< "$stale"), $JOBS at a time"
  : > build/failed
  sed 's/\.tex$//' <<< "$stale" | xargs -P "$JOBS" -I{} bash -c 'compile "$1"' _ {}
  echo
  grep -vFf build/failed build/examples.new > build/examples.md5 || true
  [ ! -s build/failed ] || exit 1
}

# The document reads the defaults of the keys from the package. This takes half a minute, so it runs next to the examples.
if ! grep -qis "$(md5sum < ../tex/tikzpingus.sty | cut -c-32)" build/$doc.scan; then
  pdflatex -interaction=batchmode -output-directory=build -jobname=scan "\\def\\pinguDocDry{2}\\input{$doc}" > /dev/null &
fi
if [ "$1" = prepare ] || ! compgen -G 'build/sub_*.tex' > /dev/null; then
  echo "examples: writing their sources"
  pdflatex -draftmode -interaction=nonstopmode -output-directory=build "\\def\\pinguDocDry{1}\\input{$doc}" > build/dry.log || true
  indices
fi
examples || echo "examples: up to date"
wait
[ ! -f build/scan.scan ] || mv build/scan.scan build/$doc.scan
[ "$1" = prepare ] && exit 0

# The document is repeated until the examples, the references, and the index stop changing.
state() { { cat build/$doc*.{aux,toc,ind} 2> /dev/null || true; } | md5sum; }
stamp() { { echo "$flags"; cat $doc.tex ../tex/*.sty indexstyle.ist xlistings/*.sty build/examples.md5 build/$doc.pdf 2> /dev/null || true; } | md5sum; }
if [ "$(stamp)" = "$(cat build/stamp 2> /dev/null)" ]; then
  echo "up to date: build/$doc.pdf"
  exit 0
fi
# The first run after the dry run only finds the page numbers (\pinguDocDraft), so it writes no pdf.
draft=""
[ -f build/$doc.pdf ] || draft='\def\pinguDocDraft{1}'
for run in 1 2 3 4 5; do
  before=$(state)
  touch build/started
  : > "build/run$run.log"
  pdflatex ${draft:+-draftmode} -interaction=nonstopmode -output-directory=build "$draft$flags\\input{$doc}" > "build/run$run.log" &
  pid=$!
  # show the page being typeset: updated in place on a terminal, else every 25th page
  tail -f --pid=$pid "build/run$run.log" | grep --line-buffered -o '\[[0-9]\+' | tr -d '[' | while read -r page; do
    if [ -t 1 ]; then printf '\rrun %s: page %s ' "$run" "$page"
    elif [ $((page % 25)) = 0 ]; then echo "run $run: page $page"; fi
  done
  [ -t 1 ] && echo
  status=0; wait $pid || status=$?
  # a new example has no image yet, which is no error
  examples && continue
  if [ $status != 0 ]; then
    echo "run $run failed, first error:" >&2
    grep -a -A4 '^!' "build/run$run.log" | head -12 >&2
    echo "full log: build/run$run.log" >&2
    exit 1
  fi
  # a run writes the sources of all examples, so older ones are no longer used
  find build -name 'sub_*.tex' ! -newer build/started | while read -r f; do rm -f "${f%.tex}".*; done
  indices
  [ -z "$draft" ] && [ "$(state)" = "$before" ] && break
  draft=""
done
stamp > build/stamp
echo "done: build/$doc.pdf"
