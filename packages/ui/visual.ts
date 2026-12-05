import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision';
import jsQR from 'jsqr';
import { expandImageMask, type Box } from '../core/image.ts';

const decodeQR = jsQR as unknown as typeof import('jsqr').default;

export type VisualScan = { faces: Box[]; codes: Box[] };

let faceDetector: Promise<FaceDetector> | undefined;

async function getFaceDetector() {
  faceDetector ??= (async () => {
    const root = new URL('./ocr/vision/wasm/', import.meta.url).href;
    const files = await FilesetResolver.forVisionTasks(root);
    return FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: new URL('./ocr/vision/blaze_face_short_range.tflite', import.meta.url).href },
      runningMode: 'IMAGE',
      minDetectionConfidence: 0.45,
    });
  })();
  return faceDetector;
}

function uniqueBoxes(boxes: Box[]) {
  const output: Box[] = [];
  for (const box of boxes) {
    const width = box.right - box.left;
    const height = box.bottom - box.top;
    if (width < 2 || height < 2) continue;
    const duplicate = output.some(other => {
      const intersection = Math.max(0, Math.min(box.right, other.right) - Math.max(box.left, other.left)) *
        Math.max(0, Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top));
      return intersection / Math.min(width * height, (other.right - other.left) * (other.bottom - other.top)) > 0.55;
    });
    if (!duplicate) output.push(box);
  }
  return output;
}

export async function scanVisualRegions(bitmap: ImageBitmap, signal?: AbortSignal): Promise<VisualScan> {
  signal?.throwIfAborted();
  const detector = await getFaceDetector();
  signal?.throwIfAborted();
  const faces: Box[] = [];
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Image pixels unavailable');

  // Detect small card portraits at a useful scale as well as faces in photos.
  const regions = [
    { x: 0, y: 0, width: bitmap.width, height: bitmap.height },
    ...[0, 1].flatMap(row => [0, 1].map(column => ({
      x: Math.floor(column * bitmap.width * 0.45),
      y: Math.floor(row * bitmap.height * 0.45),
      width: Math.ceil(bitmap.width * 0.55),
      height: Math.ceil(bitmap.height * 0.55),
    }))),
  ];
  for (const region of regions) {
    signal?.throwIfAborted();
    const tileScale = Math.min(1, 1280 / Math.max(region.width, region.height));
    canvas.width = Math.max(1, Math.round(region.width * tileScale));
    canvas.height = Math.max(1, Math.round(region.height * tileScale));
    context.drawImage(bitmap, region.x, region.y, region.width, region.height, 0, 0, canvas.width, canvas.height);
    for (const detection of detector.detect(canvas).detections) {
      const rect = detection.boundingBox;
      if (!rect || (detection.categories[0]?.score ?? 0) < 0.45) continue;
      const local = {
        left: Math.max(0, Math.floor(rect.originX / tileScale)),
        top: Math.max(0, Math.floor(rect.originY / tileScale)),
        right: Math.min(region.width, Math.ceil((rect.originX + rect.width) / tileScale)),
        bottom: Math.min(region.height, Math.ceil((rect.originY + rect.height) / tileScale)),
      };
      faces.push(expandImageMask({ ...local, left: local.left + region.x, right: local.right + region.x,
        top: local.top + region.y, bottom: local.bottom + region.y }, bitmap.width, bitmap.height, 0.55, 0.6));
    }
  }

  // A QR can carry identity fields and a portrait even when OCR cannot read it.
  // jsQR is local, works on raw RGBA, and does not need the QR payload contents.
  const maxSide = 1600;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const qr = decodeQR(pixels.data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' });
  const codes: Box[] = [];
  if (qr) {
    const points = [qr.location.topLeftCorner, qr.location.topRightCorner,
      qr.location.bottomLeftCorner, qr.location.bottomRightCorner];
    codes.push(expandImageMask({
      left: Math.floor(Math.min(...points.map(point => point.x)) / scale),
      top: Math.floor(Math.min(...points.map(point => point.y)) / scale),
      right: Math.ceil(Math.max(...points.map(point => point.x)) / scale),
      bottom: Math.ceil(Math.max(...points.map(point => point.y)) / scale),
    }, bitmap.width, bitmap.height, 0.08, 0.08));
  }
  canvas.width = canvas.height = 1;
  return { faces: uniqueBoxes(faces), codes };
}
