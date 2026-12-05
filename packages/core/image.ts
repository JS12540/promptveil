import { maxInput, redact } from './index.ts';

export const maxImageBytes = 12 * 1024 * 1024;
export const maxImagePixels = 12_000_000;

export type Box = { left: number; top: number; right: number; bottom: number };
export type OcrWord = { rect: Box; flags: number; confidence: number; text: string };

export function expandImageMask(box: Box, width: number, height: number, horizontal: number, vertical: number): Box {
  const padX = Math.ceil((box.right - box.left) * horizontal);
  const padY = Math.ceil((box.bottom - box.top) * vertical);
  return {
    left: Math.max(0, Math.floor(box.left - padX)),
    top: Math.max(0, Math.floor(box.top - padY)),
    right: Math.min(width, Math.ceil(box.right + padX)),
    bottom: Math.min(height, Math.ceil(box.bottom + padY)),
  };
}

export function canAutoAttachIdentityImage(scan: {
  documentKind?: string; uncertain: boolean; textMasks: number; faces: number; codes: number;
}) {
  return scan.documentKind === 'identity' && !scan.uncertain && scan.textMasks >= 8 && scan.faces > 0 && scan.codes > 0;
}

const aadhaarTitle = /\b(?:aadha{1,2}r|uidai|unique identification authority of india)\b|\u0906\u0927\u093E\u0930/iu;
const indianIssuer = /\b(?:income tax department|(?:govt\.?|government) of india)\b|\u092D\u093E\u0930\u0924\s+\u0938\u0930\u0915\u093E\u0930/i;
const aadhaarNumber = /\b(?:[2-9]\d{3}|[xX*]{4})(?:[ \t-]?(?:\d{4}|[xX*]{4}))[ \t-]?\d{4}\b/g;
const panNumber = /\b[A-Z]{5}[ \t]*\d{4}[ \t]*[A-Z]\b/gi;
const documentTitle = /\b(?:permanent account number(?: card)?|national (?:identity|identification|id) (?:card|photocard)|identity card|passport card|residence (?:permit|card)|residency card|permanent resident(?: identification)? card|biometric residence (?:permit|card)|employment authori[sz]ation (?:document|card)|social security card|immi ?card|proof of age card|driver(?:['’]s|s)? licen[cs]e|driving licen[cs]e|voter (?:id|identity) card|carte (?:nationale d.identite|d.identite)|documento (?:nacional de identidad|de identificacao)|cedula de identidad|personalausweis|carta d.identita)\b/;
const passport = /\b(?:passport|passeport|pasaporte|passaporte|reisepass|passaporto)\b/;
const passportTitle = /\b(?:passport|passeport|pasaporte|passaporte|reisepass|passaporto)[\s:]*$/;
const identityFields = /\b(?:date of birth|place of birth|nationality|date of (?:issue|expir[ye]))\b/;
const civilDocumentTitle = /\b(?:birth certificate|certificate of (?:birth|citizenship|naturali[sz]ation)|(?:citizenship|naturali[sz]ation) certificate|national registration identity card|public services card|smart id card|medicare card)\b/;
const fileRow = /(?:\.\s*(?:docx?|xlsx?|pptx?|jpe?g|png|webp|txt|md|zip|csv)|(?:\.\s*|\s+)pdf)(?:\s*\(\d+\))?\s*$/i;
const referenceTitle = /^\s*[:–-]?\s*(?:renewal|application|guide|checklist|template|instructions)\b/;

// Document-level signals matter even when only one field is readable. An ID
// can also carry a portrait, barcode, or data in a script the OCR missed.
export function looksLikeIdentityDocument(text: string) {
  // Preserve combining marks for Indic, Arabic, and other scripts. Accent
  // folding is kept separately for the Latin-only document-name recognizers.
  const lines = text.normalize('NFC').toLowerCase().split(/\r?\n/)
    .map(line => line.trim()).filter(line => !fileRow.test(line));
  const normalized = lines.join(' ').replace(/\s+/g, ' ');
  const folded = normalized.normalize('NFKD').replace(/\p{M}/gu, '');
  return aadhaarTitle.test(normalized) ||
    aadhaarTitle.test(folded) ||
    identityTitleAppears(folded) ||
    lines.some(line => line.split(/[ \t]+/).length <= 7 && passportTitle.test(line)) ||
    (passport.test(text.toLowerCase()) && identityFields.test(normalized)) ||
    (indianIssuer.test(normalized) && (normalized.search(panNumber) !== -1 || normalized.search(aadhaarNumber) !== -1)) ||
    /^\s*(?:P[<A-Z]|[IAC][<A-Z]|V[<A-Z])[A-Z]{3}[A-Z0-9<]{7,}<<[A-Z0-9<]{3,}/m.test(
      text.normalize('NFKC').toUpperCase().split('\n').map(line => line.replace(/[ \t]/g, '')).join('\n')
    );
}

function identityTitleAppears(text: string) {
  for (const pattern of [documentTitle, civilDocumentTitle]) {
    const titles = text.matchAll(new RegExp(pattern, 'g'));
    for (const title of titles) {
      if (!referenceTitle.test(text.slice(title.index + title[0].length))) return true;
    }
  }
  return false;
}

export function looksLikeFinancialDocument(text: string) {
  const normalized = text.split(/\r?\n/).filter(line => !fileRow.test(line)).join(' ').replace(/\s+/g, ' ');
  return (/\b(?:bank statement|statement of account|account statement|details of statement|building society statement|credit card statement)\b/i.test(normalized) &&
    /\b(?:account number|account holder|account name|account details|savings account|iban|ifsc|statement period|payment due|credit limit|sort code|routing number)\b/i.test(normalized)) ||
    (/\b(?:pay ?slip|pay stub|wage and tax statement|p60 end of year certificate)\b/i.test(normalized) &&
      /\b(?:employee|net pay|gross pay|national insurance|social security)\b/i.test(normalized));
}

export function imageFormat(bytes: Uint8Array) {
  if (bytes.length > maxImageBytes) return undefined;
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte)) return 'png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpeg';
  return undefined;
}

export function checkImageDimensions(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width > 8192 || height > 8192 || width * height > maxImagePixels) throw new Error('Image dimensions exceed the limit');
}

