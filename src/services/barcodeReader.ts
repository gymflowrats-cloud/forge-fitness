// Barcode decoding (loaded only when scanning; iOS Safari has no built-in BarcodeDetector).
import { BarcodeFormat, BinaryBitmap, DecodeHintType, HTMLCanvasElementLuminanceSource, HybridBinarizer, MultiFormatReader } from '@zxing/library';
import { validBarcode } from './barcode';

const reader = new MultiFormatReader();
reader.setHints(new Map<DecodeHintType, unknown>([
  [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]],
  [DecodeHintType.TRY_HARDER, true],
]));

/** The barcode in a canvas, or null. */
export function readCanvas(canvas: HTMLCanvasElement): string | null {
  try {
    const text = reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(new HTMLCanvasElementLuminanceSource(canvas)))).getText();
    return validBarcode(text) ? text : null;
  } catch {
    return null; // nothing found in this frame
  } finally {
    reader.reset();
  }
}
