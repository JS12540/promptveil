// Upstream 0.11.0 ships declarations, but its exports omit the types entry.
declare module 'tesseract-wasm' {
  type Word = import('../core/image.ts').OcrWord;
  export const layoutFlags: { StartOfLine: number };
  export class OCRClient {
    constructor(options?: { wasmBinary?: Uint8Array | ArrayBuffer; createWorker?: (url: string) => Worker });
    loadModel(model: ArrayBuffer): Promise<void>;
    loadImage(image: ImageBitmap | ImageData): Promise<void>;
    getTextBoxes(unit: 'word'): Promise<Word[]>;
    destroy(): Promise<void>;
  }
  export function createOCREngine(options: { wasmBinary: Uint8Array }): Promise<{
    loadModel(model: Uint8Array): void;
    loadImage(image: ImageData): void;
    getTextBoxes(unit: 'word'): Word[];
    destroy(): void;
  }>;
}