export function checkEncodedImage(bytes: Uint8Array) {
  const format = imageFormat(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (format === 'png' && bytes.length >= 24 && view.getUint32(12) === 0x49484452) {
    checkImageDimensions(view.getUint32(16), view.getUint32(20));
    return format;
  }
  if (format === 'jpeg') {
    for (let offset = 2; offset + 4 < bytes.length && bytes[offset] === 255;) {
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
      const size = view.getUint16(offset);
      if (size < 2 || offset + size > bytes.length) break;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && size >= 8) {
        checkImageDimensions(view.getUint16(offset + 5), view.getUint16(offset + 3));
        return format;
      }
      offset += size;
    }
  }
  throw new Error('Unsupported or malformed image');
}

export function imageMasks(words: OcrWord[], startOfLine: number, width: number, height: number,
  maskUncertainWords = false, maskIdentityText = false) {
  let text = '';
  const spans = [];
  let reliable = 0;
  for (const word of words) {
    if (!word.text.trim()) continue;
    const { left, top, right, bottom } = word.rect;
    if (![left, top, right, bottom].every(Number.isInteger) || right <= left || bottom <= top ||
        left < 0 || top < 0 || right > width || bottom > height) throw new Error('Invalid OCR coordinates');
    if (text) text += word.flags & startOfLine ? '\n' : ' ';
    const start = text.length;
    text += word.text;
    if (text.length > maxInput) throw new Error('Recognized text exceeds scan limit');
    const uncertain = !(word.confidence >= 0.65);
    spans.push({ start, end: text.length, rect: word.rect, uncertain });
    if (!uncertain) reliable++;
  }
  const result = redact(text);
  if (result.status !== 'ok') throw new Error('Image text scan failed');
  const documentKind = looksLikeIdentityDocument(text) ? 'identity' :
    looksLikeFinancialDocument(text) ? 'financial' : undefined;
  const findings = result.findings.map(({ start, end }) => ({ start, end }));
  if (documentKind === 'identity') {
    const flattened = text.replace(/\s+/g, ' ');
    const patterns = [/\b\d{1,4}[./-]\d{1,2}[./-]\d{2,4}\b/g];
    if (aadhaarTitle.test(flattened) || indianIssuer.test(flattened)) patterns.push(aadhaarNumber);
    if (indianIssuer.test(flattened) || /\bpermanent account number\b/i.test(flattened)) patterns.push(panNumber);
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern)) findings.push({ start: match.index, end: match.index + match[0].length });
    }
    findings.push(...identityFieldValues(text));
    findings.sort((a, b) => a.start - b.start);
  }
  const boxes = [];
  // A dense, mostly readable retry can be exported with opaque masks over
  // the remaining uncertain words. Sparse or mostly unreadable scans stop.
  const coverUncertain = maskUncertainWords && reliable >= 12 && reliable * 3 >= spans.length * 2;
  let index = 0;
  for (const span of spans) {
    while (index < findings.length && findings[index].end <= span.start) index++;
    const finding = findings[index];
    if (!(documentKind === 'identity' && maskIdentityText) &&
        !(coverUncertain && span.uncertain) && (!finding || finding.start >= span.end)) continue;
    const { left, top, right, bottom } = span.rect;
    const margin = documentKind === 'identity' ? Math.max(4, Math.round((bottom - top) * 0.25)) : 3;
    boxes.push({ left: Math.max(0, left - margin), top: Math.max(0, top - margin),
      right: Math.min(width, right + margin), bottom: Math.min(height, bottom + margin) });
  }
  return { boxes, uncertain: !spans.length || (!coverUncertain && reliable < spans.length), documentKind };
}

