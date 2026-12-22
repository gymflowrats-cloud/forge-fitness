// Barcode decoding (loaded only when scanning; iOS Safari has no built-in BarcodeDetector).
import { BarcodeFormat, BinaryBitmap, DecodeHintType, HTMLCanvasElementLuminanceSource, HybridBinarizer, MultiFormatReader } from '@zxing/library';
import { validBarcode } from './barcode';
import { decodeUpcE } from './upce';

const reader = new MultiFormatReader();
reader.setHints(new Map<DecodeHintType, unknown>([
  [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A]],
  [DecodeHintType.TRY_HARDER, true],
]));

/** UPC-E on several lines around the middle. Two lines must agree, since the format has little redundancy. */
function readUpcE(image: BinaryBitmap): string | null {
  const seen = new Set<string>();
  for (let i = 1; i < 16; i++) {
    const row = image.getBlackRow(Math.floor((image.getHeight() * i) / 16), null as never);
    const runs: number[] = [];
    let black = false;
    let n = 0;
    for (let x = 0; x < row.getSize(); x++) {
      if (row.get(x) === black) n++;
      else {
        runs.push(n);
        black = !black;
        n = 1;
      }
    }
    runs.push(n);
    const code = decodeUpcE(runs);
    if (code && seen.has(code)) return code;
    if (code) seen.add(code);
  }
  return null;
}

/** The barcode in a canvas, or null. */
export function readCanvas(canvas: HTMLCanvasElement): string | null {
  const load = () => new BinaryBitmap(new HybridBinarizer(new HTMLCanvasElementLuminanceSource(canvas)));
  try {
    const text = reader.decodeWithState(load()).getText();
    if (validBarcode(text)) return text;
  } catch {
    /* no EAN or UPC-A in this frame */
  }
  try {
    return readUpcE(load()); // a fresh copy: the library turns the first one sideways when it finds nothing
  } catch {
    return null; // too low contrast to read a line
  } finally {
    reader.reset();
  }
}
