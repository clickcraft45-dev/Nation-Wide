/**
 * Code 128 barcodes for the AWB label, drawn as SVG so they print sharp at any size with no
 * library. Carriers and resellers scan AWBs as Code 128: an all-digit number of even length is
 * encoded in set C (two digits per symbol, the shortest bars), anything else in set B.
 */

/** Bar and space widths of each symbol value 0 to 106, in modules, starting with a bar. */
export const CODE128_PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
] as const;

const START_B = 104;
const START_C = 105;
const STOP = 106;

/** The symbol values for `text`, start and check symbols included, stop excluded. */
export function code128Values(text: string): number[] {
  if (text.length === 0) throw new Error("Nothing to encode");
  if (/^\d+$/.test(text) && text.length % 2 === 0) {
    const values = [START_C];
    for (let i = 0; i < text.length; i += 2) values.push(Number(text.slice(i, i + 2)));
    return withCheck(values);
  }
  const values = [START_B];
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code < 32 || code > 127) throw new Error(`Cannot encode "${ch}" in Code 128`);
    values.push(code - 32);
  }
  return withCheck(values);
}

function withCheck(values: number[]): number[] {
  // The start symbol counts once; every symbol after it counts by its position.
  const sum = values.reduce((acc, v, i) => acc + v * Math.max(i, 1), 0);
  return [...values, sum % 103];
}

/** Alternating bar and space widths in modules for the whole barcode, stop included. */
export function code128Widths(text: string): number[] {
  return [...code128Values(text), STOP].flatMap((v) => CODE128_PATTERNS[v].split("").map(Number));
}

/** The bars as [x, width] in modules, for drawing. Total width is `modules`. */
export function code128Bars(text: string): { bars: [number, number][]; modules: number } {
  const bars: [number, number][] = [];
  let x = 0;
  code128Widths(text).forEach((w, i) => {
    if (i % 2 === 0) bars.push([x, w]);
    x += w;
  });
  return { bars, modules: x };
}