function identityFieldValues(text: string) {
  const ranges: { start: number; end: number }[] = [];
  const lines: { start: number; end: number; text: string }[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    lines.push({ start: offset, end: offset + line.length, text: line });
    offset += line.length + 1;
  }
  const labels = /(?:\bname\b|\u0928\u093E\u092E|\u0928\u093E\u0935|\bdate of birth\b|\bdob\b|\u091C\u0928\u094D\u092E\s*(?:\u0924\u093F\u0925\u093F|\u0924\u093E\u0930\u0940\u0916|\u092E\u093F\u0924\u093F)|\bgender\b|\u0932\u093F\u0902\u0917|\u0932\u093F\u0919\u094D\u0917|\baddress\b|\u092A\u0924\u093E|\u092A\u0924\u094D\u0924\u093E|\u0920\u0947\u0917\u093E\u0928\u093E|\baadhaar(?: number)?\b|\buid\b|\u0906\u0927\u093E\u0930(?:\s+\u0938\u0902\u0916\u094D\u092F\u093E)?|\bpassport number\b|\bpan number\b)\s*[:?-]?/giu;
  for (const [index, line] of lines.entries()) {
    for (const match of line.text.matchAll(labels)) {
      const valueStart = line.start + match.index + match[0].length;
      if (valueStart < line.end && line.text.slice(match.index + match[0].length).trim()) {
        ranges.push({ start: valueStart, end: line.end });
      } else if (/address|\u092A\u0924\u093E|\u092A\u0924\u094D\u0924\u093E|\u0920\u0947\u0917\u093E\u0928\u093E/iu.test(match[0])) {
        // Postal addresses often wrap across multiple OCR lines. Mask the
        // remaining card text rather than guessing where the address ends.
        for (let next = index + 1; next < lines.length; next++) {
          if (lines[next].end > lines[next].start) ranges.push({ start: lines[next].start, end: lines[next].end });
        }
      } else if (index + 1 < lines.length && lines[index + 1].end > lines[index + 1].start) {
        ranges.push({ start: lines[index + 1].start, end: lines[index + 1].end });
      }
    }
  }
  return ranges;
}

export const maxOcrRetryPixels = 6_000_000;

// Retry small or dark text on a lighter background. The source pixels are
// retained for export, so the transform cannot change an unmasked region.
export function prepareOcrRetry(data: Uint8ClampedArray, width: number, height: number) {
  if (width * height > maxOcrRetryPixels) return;
  const scale = Math.max(1, Math.min(3, Math.floor(Math.sqrt(maxOcrRetryPixels / (width * height))),
    Math.floor(8192 / Math.max(width, height))));
  let light = 0;
  let samples = 0;
  for (let y = 0; y < height; y += 7) {
    for (let x = 0; x < width; x += 7) {
      const index = (y * width + x) * 4;
      light += data[index] + 2 * data[index + 1] + data[index + 2];
      samples++;
    }
  }
  const dark = light < 4 * 128 * samples;
  const retryWidth = width * scale;
  const retryHeight = height * scale;
  const pixels = new Uint8ClampedArray(retryWidth * retryHeight * 4);
  for (let y = 0; y < retryHeight; y++) {
    for (let x = 0; x < retryWidth; x++) {
      const source = (Math.floor(y / scale) * width + Math.floor(x / scale)) * 4;
      const target = (y * retryWidth + x) * 4;
      const luminance = (data[source] + 2 * data[source + 1] + data[source + 2]) / 4;
      const value = dark ? (160 - luminance) * 5 + 128 : (luminance - 128) * 1.2 + 128;
      pixels[target] = pixels[target + 1] = pixels[target + 2] = value;
      pixels[target + 3] = 255;
    }
  }
  return { data: pixels, width: retryWidth, height: retryHeight, scale };
}

export function mergeOcrRetry(initial: ReturnType<typeof imageMasks>, retry: ReturnType<typeof imageMasks>, scale: number) {
  return {
    boxes: [...initial.boxes, ...retry.boxes.map(({ left, top, right, bottom }) => ({
      left: Math.floor(left / scale),
      top: Math.floor(top / scale),
      right: Math.ceil(right / scale),
      bottom: Math.ceil(bottom / scale),
    }))],
    uncertain: retry.uncertain,
    documentKind: initial.documentKind ?? retry.documentKind,
  };
}

export function applyImageMasks(pixels: Uint8Array | Uint8ClampedArray, width: number, boxes: Box[]) {
  for (const { left, top, right, bottom } of boxes) {
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const index = (y * width + x) * 4;
        pixels[index] = pixels[index + 1] = pixels[index + 2] = 0;
        pixels[index + 3] = 255;
      }
    }
  }
}
