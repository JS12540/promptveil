import { parentPort, workerData } from 'node:worker_threads';
import { redactImageBytes } from '../cli/image.ts';

try {
  const { bytes, format } = workerData;
  const result = await redactImageBytes(Buffer.from(bytes), format);
  if (result.uncertain) throw new Error('Review required');
  parentPort!.postMessage(result.png);
} catch {
  parentPort!.postMessage(null);
}
