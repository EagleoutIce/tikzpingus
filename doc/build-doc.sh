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
flags=""
[ -n "$NOLINKS" ] && flags='\def\pinguDocLinks{0}'
doc=tikzpingus-doc

# Every example is a job of its own (build/sub_*.tex). They share a format with the preamble of the document,
# and only those are compiled whose source, preamble, or package changed (build/examples.md5 lists the finished ones).
# A format keeps no pdf objects, so the fadings of the package are declared again.
fadings=$(grep '^\\tikzfading\[' ../tex/tikzpingus.sty)
export fadings
compile() {
  printf '%s\n\\gdef\\TCBEXTERNALINPUT{"%s.tex"}\\tcbEXTERNALIZE\n' "$fadings" "$1" > "build/run_$1.tex"
  if pdflatex -fmt=build/examples -halt-on-error -interaction=batchmode -jobname="$1" -output-directory=build "build/run_$1.tex" > /dev/null
  then printf .
  else echo "example failed: $1 (see build/$1.log)" >&2; echo "$1.tex" >> build/failed; fi
  rm -f "build/run_$1.tex"
}
export -f compile

preamble() { sed '/^\\tcbEXTERNALIZE/,$d' $doc.tex; }

# returns 1 if there was nothing to do
examples() {
  local key stale
  key=$({ preamble; cat ../tex/*.sty xlistings/xlistings.sty; } | md5sum)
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

if [ "$1" = prepare ] || ! compgen -G 'build/sub_*.tex' > /dev/null; then
  echo "examples: writing their sources"
  pdflatex -interaction=nonstopmode -output-directory=build "\\def\\pinguDocDry{1}\\input{$doc}" > build/dry.log || true
fi
examples || echo "examples: up to date"
[ "$1" = prepare ] && exit 0

# The document is repeated until the examples, the references, and the index stop changing.
state() { { cat build/$doc*.{aux,toc,ind} 2> /dev/null || true; } | md5sum; }
stamp() { { echo "$flags"; cat $doc.tex ../tex/*.sty indexstyle.ist xlistings/*.sty build/examples.md5 build/$doc.pdf 2> /dev/null || true; } | md5sum; }
if [ "$(stamp)" = "$(cat build/stamp 2> /dev/null)" ]; then
  echo "up to date: build/$doc.pdf"
  exit 0
fi
for run in 1 2 3 4; do
  before=$(state)
  touch build/started
  pdflatex -interaction=nonstopmode -output-directory=build "$flags\\input{$doc}" > "build/run$run.log" &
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
  for idx in build/$doc*.idx; do makeindex -q -s indexstyle.ist -o "${idx%.idx}.ind" "$idx" 2> /dev/null; done
  [ "$(state)" = "$before" ] && break
done
stamp > build/stamp
echo "done: build/$doc.pdf"
