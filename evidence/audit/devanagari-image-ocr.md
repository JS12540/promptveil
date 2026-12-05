# Devanagari OCR fallback and synthetic identity-card checks

## Finding

The image scanner used only the English Tesseract model. Devanagari names and labels on identity documents could therefore be missed or make the scan uncertain. English-only text-field recognition was also insufficient for labels such as name, date of birth, and address written in Devanagari.

## Change

- Bundled Tesseract `tessdata_fast`'s Devanagari script model (Apache-2.0), which supports English and Devanagari languages including Hindi, Marathi, Nepali, and Sanskrit.
- The PWA/extension and CLI retry with that local model only when the English scan is uncertain or identifies an identity document, and only below the existing six-megapixel retry bound.
- Combined OCR findings while retaining identity classification and fail-closed uncertainty; the model is not downloaded from a service at runtime.
- Added Devanagari identity labels and wrapped-address masking coverage in the shared image core.
- Added a fully synthetic Aadhaar-style test raster. No real identity image or personal information is in the fixture.

## Local verification

- Devanagari-focused image tests: 2 passed.
- `npm.cmd test`: 97 tests, 93 passed, 4 skipped, 0 failed.
- `npm.cmd run test:security`: 79 passed, 0 failed.
- `npm.cmd run typecheck`: passed.
- `npm.cmd run build`: passed.
- `npm.cmd run release:check`: passed. Extension ZIP: 10,831,151 bytes; site ZIP: 12,506,899 bytes; agent plugins ZIP: 10,803 bytes; CLI tarball: 10,835,567 bytes. Checksums verified.
- Browser Playwright E2E was not run.

The Devanagari compressed model is 8,065,319 bytes. The synthetic protected preview is [here](../screenshots/synthetic-devanagari-protected.png); its scan still reports uncertainty and `identity`, so the sample demonstrates suggested text masks and the safety hold rather than an approved upload.

## Limits

This is improved text OCR, not universal identity-document recognition. It does not establish 99.99% accuracy or coverage for all scripts and countries. Faces and QR/barcodes are not automatically obscured by this OCR change. Identity documents remain blocked from automatic chat attachment; uncertain scans require review. OCR boxes can miss text, crop text, or obscure too much, so users must inspect any protected image. Host behavior and live ChatGPT attachment delivery were not tested here.

## Provenance

- Synthetic fixture: `tests/fixtures/synthetic-hindi-id.png`
- Regression: `tests/image.test.ts`
- Shared recognizer/policy: `packages/core/image.ts`
- Local model notice and checksum: `docs/ocr-notices.txt`
- Session record: [PS-042](../sessions/PS-042.md)
- Source: [Tesseract tessdata_fast model documentation](https://github.com/tesseract-ocr/tessdata_fast/blob/main/README.md)

The feature was pushed to `main` in [bcec4ef](https://github.com/JS12540/promptveil/commit/bcec4ef71fadda6d54ffd41004a0a2f56fd08a3e). Hosted CI was not checked in this session.
