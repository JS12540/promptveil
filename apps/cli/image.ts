import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import { createOCREngine, layoutFlags } from 'tesseract-wasm';
import { applyImageMasks, checkEncodedImage, checkImageDimensions, imageMasks, maxImageBytes,
  mergeOcrRetry, prepareOcrRetry } from '../../packages/core/image.ts';

export async function protectImage(args: string[]) {
  const { values } = parseArgs({ args, options: { file: { type: 'string' }, out: { type: 'string' } } });
  if (!values.file || !values.out || !/\.png$/i.test(values.out)) throw new Error('Use --file INPUT --out OUTPUT.png');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of createReadStream(values.file)) {
    size += chunk.length;
    if (size > maxImageBytes) throw new Error('Image exceeds the file limit');
    chunks.push(chunk);
  }
  const result = await redactImageBytes(Buffer.concat(chunks));
  if (result.documentKind) {
    process.stderr.write(`PromptVeil: possible ${result.documentKind} document. No file was written.\n`);
    process.exitCode = 2;
    return;
  }
  if (result.uncertain || !result.maskCount) {
    process.stderr.write('PromptVeil: image needs visual review in the private composer. No file was written.\n');
    process.exitCode = 2;
    return;
  }
  await writeFile(values.out, result.png, { flag: 'wx' });
  process.stdout.write('PromptVeil: protected PNG written. Review the image before attaching it.\n');
}

export async function redactImageBytes(input: Buffer, expectedFormat?: 'png' | 'jpeg') {
  const format = checkEncodedImage(input);
  if (expectedFormat && format !== expectedFormat) throw new Error('Image format mismatch');
  const image = format === 'png' ? PNG.sync.read(input) : jpeg.decode(input, { maxResolutionInMP: 12, maxMemoryUsageInMB: 128 });
  checkImageDimensions(image.width, image.height);
  // Remove hidden RGB beneath transparent pixels before OCR and export.
  for (let index = 0; index < image.data.length; index += 4) {
    const alpha = image.data[index + 3] / 255;
    if (alpha === 1) continue;
    for (let channel = 0; channel < 3; channel++) {
      image.data[index + channel] = Math.round(image.data[index + channel] * alpha + 255 * (1 - alpha));
    }
    image.data[index + 3] = 255;
  }

  const model = readFile(new URL('../../packages/core/assets/eng.traineddata.gz', import.meta.url));
  const devanagariModel = readFile(new URL('../../packages/core/assets/deva.traineddata.gz', import.meta.url));
  const wasm = readFile(new URL('./tesseract-core.wasm', import.meta.resolve('tesseract-wasm')));
  const [modelBytes, devanagariModelBytes, wasmBinary] = await Promise.all([model, devanagariModel, wasm]);
  let engine = await createOCREngine({ wasmBinary });
  try {
    engine.loadModel(gunzipSync(modelBytes));
    const data = new Uint8ClampedArray(image.data);
    engine.loadImage({ data, width: image.width, height: image.height, colorSpace: 'srgb' });
    let scan = imageMasks(engine.getTextBoxes('word'), layoutFlags.StartOfLine, image.width, image.height);
    if (scan.uncertain && !scan.documentKind) {
      const retry = prepareOcrRetry(data, image.width, image.height);
      if (retry) {
        engine.loadImage({ data: retry.data, width: retry.width, height: retry.height, colorSpace: 'srgb' });
        const revised = imageMasks(engine.getTextBoxes('word'), layoutFlags.StartOfLine, retry.width, retry.height, true);
        scan = mergeOcrRetry(scan, revised, retry.scale);
      }
    }
    if ((scan.uncertain || scan.documentKind === 'identity') && image.width * image.height <= 6_000_000) {
      engine.destroy();
      engine = await createOCREngine({ wasmBinary });
      engine.loadModel(gunzipSync(devanagariModelBytes));
      engine.loadImage({ data, width: image.width, height: image.height, colorSpace: 'srgb' });
      let hindi = imageMasks(engine.getTextBoxes('word'), layoutFlags.StartOfLine, image.width, image.height);
      if (hindi.uncertain) {
        const retry = prepareOcrRetry(data, image.width, image.height);
        if (retry) {
          engine.loadImage({ data: retry.data, width: retry.width, height: retry.height, colorSpace: 'srgb' });
          const revised = imageMasks(engine.getTextBoxes('word'), layoutFlags.StartOfLine, retry.width, retry.height, true);
          hindi = mergeOcrRetry(hindi, revised, retry.scale);
        }
      }
      const boxes = [...scan.boxes];
      for (const box of hindi.boxes) {
        if (!boxes.some(existing => existing.left === box.left && existing.top === box.top &&
            existing.right === box.right && existing.bottom === box.bottom)) boxes.push(box);
      }
      scan = { boxes, uncertain: scan.uncertain && hindi.uncertain, documentKind: scan.documentKind ?? hindi.documentKind };
    }
    const { boxes, uncertain, documentKind } = scan;
    applyImageMasks(image.data, image.width, boxes);
    const output = new PNG({ width: image.width, height: image.height });
    output.data = image.data;
    return { png: PNG.sync.write(output), uncertain, documentKind, maskCount: boxes.length };
  } finally {
    engine.destroy();
  }
}
