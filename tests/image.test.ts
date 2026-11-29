import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyImageMasks, checkImageDimensions, imageFormat, imageMasks, type OcrWord } from '../packages/core/image.ts';

test('OCR finds sensitive word regions across lines and replaces only selected pixels', () => {
  const fixture = [
    ['Customer', 0, 0, 1, 0.99], ['ID:', 12, 0, 0, 0.99], ['48372651', 25, 0, 0, 0.99],
    ['Refund:', 0, 20, 1, 0.99], ['$48', 20, 20, 0, 0.99],
  ] as const;
  const words: OcrWord[] = fixture.map(([text, left, top, flags, confidence]) => ({
    text, flags, confidence, rect: { left, top, right: left + 10, bottom: top + 6 },
  }));
  const result = imageMasks(words, 1, 100, 60);
  assert.deepEqual(result, { boxes: [{ left: 22, top: 0, right: 38, bottom: 9 }], uncertain: false });
  const rgba = new Uint8Array(100 * 60 * 4).fill(255);
  applyImageMasks(rgba, 100, result.boxes);
  assert.deepEqual(Array.from(rgba.subarray(25 * 4, 26 * 4)), [0, 0, 0, 255]);
  assert.equal(rgba[(100 * 20 + 25) * 4], 255);
  words[2] = { ...words[2], confidence: 0.5 };
  assert.equal(imageMasks(words, 1, 100, 60).uncertain, true);
  assert.equal(imageMasks([], 1, 100, 60).uncertain, true);
  assert.throws(() => imageMasks(words, 1, 10, 60), /coordinates/);
  assert.throws(() => checkImageDimensions(8192, 8192), /limit/);
  assert.equal(imageFormat(new Uint8Array([255, 216, 255])), 'jpeg');
  assert.equal(imageFormat(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])), 'png');
  assert.equal(imageFormat(new Uint8Array([1, 2, 3])), undefined);
});
