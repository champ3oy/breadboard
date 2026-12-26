import type { Point } from './geometry.ts';

/** A plain line font for the board's printing, on a 4 × 6 grid: each pair of digits is a point. */
const GLYPHS: Record<string, string> = {
  A: '0602204246,0444', B: '00063645443303,0030414233', C: '4130100105163645', D: '00062644422000', E: '40000646,0333', F: '400006,0333',
  G: '41301001051636454323', H: '0006,4046,0343', I: '1030,2026,1636', J: '4045361605', K: '0006,400346', L: '000646', M: '0600234046', N: '06004640',
  O: '103041453616050110', P: '06003041423303', Q: '103041453616050110,2446', R: '06003041423303,2346', S: '413010010213334445361605', T: '0040,2026',
  U: '000516364540', V: '002640', W: '0016233640', X: '0046,4006', Y: '002340,2326', Z: '00400646',
  0: '103041453616050110,0541', 1: '112026,1636', 2: '01103041420646', 3: '01103041423313,334445361605', 4: '36300444', 5: '400002324345361605',
  6: '4030120305163645443303', 7: '004016', 8: '103041423313020110,133344453616050413', 9: '43130201103041442616',
  '-': '1333', '+': '2125,0343', '.': '2526', '/': '4006',
};

/** Text as lines, centred on a point. `size` is the height of a capital. */
export function textLines(text: string, at: Point, size: number): Point[][] {
  const chars = [...text.toUpperCase().replace(/–/g, '-')].filter((c) => c === ' ' || GLYPHS[c]);
  const u = size / 6, x0 = at.x - ((chars.length * 6 - 2) * u) / 2, y0 = at.y - size / 2;
  return chars.flatMap((c, i) => (GLYPHS[c] ?? '').split(',').filter(Boolean).map((s) => (s.match(/../g) ?? []).map((p) => ({ x: x0 + (i * 6 + Number(p[0])) * u, y: y0 + Number(p[1]) * u }))));
}
