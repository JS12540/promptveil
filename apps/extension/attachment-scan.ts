import { canAutoAttachIdentityImage, checkEncodedImage, checkImageDimensions, maxImageBytes } from '../../packages/core/image.ts';
import { scanImageBitmap } from '../../packages/ui/ocr.ts';

declare const chrome: {
  runtime: {
    id: string;
    getURL(path: string): string;
    onMessage: { addListener(listener: (message: unknown, sender: { id?: string; url?: string; tab?: unknown },
      respond: (result: unknown) => void) => boolean | void): void };
  };
};

async function classifyAttachment(data: string) {
  const encoded = /^data:[^,]{0,128};base64,([A-Za-z0-9+/]+=*)$/.exec(data)?.[1];
  if (!encoded || encoded.length > Math.ceil(maxImageBytes / 3) * 4) return 'unverified';
  const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
  const format = checkEncodedImage(bytes);
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/' + format }));
  const canvas = document.createElement('canvas');
  try {
    checkImageDimensions(bitmap.width, bitmap.height);
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { alpha: false })!;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, bitmap.width, bitmap.height);
    context.drawImage(bitmap, 0, 0);
    const flattened = await createImageBitmap(canvas);
    let masked: boolean;
    let identityRedacted = false;
    try {
      const result = await scanImageBitmap(flattened, AbortSignal.timeout(30_000));
      if (result.documentKind === 'financial') return 'financial';
      const identity = result.documentKind === 'identity';
      identityRedacted = identity;
      const faceCount = result.visual?.faces.length ?? 0;
      const codeCount = result.visual?.codes.length ?? 0;
      const textMaskCount = result.boxes.length - faceCount - codeCount;
      // Aadhaar's QR itself contains demographics and a portrait. Auto-attach
      // an identity document only when OCR, portrait, and QR masking all ran.
      if (identity && !canAutoAttachIdentityImage({
        documentKind: result.documentKind, uncertain: result.uncertain,
        textMasks: textMaskCount, faces: faceCount, codes: codeCount,
      })) return 'identity-unverified';
      if (result.uncertain) return 'unreadable';
      masked = result.boxes.length > 0;
      context.fillStyle = '#000';
      for (const { left, top, right, bottom } of result.boxes) {
        context.fillRect(left, top, right - left, bottom - top);
      }
    } finally {
      flattened.close();
    }
    const result = canvas.toDataURL('image/png');
    return result.length <= Math.ceil(maxImageBytes / 3) * 4 ? { png: result, masked, identityRedacted } : 'unverified';
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 1;
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.tab ||
      sender.url !== chrome.runtime.getURL('apps/extension/background.js')) return;
  const request = message as { type?: unknown; data?: unknown } | undefined;
  if (request?.type !== 'promptveil:run-attachment-scan' || typeof request.data !== 'string') return;
  void classifyAttachment(request.data).then(respond, () => respond('unverified'));
  return true;
});
