import { checkEncodedImage, checkImageDimensions, maxImageBytes, type Box } from '../core/image.ts';
import { scanImageBitmap } from './ocr.ts';

export function mountImageComposer(insertImage?: (image: Blob) => Promise<boolean>, onReset?: () => void) {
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
  const review = document.querySelector<HTMLInputElement>('#image-reviewed')!;
  const insert = document.querySelector<HTMLButtonElement>('#image-insert')!;
  const transfer = document.querySelector<HTMLElement>('#image-transfer')!;
  const coordinates = Array.from(panel.querySelectorAll<HTMLInputElement>('.image-coordinate'));
  const context = canvas.getContext('2d', { alpha: false })!;
  let generation = 0;
  let shareRevision = 0;
  let shareFile: File | undefined;
  let activeFetch: AbortController | undefined;
  let selection: { pointer: number; x: number; y: number } | undefined;
  let inserting = false;

  function resetReview() {
    review.checked = false;
    review.disabled = copy.disabled;
    insert.disabled = true;
  }

  function reset() {
    onReset?.();
    generation++;
    shareRevision++;
    shareFile = undefined;
    share.disabled = true;
    share.hidden = true;
    activeFetch?.abort();
    activeFetch = undefined;
    selection = undefined;
    input.value = '';
    manual.closest('details')!.open = false;
    attach.setAttribute('aria-expanded', String(panel.open));
    canvas.width = canvas.height = 1;
    canvas.hidden = true;
    copy.disabled = download.disabled = manual.disabled = true;
    resetReview();
    status.textContent = '';
  }

  async function scan(file: File) {
    panel.open = true;
    reset();
    panel.scrollIntoView({ block: 'nearest' });
    const current = generation;
    const controller = activeFetch = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    let ready = false;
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
        const { boxes, uncertain, documentKind } = await scanImageBitmap(bitmap, controller.signal);
        if (current !== generation) return;
        for (const box of boxes) paint(box);
        copy.disabled = download.disabled = boxes.length === 0;
        resetReview();
        if (boxes.length) void prepareShare();
        status.textContent = documentKind
          ? boxes.length
            ? 'Possible sensitive document. OCR-matched text values are masked. Add masks over any portrait, QR/barcode, or other personal detail before exporting.'
            : 'Possible sensitive document, but OCR found no text to mask. Add masks before exporting; automatic chat upload stays blocked.'
          : boxes.length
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
      if (current === generation) {
        manual.disabled = !ready;
        if (ready && download.disabled) manual.closest('details')!.open = true;
      }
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
    resetReview();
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

  transfer.hidden = !insertImage;
  review.disabled = true;
  review.onchange = () => { insert.disabled = inserting || copy.disabled || !review.checked; };
  insert.onclick = async () => {
    if (!insertImage || insert.disabled || inserting) return;
    const current = generation;
    const revision = shareRevision;
    inserting = insert.disabled = true;
    try {
      const image = await exportImage();
      if (current !== generation || revision !== shareRevision || !review.checked) return;
      if (image.size > maxImageBytes) throw new Error('Protected PNG is too large');
      const placed = await insertImage(image);
      if (current === generation) status.textContent = placed
        ? 'Protected PNG passed to the chat. Check that it appears in the draft before sending.'
        : 'Could not attach to this chat. Reopen the panel from the chat and try again.';
    } catch {
      if (current === generation) status.textContent = 'Could not attach the protected PNG. Download it to keep a local copy.';
    } finally {
      inserting = false;
      insert.disabled = copy.disabled || !review.checked;
    }
  };

  async function prepareShare() {
    const revision = ++shareRevision;
    if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return;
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

  function acceptFiles(files: FileList | File[]) {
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
  window.addEventListener('paste', event => {
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    const files = Array.from(clipboard.files);
    if (!files.length) {
      for (const item of clipboard.items) {
        if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (!files.some(file => file.type.startsWith('image/'))) return;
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
  return { scan, reset };
}
