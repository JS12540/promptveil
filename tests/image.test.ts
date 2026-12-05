import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { createOCREngine } from 'tesseract-wasm';
import { guardCursorImages } from '../apps/cli/agents.ts';
import { redactImageBytes } from '../apps/cli/image.ts';
import { applyImageMasks, canAutoAttachIdentityImage, checkImageDimensions, expandImageMask, imageFormat, imageMasks,
  looksLikeFinancialDocument, looksLikeIdentityDocument, mergeOcrRetry, prepareOcrRetry, type OcrWord } from '../packages/core/image.ts';

test('OCR finds sensitive word regions across lines and replaces only selected pixels', () => {
  const fixture = [
    ['Customer', 0, 0, 1, 0.99], ['ID:', 12, 0, 0, 0.99], ['48372651', 25, 0, 0, 0.99],
    ['Refund:', 0, 20, 1, 0.99], ['$48', 20, 20, 0, 0.99],
  ] as const;
  const words: OcrWord[] = fixture.map(([text, left, top, flags, confidence]) => ({
    text, flags, confidence, rect: { left, top, right: left + 10, bottom: top + 6 },
  }));
  const result = imageMasks(words, 1, 100, 60);
  assert.deepEqual(result, { boxes: [{ left: 22, top: 0, right: 38, bottom: 9 }], uncertain: false, documentKind: undefined });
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

test('automatic screening flags identity documents even when the full ID number is absent', () => {
  const fixtures = [
    'Aadhaar\nGovernment of India',
    'UIDAI\nXXXX XXXX 0000',
    'Income Tax Department\nPermanent Account\nNumber Card',
    'Passport\nUnited States of America',
    'Driver License\nProvince of Ontario',
    'Driving Licence\nUnited Kingdom',
    'National Identity Card\nRepublic of Kenya',
    'UNITED KINGDOM\nDRIVING LICENCE',
    'United States of America\nEmployment Authorization Document',
    'United States of America\nSocial Security Card',
    'United States Passport Card',
    'Canada\nPermanent Resident Card',
    'European Union\nNational Identity Photocard',
    'Ireland\nIrish Residence Permit',
    'Ireland\nPublic Services Card',
    'United Kingdom\nCertificate of Naturalisation',
    'European Union\nBirth Certificate',
    'Australia\nImmiCard',
    'New Zealand\nDriver Licence',
    'Carte Nationale d’Identité\nRépublique française',
    'Documento Nacional de Identidad\nEspaña',
    'Cédula de Identidad\nRepública de Chile',
    'Passaporte\nRepública Federativa do Brasil',
    'Personalausweis\nBundesrepublik Deutschland',
    'Carta d’identità\nRepubblica Italiana',
    'P<UTOEXAMPLE<<TEST<PERSON<<<<<<<<<<<<<<<<<<',
    'I<UTOREVIEW<<SYNTHETIC<<<<<<<<<<',
    'P P U T O E X A M P L E < < T E S T < P E R S O N',
  ];
  for (const text of fixtures) assert.equal(looksLikeIdentityDocument(text), true, text);
  for (const text of ['Draft a reply about the damaged shipment', 'Refund amount $48', 'Government of India weather report',
    'Product ID: 48372651', 'Tracking number 0000 0000 0000', 'Passport number: TEST-0000',
    '01 Passport renewal checklist.pdf\n02 Driver Licence application guide.pdf\n03 National Identity Card guide.pdf']) {
    assert.equal(looksLikeIdentityDocument(text), false, text);
  }
  const words = ['Permanent', 'Account', 'Number', 'Card'].map((text, index) => ({
    text, flags: 0, confidence: 0.99,
    rect: { left: index * 20, top: 0, right: index * 20 + 19, bottom: 10 },
  }));
  assert.deepEqual(imageMasks(words, 1, 100, 20), { boxes: [], uncertain: false, documentKind: 'identity' });
  assert.equal(looksLikeFinancialDocument('Details of Statement\nSavings Account\nAccount Number'), true);
  assert.equal(looksLikeFinancialDocument('Please email a copy of the bank statement.'), false);
  assert.equal(looksLikeFinancialDocument('Building Society Statement\nSort code'), true);
  assert.equal(looksLikeFinancialDocument('Wage and Tax Statement\nEmployee'), true);
  assert.equal(looksLikeFinancialDocument('Pay stub\nNet pay'), true);
  assert.equal(looksLikeFinancialDocument('Bank statement example.pdf\nAccount details guide.pdf'), false);
});

test('document labels mask regional identifiers without masking ordinary references', () => {
  const lines = [
    ['National Insurance number:', 'ZZ 00 00 00 A'], ['Social Insurance Number:', '000-000-000'],
    ['PPSN:', '0000000ZZ'], ['Tax File Number:', '000 000 000'],
    ['IRD number:', '00-000-000'], ['Passport number:', 'TEST-0000'], ['Reference:', 'TEST-0000'],
  ];
  const words = lines.flatMap((fields, row) => fields.map((text, column) => ({
    text, flags: column === 0 ? 1 : 0, confidence: 0.99,
    rect: { left: 5 + column * 100, top: row * 20, right: 85 + column * 100, bottom: row * 20 + 12 },
  })));
  assert.deepEqual(imageMasks(words, 1, 200, 160).boxes.map(box => [box.left, box.top]),
    [[102, 0], [102, 17], [102, 37], [102, 57], [102, 77], [102, 97]]);
});

test('Devanagari identity labels mask Marathi and Nepali values', () => {
  const lines = [
    ['\u0906\u0927\u093E\u0930'],
    ['\u0928\u093E\u0935:', '\u0938\u093E\u0935\u093F\u0924\u094D\u0930\u0940'],
    ['\u091C\u0928\u094D\u092E \u092E\u093F\u0924\u093F:', '01/01/2000'],
    ['\u0932\u093F\u0919\u094D\u0917:', '\u092E\u0939\u093F\u0932\u093E'],
    ['\u0920\u0947\u0917\u093E\u0928\u093E:', '\u0915\u093E\u0920\u092E\u093E\u0921\u094C'],
  ];
  const words = lines.flatMap((line, row) => line.map((text, column) => ({
    text, flags: column === 0 ? 1 : 0, confidence: 0.99,
    rect: { left: column * 100, top: row * 20, right: column * 100 + 80, bottom: row * 20 + 12 },
  })));
  const result = imageMasks(words, 1, 300, 120);
  assert.equal(result.documentKind, 'identity');
  for (const row of [1, 2, 3, 4]) assert.ok(result.boxes.some(box => box.top <= row * 20 && box.bottom > row * 20));
});

test('identity image auto-attachment requires readable text masks, a face mask, and a QR mask', () => {
  const words = ['Aadhaar', 'Name', 'Sample', 'Person', 'Date', 'Birth', '01/01/2000', 'Gender', 'Female', 'Address']
    .map((text, index) => ({ text, flags: index === 0 ? 1 : 0, confidence: 0.99,
      rect: { left: index * 12, top: 0, right: index * 12 + 10, bottom: 8 } }));
  const scan = imageMasks(words, 1, 200, 20, false, true);
  assert.equal(scan.documentKind, 'identity');
  assert.equal(scan.uncertain, false);
  assert.equal(scan.boxes.length, words.length);
  assert.equal(canAutoAttachIdentityImage({ documentKind: scan.documentKind, uncertain: scan.uncertain,
    textMasks: scan.boxes.length, faces: 1, codes: 1 }), true);
  assert.equal(canAutoAttachIdentityImage({ documentKind: scan.documentKind, uncertain: true,
    textMasks: scan.boxes.length, faces: 1, codes: 1 }), false);
  assert.equal(canAutoAttachIdentityImage({ documentKind: scan.documentKind, uncertain: false,
    textMasks: scan.boxes.length, faces: 0, codes: 1 }), false);
  assert.equal(canAutoAttachIdentityImage({ documentKind: scan.documentKind, uncertain: false,
    textMasks: scan.boxes.length, faces: 1, codes: 0 }), false);
  assert.deepEqual(expandImageMask({ left: 10, top: 10, right: 30, bottom: 30 }, 40, 40, 0.5, 0.5),
    { left: 0, top: 0, right: 40, bottom: 40 });
});

test('OCR retry preserves earlier masks and document signals in source coordinates', () => {
  const original = new Uint8ClampedArray([20, 20, 20, 255, 25, 25, 25, 255]);
  const retry = prepareOcrRetry(original, 2, 1)!;
  assert.deepEqual([retry.width, retry.height, retry.scale], [6, 3, 3]);
  assert.ok(retry.data[0] > 200);
  assert.equal(original[0], 20);
  const initial = { boxes: [{ left: 4, top: 5, right: 8, bottom: 9 }], uncertain: true, documentKind: 'identity' } as const;
  const first = { ...initial, boxes: [...initial.boxes] };
  const second = { boxes: [{ left: 19, top: 21, right: 25, bottom: 27 }], uncertain: false, documentKind: undefined };
  assert.deepEqual(mergeOcrRetry(first, second, 2), {
    boxes: [...first.boxes, { left: 9, top: 10, right: 13, bottom: 14 }], uncertain: false, documentKind: 'identity',
  });
  assert.equal(mergeOcrRetry(first, { ...second, uncertain: true }, 2).uncertain, true);
});

test('a readable OCR retry masks ambiguous words while sparse retries still stop', () => {
  const words = Array.from({ length: 13 }, (_, index) => ({
    text: index === 12 ? 'unreadable' : 'example', flags: 0, confidence: index === 12 ? 0.25 : 0.99,
    rect: { left: index * 20, top: 0, right: index * 20 + 10, bottom: 10 },
  }));
  assert.equal(imageMasks(words, 1, 300, 20).uncertain, true);
  assert.deepEqual(imageMasks(words, 1, 300, 20, true), {
    boxes: [{ left: 237, top: 0, right: 253, bottom: 13 }], uncertain: false, documentKind: undefined,
  });
  assert.equal(imageMasks(words.slice(-3), 1, 300, 20, true).uncertain, true);
});

test('manual review suggests masks for unlabeled Aadhaar and spaced PAN fields', () => {
  const scan = (lines: string[][]) => imageMasks(lines.flatMap((line, row) => line.map((text, column) => ({
    text, flags: column === 0 ? 1 : 0, confidence: 0.99,
    rect: { left: column * 25, top: row * 20, right: column * 25 + 18, bottom: row * 20 + 12 },
  }))), 1, 150, 100);
  const aadhaar = scan([['Aadhaar'], ['XXXX', 'XXXX', '0000'], ['01/01/2000']]);
  assert.equal(aadhaar.documentKind, 'identity');
  assert.deepEqual(aadhaar.boxes.map(box => [box.left, box.top]), [[0, 16], [21, 16], [46, 16], [0, 36]]);
  const pan = scan([['Govt.', 'of', 'India'], ['ZZZZZ', '0000', 'Z'], ['SAMPLE']]);
  assert.equal(pan.documentKind, 'identity');
  assert.deepEqual(pan.boxes.map(box => [box.left, box.top]), [[0, 16], [21, 16], [46, 16]]);
  assert.deepEqual(scan([['Refund', '$48'], ['01/01/2000']]).boxes, []);
});

test('the synthetic dark folder tree produces a protected PNG with the same dimensions', async () => {
  const bytes = await readFile(new URL('./fixtures/dark-folder-tree.png', import.meta.url));
  const result = await redactImageBytes(bytes, 'png');
  assert.equal(result.documentKind, undefined);
  assert.equal(result.uncertain, false);
  assert.ok(result.maskCount > 0);
  const original = PNG.sync.read(bytes);
  const protectedImage = PNG.sync.read(result.png);
  assert.deepEqual([protectedImage.width, protectedImage.height], [original.width, original.height]);
  const background = (20 * original.width + 500) * 4;
  assert.deepEqual(protectedImage.data.subarray(background, background + 4), original.data.subarray(background, background + 4));
});

test('local Devanagari OCR recognizes a synthetic Aadhaar-style card and masks labeled identity values', async () => {
  const bytes = await readFile(new URL('./fixtures/synthetic-hindi-id.png', import.meta.url));
  const result = await redactImageBytes(bytes, 'png');
  assert.equal(result.documentKind, 'identity');
  assert.ok(result.maskCount >= 3, `Expected multiple labeled values to be masked, got ${result.maskCount}`);
  assert.equal(result.uncertain, true, 'Low-confidence OCR must remain a review/block outcome');
  const original = PNG.sync.read(bytes);
  const protectedImage = PNG.sync.read(result.png);
  assert.deepEqual([protectedImage.width, protectedImage.height], [original.width, original.height]);
  assert.ok(protectedImage.data.some((value, index) => value !== original.data[index]), 'Expected the protected pixels to change');
  const dateValue = (174 * protectedImage.width + 205) * 4;
  assert.deepEqual(Array.from(protectedImage.data.subarray(dateValue, dateValue + 4)), [0, 0, 0, 255],
    'The leading OCR-clipped character in the synthetic date stays covered');
  const engine = await createOCREngine({ wasmBinary: await readFile(new URL('../node_modules/tesseract-wasm/dist/tesseract-core.wasm', import.meta.url)) });
  try {
    engine.loadModel(gunzipSync(await readFile(new URL('../packages/core/assets/deva.traineddata.gz', import.meta.url))));
    engine.loadImage({ data: new Uint8ClampedArray(protectedImage.data), width: protectedImage.width,
      height: protectedImage.height, colorSpace: 'srgb' });
    const remaining = engine.getTextBoxes('word').map(word => word.text).join(' ');
    assert.doesNotMatch(remaining, /नमूना|व्यक्ति|01\/01\/2000|1234/u,
      'The protected image should not reveal the synthetic name, date, or identifier');
  } finally {
    engine.destroy();
  }
});

test('the Cursor prompt hook blocks ID and sensitive image paths before submission', async () => {
  const fixture = (name: string) => fileURLToPath(new URL('./fixtures/' + name, import.meta.url));
  const payload = (file_path: string) => JSON.stringify({ prompt: 'Summarize the attached screenshot.',
    attachments: [{ type: 'file', file_path }] });
  assert.deepEqual(await guardCursorImages(payload(fixture('identity-document.png'))),
    { continue: false, user_message: 'PromptVeil blocked a possible identity document.' });
  assert.deepEqual(await guardCursorImages(payload(fixture('agent-image.png'))),
    { continue: false, user_message: 'PromptVeil blocked an image containing sensitive information.' });
  assert.deepEqual(await guardCursorImages(payload(fixture('missing.png'))),
    { continue: false, user_message: 'PromptVeil could not verify an image attachment.' });
  assert.deepEqual(await guardCursorImages(payload('//fixture.invalid/share/identity.png')),
    { continue: false, user_message: 'PromptVeil could not verify an image attachment.' });
  assert.deepEqual(await guardCursorImages(JSON.stringify({ prompt: 'Summarize the example.', attachments: [] })),
    { continue: true });
});
