// The outlines of the Type 1 fonts that pdfTeX embeds, as SVG paths in units of 1/1000.

const decrypt = (data: Uint8Array, key: number, skip: number) => {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    out[i] = data[i] ^ (key >> 8);
    key = ((data[i] + key) * 52845 + 22719) & 0xffff;
  }
  return out.subarray(skip);
};
const latin1 = new TextDecoder('latin1');

export function readFont(file: Uint8Array) {
  const text = latin1.decode(file), start = text.indexOf('eexec') + 6;
  const data = decrypt(file.subarray(start), 55665, 4), secret = latin1.decode(data);
  const codes = new Map(Array.from(text.slice(0, start).matchAll(/dup (\d+) ?\/(\S+) put/g), (m) => [+m[1], m[2]]));
  const skip = +(/\/lenIV (\d+)/.exec(secret)?.[1] ?? 4), subrs: Uint8Array[] = [], glyphs = new Map<string, Uint8Array>();
  const entry = /(?:dup (\d+)|\/(\S+)) (\d+) (?:RD|-\|) /g;
  for (let m; (m = entry.exec(secret));) {
    const code = decrypt(data.subarray(entry.lastIndex, entry.lastIndex += +m[3]), 4330, skip);
    if (m[1]) subrs[+m[1]] = code; else glyphs.set(m[2], code);
  }

  function outline(name: string): string {
    let d = '', x = 0, y = 0, flex: number[] | undefined;
    const stack: number[] = [], returned: number[] = [];
    const move = (dx: number, dy: number) => {
      x += dx; y += dy;
      if (flex) flex.push(x, y); else d += `M${x} ${y}`;
    };
    const line = (dx: number, dy: number) => { x += dx; y += dy; d += `L${x} ${y}`; };
    const curve = (a: number, b: number, c: number, e: number, f: number, g: number) => {
      d += `C${x + a} ${y + b} ${x + a + c} ${y + b + e} ${x += a + c + f} ${y += b + e + g}`;
    };
    const run = (code?: Uint8Array) => {
      for (let i = 0; code && i < code.length;) {
        const v = code[i++], s = stack;
        if (v >= 32) {
          s.push(v < 247 ? v - 139 : v < 251 ? (v - 247) * 256 + code[i++] + 108 : v < 255 ? -(v - 251) * 256 - code[i++] - 108
            : (code[i++] << 24) | (code[i++] << 16) | (code[i++] << 8) | code[i++]);
          continue;
        }
        if (v === 10) { run(subrs[s.pop()!]); continue; }
        if (v === 11) return;
        if (v === 12) {
          const w = code[i++];
          if (w === 12) { const b = s.pop()!; s.push(s.pop()! / b); continue; }
          if (w === 17) { s.push(returned.pop() ?? 0); continue; }
          if (w === 16) { // the subroutines 0 to 2 draw flat curves
            const other = s.pop()!, args = s.splice(s.length - 1 - s[s.length - 1]).slice(0, -1);
            if (other === 1) flex = [];
            else if (other === 0 && flex) {
              d += `C${flex.slice(2, 8).join(' ')}C${flex.slice(8, 14).join(' ')}`;
              flex = undefined;
              returned.push(y, x);
            } else if (other !== 2) returned.push(...args.reverse());
            continue;
          }
          if (w === 33 || w === 7) [x, y] = s;
        } else if (v === 13) [x, y] = [s[0], 0];
        else if (v === 21) move(s[0], s[1]);
        else if (v === 22) move(s[0], 0);
        else if (v === 4) move(0, s[0]);
        else if (v === 5) line(s[0], s[1]);
        else if (v === 6) line(s[0], 0);
        else if (v === 7) line(0, s[0]);
        else if (v === 8) curve(s[0], s[1], s[2], s[3], s[4], s[5]);
        else if (v === 30) curve(0, s[0], s[1], s[2], s[3], 0);
        else if (v === 31) curve(s[0], 0, s[1], s[2], 0, s[3]);
        else if (v === 9) d += 'Z';
        s.length = 0;
      }
    };
    run(glyphs.get(name));
    return d;
  }
  return { codes, outline };
}
