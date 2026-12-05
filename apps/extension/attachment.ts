import { protect } from '../../packages/core/index.ts';

const attachmentLimit = 12 * 1024 * 1024;
const pngPrefix = 'data:image/png;base64,';

export function protectedImageFile(png: string, masked: boolean) {
  if (!png.startsWith(pngPrefix) || png.length > pngPrefix.length + attachmentLimit / 3 * 4) {
    throw new Error('Invalid protected PNG');
  }
  const binary = atob(png.slice(pngPrefix.length));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  const name = masked ? 'promptveil-protected.png' : 'promptveil-checked.png';
  return new File([bytes], name, { type: 'image/png' });
}

export function mountAttachmentGuard(
  scan: (data: string) => Promise<unknown>,
  notify: (message: string) => void
) {
  let pending = false;

  function scanAndReplay(files: File[], replay: (transfer: DataTransfer) => void) {
    if (pending) {
      notify('PromptVeil is checking another attachment. Nothing from this attempt was uploaded.');
      return;
    }
    if (files.length > 2 || files.some(file => file.size < 1 || file.size > attachmentLimit)) {
      notify('PromptVeil blocked these attachments. Choose up to two PNG or JPEG files, each up to 12 MiB.');
      return;
    }
    pending = true;
    const originPage = location.href;
    notify('PromptVeil is checking your attachment locally…');
    return (async () => {
      const transfer = new DataTransfer();
      let masked = false;
      for (const file of files) {
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reader.onabort = () => reject(new Error('Attachment could not be read'));
          reader.readAsDataURL(file);
        });
        const result = await scan(data);
        if (result === 'unreadable') {
          notify('PromptVeil could not read the image reliably. Use a sharper copy or review it in the side panel.');
          return;
        }
        if (result === 'identity' || result === 'financial') {
          const kind = result === 'identity' ? 'identity' : 'financial';
          notify(`PromptVeil blocked a possible ${kind} document. Open the side panel to mask, review, and attach a protected copy.`);
          return;
        }
        if (!result || typeof result !== 'object' || !('png' in result) || !('masked' in result) ||
            typeof result.png !== 'string' || !result.png.startsWith(pngPrefix) || typeof result.masked !== 'boolean') {
          notify('PromptVeil blocked an attachment it could not verify. Use a readable PNG or JPEG.');
          return;
        }
        transfer.items.add(protectedImageFile(result.png, result.masked));
        masked ||= result.masked;
      }
      if (location.href !== originPage) throw new Error('The chat changed before scan completion');
      replay(transfer);
      notify(masked ? 'PromptVeil masked sensitive or hard-to-read text and attached the protected image.' :
        'PromptVeil checked the attachment locally.');
    })().catch(() => notify('PromptVeil could not check this attachment. The original was blocked.'))
      .finally(() => { pending = false; });
  }

  function hold(event: Event, files: File[], replay: (transfer: DataTransfer) => void) {
    event.preventDefault();
    event.stopImmediatePropagation();
    return scanAndReplay(files, replay);
  }

  function replayPicker(input: HTMLInputElement, transfer: DataTransfer) {
    input.files = transfer.files;
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  for (const type of ['input', 'change']) {
    window.addEventListener(type, event => {
      const input = event.composedPath()[0];
      if (!event.isTrusted || !(input instanceof HTMLInputElement) || input.type !== 'file' || !input.files?.length) return;
      const files = [...input.files];
      input.value = '';
      const finish = () => input.dispatchEvent(new Event('promptveil:picker-finished'));
      const scan = hold(event, files, transfer => {
        if (!input.isConnected) throw new Error('Attachment input is gone');
        finish();
        replayPicker(input, transfer);
      });
      if (scan) void scan.finally(finish);
      else finish();
    }, { capture: true });
  }

  window.addEventListener('paste', event => {
    const files = event.clipboardData?.files;
    const target = event.composedPath()[0];
    if (!event.isTrusted || !files?.length || !(target instanceof Node)) return;
    const text = event.clipboardData?.getData('text/plain');
    hold(event, [...files], transfer => {
      if (!target.isConnected) throw new Error('Attachment target is gone');
      if (text) {
        const draft = protect(text);
        if (draft.status !== 'ok') throw new Error('Clipboard text cannot be protected');
        transfer.setData('text/plain', draft.sanitizedText);
      }
      target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true, composed: true }));
    });
  }, { capture: true });

  window.addEventListener('drop', event => {
    const files = event.dataTransfer?.files;
    const target = event.composedPath()[0];
    if (!event.isTrusted || !files?.length || !(target instanceof Node)) return;
    hold(event, [...files], transfer => {
      if (!target.isConnected) throw new Error('Attachment target is gone');
      target.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true, composed: true,
        clientX: event.clientX, clientY: event.clientY }));
    });
  }, { capture: true });

  return () => pending;
}
