import { OCRClient, layoutFlags } from 'tesseract-wasm';
import { checkEncodedImage, checkImageDimensions, imageMasks, maxImageBytes, type Box } from '../core/image.ts';

export function mountImageComposer() {
  const panel = document.querySelector<HTMLDetailsElement>('#image-composer')!;
  const composer = panel.closest('main')!;
  const attach = document.querySelector<HTMLButtonElement>('#image-attach')!;
  const input = document.querySelector<HTMLInputElement>('#image-input')!;
  const canvas = document.querySelector<HTMLCanvasElement>('#image-preview')!;
  const status = document.querySelector<HTMLElement>('#image-status')!;
  const copy = document.querySelector<HTMLButtonElement>('#image-copy')!;
  const download = document.querySelector<HTMLButtonElement>('#image-download')!;
  const share = document.querySelector<HTMLButtonElement>('#image-share')!;
  const manual = document.querySelector<HTMLButtonElement>('#image-manual')!;
  const coordinates = Array.from(panel.querySelectorAll<HTMLInputElement>('.image-coordinate'));
  const context = canvas.getContext('2d', { alpha: false })!;
  let generation = 0;
  let shareRevision = 0;
  let shareFile: File | undefined;
  let worker: OCRClient | undefined;
  let activeFetch: AbortController | undefined;
  let selection: { pointer: number; x: number; y: number } | undefined;

  function reset() {
    generation++;
    shareRevision++;
    shareFile = undefined;
    share.disabled = true;
    share.hidden = true;
    activeFetch?.abort();
    activeFetch = undefined;
    selection = undefined;
    void worker?.destroy().catch(() => {});
    worker = undefined;
    input.value = '';
    attach.setAttribute('aria-expanded', String(panel.open));
    canvas.width = canvas.height = 1;
    canvas.hidden = true;
    copy.disabled = download.disabled = manual.disabled = true;
    status.textContent = '';
  }

  async function scan(file: File) {
    panel.open = true;
    reset();
    const current = generation;
    const controller = activeFetch = new AbortController();
    let ready = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let client: OCRClient | undefined;
    status.textContent = 'Scanning image locally…';
    try {
      if (file.size > maxImageBytes) throw new Error('Image exceeds the file limit');
      checkEncodedImage(new Uint8Array(await file.arrayBuffer()));
      const image = await createImageBitmap(file);
      try {
        checkImageDimensions(image.width, image.height);
        if (current !== generation) return;
        canvas.width = image.width;
        canvas.height = image.height;
        context.fillStyle = '#fff';
        context.fillRect(0, 0, image.width, image.height);
        context.drawImage(image, 0, 0);
        canvas.hidden = false;
        ready = true;
      } finally {
        image.close();
      }

      const bitmap = await createImageBitmap(canvas);
      try {
        const scanImage = async () => {
          const [model, wasm] = await Promise.all([
            fetch(new URL('./ocr/eng.traineddata.gz', import.meta.url), { signal: controller.signal }),
            fetch(new URL('./ocr/tesseract-core.wasm', import.meta.url), { signal: controller.signal }),
          ]);
          if (!wasm.ok) throw new Error('OCR engine unavailable');
          const wasmBinary = await wasm.arrayBuffer();
          if (controller.signal.aborted || current !== generation) throw new Error('Image changed');
          client = worker = new OCRClient({ wasmBinary });
          if (!model.ok || !model.body) throw new Error('OCR model unavailable');
          const decompressed = model.body.pipeThrough(new DecompressionStream('gzip'));
          await client!.loadModel(await new Response(decompressed).arrayBuffer());
          await client!.loadImage(bitmap);
          return client!.getTextBoxes('word');
        };
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('OCR timed out')), 20_000);
        });
        const words = await Promise.race([scanImage(), timeout]);
        if (current !== generation) return;
        const { boxes, uncertain } = imageMasks(words, layoutFlags.StartOfLine, canvas.width, canvas.height);
        for (const box of boxes) paint(box);
        copy.disabled = download.disabled = boxes.length === 0;
        if (boxes.length) void prepareShare();
        status.textContent = boxes.length
          ? (uncertain ? 'Review the suggested masks. Some text was hard to read.' : 'Review the masked image before sharing.')
          : 'No suggested masks. Add a mask to enable export.';
      } finally {
        bitmap.close();
      }
    } catch {
      if (current === generation) status.textContent = ready
        ? 'The scan could not finish. Add masks manually or choose another image.'
        : 'Choose a PNG or JPEG within the image size limits.';
    } finally {
      clearTimeout(timer);
      controller.abort();
      if (activeFetch === controller) activeFetch = undefined;
      if (worker === client) { void client?.destroy().catch(() => {}); worker = undefined; }
      if (current === generation) manual.disabled = !ready;
    }
  }

  function paint({ left, top, right, bottom }: Box) {
    context.fillStyle = '#000';
    context.fillRect(left, top, right - left, bottom - top);
  }

  manual.onclick = () => {
    const [left, top, width, height] = coordinates.map(field => field.valueAsNumber);
    if (![left, top, width, height].every(Number.isInteger) || left < 0 || top < 0 ||
        width < 1 || height < 1 || left + width > canvas.width || top + height > canvas.height) {
      status.textContent = 'Enter a mask rectangle within the preview dimensions.';
      return;
    }
    paint({ left, top, right: left + width, bottom: top + height });
    copy.disabled = download.disabled = false;
    void prepareShare();
    status.textContent = 'Mask added. Review the image before sharing.';
  };

  function point(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(canvas.width, Math.round((event.clientX - rect.left) * canvas.width / rect.width))),
      y: Math.max(0, Math.min(canvas.height, Math.round((event.clientY - rect.top) * canvas.height / rect.height))),
    };
  }

  canvas.onpointerdown = event => {
    if (manual.disabled || event.button !== 0) return;
    selection = { pointer: event.pointerId, ...point(event) };
    canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointerup = event => {
    if (!selection || selection.pointer !== event.pointerId) return;
    const { x, y } = point(event);
    const values = [Math.min(x, selection.x), Math.min(y, selection.y),
      Math.abs(x - selection.x), Math.abs(y - selection.y)];
    selection = undefined;
    if (!values[2] || !values[3]) return;
    coordinates.forEach((field, index) => { field.value = String(values[index]); });
    manual.click();
  };
  canvas.onpointercancel = () => { selection = undefined; };

  function exportImage() {
    return new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png'));
  }

  async function prepareShare() {
    if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return;
    const revision = ++shareRevision;
    share.disabled = true;
    try {
      const file = new File([await exportImage()], 'promptveil-protected.png', { type: 'image/png' });
      if (revision !== shareRevision) return;
      shareFile = navigator.canShare({ files: [file] }) ? file : undefined;
      share.hidden = share.disabled = !shareFile;
    } catch {
      if (revision === shareRevision) share.hidden = true;
    }
  }

  share.onclick = async () => {
    if (!shareFile || share.disabled) return;
    const current = generation;
    try {
      await navigator.share({ files: [shareFile] });
    } catch (error) {
      if (current === generation && !(error instanceof DOMException && error.name === 'AbortError')) {
        status.textContent = 'Could not share the image. Download the protected PNG instead.';
      }
    }
  };

  copy.onclick = async () => {
    const current = generation;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': exportImage() })]);
      if (current === generation) status.textContent = 'Protected image copied. Paste it into the chat when ready.';
    } catch {
      if (current === generation) status.textContent = 'Could not copy. Download the protected PNG instead.';
    }
  };
  download.onclick = async () => {
    const current = generation;
    try {
      const url = URL.createObjectURL(await exportImage());
      if (current === generation) {
        const link = document.createElement('a');
        link.href = url;
        link.download = 'promptveil-protected.png';
        link.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      if (current === generation) status.textContent = 'Could not export the image.';
    }
  };

  function acceptFiles(files: FileList) {
    if (files.length === 1) { void scan(files[0]); return; }
    panel.open = true;
    reset();
    status.textContent = 'Attach one PNG or JPEG at a time.';
  }

  attach.setAttribute('aria-controls', panel.id);
  attach.setAttribute('aria-expanded', String(panel.open));
  panel.addEventListener('toggle', () => attach.setAttribute('aria-expanded', String(panel.open)));
  attach.onclick = () => { panel.open = true; input.click(); };
  input.onchange = () => { if (input.files?.length) acceptFiles(input.files); };
  composer.addEventListener('paste', event => {
    const files = event.clipboardData?.files;
    if (!files?.length || !Array.from(files).some(file => file.type.startsWith('image/'))) return;
    event.preventDefault();
    acceptFiles(files);
  });
  composer.addEventListener('dragover', event => {
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
  });
  composer.addEventListener('drop', event => {
    const files = event.dataTransfer?.files;
    if (!files?.length) return;
    event.preventDefault();
    acceptFiles(files);
  });
  document.querySelector('#image-clear')?.addEventListener('click', reset);
  document.querySelector('#clear')?.addEventListener('click', reset);
}
