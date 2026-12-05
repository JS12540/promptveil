import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { guardCursorImages } from '../apps/cli/agents.ts';
import { applyImageMasks, checkImageDimensions, imageFormat, imageMasks, looksLikeFinancialDocument, looksLikeIdentityDocument, type OcrWord } from '../packages/core/image.ts';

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
    'Product ID: 48372651', 'Tracking number 0000 0000 0000']) {
    assert.equal(looksLikeIdentityDocument(text), false, text);
  }
  const words = ['Permanent', 'Account', 'Number', 'Card'].map((text, index) => ({
    text, flags: 0, confidence: 0.99,
    rect: { left: index * 20, top: 0, right: index * 20 + 19, bottom: 10 },
  }));
  assert.deepEqual(imageMasks(words, 1, 100, 20), { boxes: [], uncertain: false, documentKind: 'identity' });
  assert.equal(looksLikeFinancialDocument('Details of Statement\nSavings Account\nAccount Number'), true);
  assert.equal(looksLikeFinancialDocument('Please email a copy of the bank statement.'), false);
});

test('manual review suggests masks for unlabeled Aadhaar and spaced PAN fields', () => {
  const scan = (lines: string[][]) => imageMasks(lines.flatMap((line, row) => line.map((text, column) => ({
    text, flags: column === 0 ? 1 : 0, confidence: 0.99,
    rect: { left: column * 25, top: row * 20, right: column * 25 + 18, bottom: row * 20 + 12 },
  }))), 1, 150, 100);
  const aadhaar = scan([['Aadhaar'], ['XXXX', 'XXXX', '0000'], ['01/01/2000']]);
  assert.equal(aadhaar.documentKind, 'identity');
  assert.deepEqual(aadhaar.boxes.map(box => [box.left, box.top]), [[0, 17], [22, 17], [47, 17], [0, 37]]);
  const pan = scan([['Govt.', 'of', 'India'], ['ZZZZZ', '0000', 'Z'], ['SAMPLE']]);
  assert.equal(pan.documentKind, 'identity');
  assert.deepEqual(pan.boxes.map(box => [box.left, box.top]), [[0, 17], [22, 17], [47, 17]]);
  assert.deepEqual(scan([['Refund', '$48'], ['01/01/2000']]).boxes, []);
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
