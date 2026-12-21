import { encode } from "ziran/qr/encode";

/** An SVG path of a QR code's dark modules, with the four-module quiet zone
 * included in `size`. Undefined when the text does not fit. */
export function qrDrawing(
  text: string,
  level: "L" | "M" | "Q" | "H"
): { size: number; path: string } | undefined {
  const code = encode(text, level);
  if (!code.ok) {
    return undefined;
  }
  let drawing = "";
  for (let y = 0; y < code.size; y++) {
    for (let x = 0; x < code.size; x++) {
      if (code.modules[y * code.size + x] === 0) {
        continue;
      }
      const start = x;
      while (x + 1 < code.size && code.modules[y * code.size + x + 1] !== 0) {
        x++;
      }
      drawing +=
        "M" + (start + 4) + " " + (y + 4) + "h" + (x - start + 1) + "v1H" + (start + 4) + "z";
    }
  }
  return { size: code.size + 8, path: drawing };
}
