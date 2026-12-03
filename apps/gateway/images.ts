import { Worker } from 'node:worker_threads';

export const maxInlineImageBytes = 4 * 1024 * 1024;
export const maxImageRequestBytes = 6 * 1024 * 1024;
export type ImageFormat = 'png' | 'jpeg';
type InlineImage = { type: 'input_image'; image_url: string; detail?: string };
type ImageJob = { node: InlineImage; bytes: Uint8Array; format: ImageFormat };

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function prepareImages(body: unknown) {
  const jobs: ImageJob[] = [];
  const replacements = new Map<object, InlineImage>();
  if (!object(body) || !Array.isArray(body.input)) return { jobs, replacements };
  let total = 0;
  for (const item of body.input) {
    if (!object(item)) continue;
    const items = item.type === 'function_call_output' || item.type === 'custom_tool_call_output'
      ? item.output : item.type === 'message' || (item.type === undefined && typeof item.role === 'string') ? item.content : undefined;
    if (!Array.isArray(items)) continue;
    for (const image of items) {
      if (!object(image) || image.type !== 'input_image') continue;
      if (jobs.length >= 2 || Object.keys(image).some(key => !['type', 'image_url', 'detail', 'file_id'].includes(key)) ||
          (image.file_id !== undefined && image.file_id !== null) || typeof image.image_url !== 'string' ||
          (image.detail !== undefined && (typeof image.detail !== 'string' || !['auto', 'low', 'high', 'original'].includes(image.detail)))) {
        throw new Error('unsupported_image');
      }
      const prefix = /^data:image\/(png|jpeg);base64,/.exec(image.image_url);
      if (!prefix) throw new Error('unsupported_image');
      const encoded = image.image_url.slice(prefix[0].length);
      if (!encoded || encoded.length > Math.ceil(maxInlineImageBytes / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
        throw new Error('invalid_image');
      }
      const bytes = Buffer.from(encoded, 'base64');
      total += bytes.length;
      if (total > maxInlineImageBytes || bytes.toString('base64') !== encoded) throw new Error('invalid_image');
      const node: InlineImage = { type: 'input_image', image_url: '' };
      if (typeof image.detail === 'string') node.detail = image.detail;
      replacements.set(image, node);
      jobs.push({ node, bytes, format: prefix[1] === 'png' ? 'png' : 'jpeg' });
    }
  }
  return { jobs, replacements };
}

export function protectInlineImage(bytes: Uint8Array, format: ImageFormat, signal: AbortSignal, blockFindings = false): Promise<Uint8Array> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./image-worker.ts', import.meta.url), { workerData: { bytes, format, blockFindings } });
    let settled = false;
    function finish(result?: Uint8Array | 'identity_document_blocked' | 'sensitive_image_blocked') {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', fail);
      worker.removeListener('message', finish);
      void worker.terminate().catch(() => {});
      if (result instanceof Uint8Array && result.length && result.length <= maxInlineImageBytes) resolve(result);
      else reject(new Error(typeof result === 'string' ? result : 'image_not_forwarded'));
    }
    function fail() { finish(); }
    worker.once('message', finish);
    worker.once('error', fail);
    worker.once('exit', fail);
    signal.addEventListener('abort', fail, { once: true });
  });
}
