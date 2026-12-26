/** Blanks out comments, strings and preprocessor lines, keeping every other character where it was. */
function mask(code: string): string {
  const blank = (m: string) => m.replace(/[^\n]/g, ' ');
  return code.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|R"(\w*)\([\s\S]*?\)\1"|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, blank).replace(/^[ \t]*#(?:[^\n]*\\\n)*[^\n]*/gm, blank);
}

/** The functions a sketch defines at its top level, and where the first one starts. */
function functions(code: string): { prototypes: string[]; first: number } {
  const text = mask(code), prototypes: string[] = [];
  let depth = 0, from = 0, first = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '{') {
      const head = text.slice(from, i);
      const m = /^\s*((?:[\w:<>,*&]|\s)+?[\s*&])([A-Za-z_]\w*)\s*\(([^{}]*)\)\s*$/.exec(head);
      if (depth === 0 && m && !/^\s*(?:template|class|struct|enum|union|namespace|typedef|extern|else|return)\b/.test(m[1]!) && !m[1]!.includes('::(')) {
        if (first < 0) first = from + head.search(/\S/);
        // A default value may only be given once, so those functions are left as they are.
        if (!m[3]!.includes('=')) prototypes.push(`${`${m[1]}${m[2]}(${m[3]})`.replace(/\s+/g, ' ').trim()};`);
      }
      depth++;
    } else if (c === '}') { depth = Math.max(0, depth - 1); if (!depth) from = i + 1; }
    else if (c === ';' && !depth) from = i + 1;
  }
  return { prototypes, first };
}

/** Turns an .ino into C++ as the Arduino tools do: functions may be used above where they're written. */
export function toCpp(code: string): string {
  const { prototypes, first } = functions(code), start = '#include <Arduino.h>\n#line 1 "sketch.ino"\n';
  if (first < 0) return start + code;
  const before = code.slice(0, first), line = before.split('\n').length, column = first - (before.lastIndexOf('\n') + 1);
  return `${start}${before}\n${prototypes.join('\n')}\n#line ${line} "sketch.ino"\n${' '.repeat(column)}${code.slice(first)}`;
}

/** What a file includes, by name. */
export const includesOf = (code: string) => [...code.matchAll(/^[ \t]*#[ \t]*include[ \t]*[<"]([^>"\n]+)[>"]/gm)].map((m) => m[1]!);
