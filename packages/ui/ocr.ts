import { OCRClient, layoutFlags } from 'tesseract-wasm';
import { imageMasks, maxOcrRetryPixels, mergeOcrRetry, prepareOcrRetry } from '../core/image.ts';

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
      const initial = imageMasks(words, layoutFlags.StartOfLine, bitmap.width, bitmap.height);
      if (!initial.uncertain || initial.documentKind || bitmap.width * bitmap.height > maxOcrRetryPixels) return initial;
      signal.throwIfAborted();
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      canvas.width = canvas.height = 1;
      const retry = prepareOcrRetry(data, bitmap.width, bitmap.height);
      if (!retry) return initial;
      await engine.loadImage(new ImageData(retry.data, retry.width, retry.height));
      signal.throwIfAborted();
      const revised = imageMasks(await engine.getTextBoxes('word'), layoutFlags.StartOfLine, retry.width, retry.height, true);
      return mergeOcrRetry(initial, revised, retry.scale);
    };
    return await Promise.race([scan(), cancelled]);
  } finally {
    if (cancel) signal.removeEventListener('abort', cancel);
    void client?.destroy().catch(() => {});
  }
}
