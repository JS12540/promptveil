import { OCRClient, layoutFlags } from 'tesseract-wasm';
import { imageMasks, maxOcrRetryPixels, mergeOcrRetry, prepareOcrRetry } from '../core/image.ts';
import { scanVisualRegions } from './visual.ts';

export async function scanImageBitmap(bitmap: ImageBitmap, signal: AbortSignal) {
  const clients: OCRClient[] = [];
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
      let engine = new OCRClient({ wasmBinary });
      clients.push(engine);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      canvas.width = canvas.height = 1;
      const scanModel = async (bytes: ArrayBuffer) => {
        signal.throwIfAborted();
        await engine.loadModel(bytes);
        await engine.loadImage(bitmap);
        signal.throwIfAborted();
        const initial = imageMasks(await engine.getTextBoxes('word'), layoutFlags.StartOfLine, bitmap.width, bitmap.height,
          false, true);
        if ((!initial.uncertain && !initial.documentKind) || bitmap.width * bitmap.height > maxOcrRetryPixels) return initial;
        const retry = prepareOcrRetry(data, bitmap.width, bitmap.height);
        if (!retry) return initial;
        await engine.loadImage(new ImageData(retry.data, retry.width, retry.height));
        signal.throwIfAborted();
        const revised = imageMasks(await engine.getTextBoxes('word'), layoutFlags.StartOfLine, retry.width, retry.height,
          true, true);
        return mergeOcrRetry(initial, revised, retry.scale);
      };
      const english = await scanModel(modelBytes);
      let textResult = english;
      // Devanagari OCR is local and covers Hindi, Marathi, Nepali, Sanskrit,
      // and English. Run it only when English is incomplete or flags an ID.
      if ((english.uncertain || english.documentKind) && bitmap.width * bitmap.height <= maxOcrRetryPixels) {
        signal.throwIfAborted();
        try {
          const regional = await fetch(new URL('./ocr/deva.traineddata.gz', import.meta.url), { signal });
          if (regional.ok && regional.body) {
            const regionalBytes = await new Response(regional.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
            const englishEngine = engine;
            await englishEngine.destroy();
            clients.splice(clients.indexOf(englishEngine), 1);
            signal.throwIfAborted();
            engine = new OCRClient({ wasmBinary });
            clients.push(engine);
            textResult = combineScans(english, await scanModel(regionalBytes));
          }
        } catch (error) {
          if (signal.aborted) throw error;
        }
      }
      signal.throwIfAborted();
      const visual = await scanVisualRegions(bitmap, signal);
      return {
        ...textResult,
        boxes: [...textResult.boxes, ...visual.faces, ...visual.codes],
        visual,
      };
    };
    return await Promise.race([scan(), cancelled]);
  } finally {
    if (cancel) signal.removeEventListener('abort', cancel);
    for (const client of clients) void client.destroy().catch(() => {});
  }
}

function combineScans(first: ReturnType<typeof imageMasks>, second: ReturnType<typeof imageMasks>) {
  const boxes = [...first.boxes];
  for (const box of second.boxes) {
    const duplicate = boxes.some(existing => existing.left === box.left && existing.top === box.top &&
      existing.right === box.right && existing.bottom === box.bottom);
    if (!duplicate) boxes.push(box);
  }
  return {
    boxes,
    uncertain: first.uncertain && second.uncertain,
    documentKind: first.documentKind ?? second.documentKind,
  };
}
