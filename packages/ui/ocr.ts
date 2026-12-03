import { OCRClient, layoutFlags } from 'tesseract-wasm';
import { imageMasks } from '../core/image.ts';

export async function scanImageBitmap(bitmap: ImageBitmap, signal: AbortSignal) {
  let client: OCRClient | undefined;
  let cancel: (() => void) | undefined;
  try {
    const cancelled = new Promise<never>((_, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
    });
    const scan = async () => {
      signal.throwIfAborted();
      const [model, wasm] = await Promise.all([
        fetch(new URL('./ocr/eng.traineddata.gz', import.meta.url), { signal }),
        fetch(new URL('./ocr/tesseract-core.wasm', import.meta.url), { signal }),
      ]);
      if (!model.ok || !model.body || !wasm.ok) throw new Error('OCR assets unavailable');
      const [modelBytes, wasmBinary] = await Promise.all([
        new Response(model.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
        wasm.arrayBuffer(),
      ]);
      signal.throwIfAborted();
      const engine = client = new OCRClient({ wasmBinary });
      await engine.loadModel(modelBytes);
      signal.throwIfAborted();
      await engine.loadImage(bitmap);
      signal.throwIfAborted();
      const words = await engine.getTextBoxes('word');
      return imageMasks(words, layoutFlags.StartOfLine, bitmap.width, bitmap.height);
    };
    return await Promise.race([scan(), cancelled]);
  } finally {
    if (cancel) signal.removeEventListener('abort', cancel);
    void client?.destroy().catch(() => {});
  }
}
