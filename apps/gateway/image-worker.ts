import { parentPort, workerData } from 'node:worker_threads';
import { redactImageBytes } from '../cli/image.ts';

try {
  const { bytes, format, blockFindings } = workerData;
  const result = await redactImageBytes(Buffer.from(bytes), format);
  if (result.documentKind === 'identity') throw new Error('identity_document_blocked');
  if (result.documentKind === 'financial') throw new Error('sensitive_image_blocked');
  if (blockFindings && result.maskCount) throw new Error('sensitive_image_blocked');
  if (result.uncertain) throw new Error('Review required');
  parentPort!.postMessage(result.png);
} catch (error) {
  const code = error instanceof Error ? error.message : '';
  parentPort!.postMessage(['identity_document_blocked', 'sensitive_image_blocked'].includes(code) ? code : null);
}
