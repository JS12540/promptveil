import { mountImageComposer } from '../../packages/ui/image.ts';
import { mountComposer } from '../../packages/ui/composer.ts';
import { insertIntoFocusedEditor } from './insert.ts';
import { scanPausePortName, waitForSendPause } from './scan-pause.ts';
import type { ChatScanPort } from './scan-pause.ts';
import { chatEditorSelectors } from './providers.ts';

interface Tab { id?: number; url?: string }
declare const chrome: {
  tabs: {
    query(query: object): Promise<Tab[]>;
    create(options: { url: string; openerTabId: number }): Promise<Tab>;
    connect(tabId: number, options: { name: string; frameId: number }): ChatScanPort;
    sendMessage(tabId: number, message: unknown, options: { frameId: number }): Promise<unknown>;
  };
  runtime: { getURL(path: string): string };
  scripting: {
    executeScript(options: { target: { tabId: number }; func: typeof insertIntoFocusedEditor; args: Parameters<typeof insertIntoFocusedEditor> }): Promise<{ result: boolean }[]>;
  };
};

const target = await chrome.tabs.query({ active: true, currentWindow: true }).then(tabs => tabs[0]).catch(() => undefined);
const selectors = chatEditorSelectors(target?.url);
const canTransfer = Boolean(target?.url?.startsWith('https://'));
const tabId = target?.id;
const needsSendPause = canTransfer && selectors.length > 0 && tabId !== undefined;
let previousDraft: string | undefined;
let sendIsPaused: (() => boolean) | undefined;

mountComposer({
  transferOnScan: canTransfer,
  pauseSend: needsSendPause ? async signal => {
    const port = chrome.tabs.connect(tabId, { name: scanPausePortName, frameId: 0 });
    const isPaused = await waitForSendPause(port, signal);
    if (!signal.aborted) sendIsPaused = isPaused;
    return isPaused;
  } : undefined,
  async insert(text) {
    const tab = target;
    const [current] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || tab.id === undefined || !tab.url?.startsWith('https://') || current?.id !== tab.id || current.url !== tab.url) return false;
    if (!canTransfer || (needsSendPause && !sendIsPaused?.())) return false;
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [text, tab.url, selectors, previousDraft ?? ''],
      func: insertIntoFocusedEditor,
    });
    if (result?.result === true) {
      previousDraft = text;
      return true;
    }
    return false;
  },
});


const diagnostics = document.querySelector<HTMLButtonElement>('#open-guard-diagnostics');
if (diagnostics && tabId !== undefined) {
  diagnostics.addEventListener('click', async () => {
    const url = new URL(chrome.runtime.getURL('diagnostics.html'));
    url.searchParams.set('tab', String(tabId));
    try {
      await chrome.tabs.create({ url: url.href, openerTabId: tabId });
    } catch {
      const status = document.getElementById('diagnostics-open-status');
      if (status) status.textContent = 'Could not open diagnostics. Reopen PromptVeil from the chat tab and try again.';
    }
  });
} else if (diagnostics) {
  diagnostics.disabled = true;
}

let reviewId: string | undefined;
const choices = document.createElement('div');
document.querySelector('#image-status')!.after(choices);
const composerImage = mountImageComposer(needsSendPause ? async image => {
  const [current] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (current?.id !== tabId || current?.url !== target?.url) return false;
  const png = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reader.onabort = () => reject(new Error('Could not read the protected PNG'));
    reader.readAsDataURL(image);
  });
  return await chrome.tabs.sendMessage(tabId, { type: reviewId ? 'review:protected' : 'promptveil:insert-reviewed-image', id: reviewId, png, url: current.url },
    { frameId: 0 }) === true;
} : undefined, () => {
  if (reviewId && tabId !== undefined) void chrome.tabs.sendMessage(tabId, { type: 'review:cancel', id: reviewId, url: target?.url }, { frameId: 0 }).catch(() => {});
  reviewId = undefined;
  choices.replaceChildren();
});
if (needsSendPause) {
  let loading = false;
  const syncReview = async () => {
    if (loading || document.hidden) return;
    loading = true;
    try {
      const held = await chrome.tabs.sendMessage(tabId, { type: 'review:get', id: reviewId, url: target?.url }, { frameId: 0 }) as
        { id?: string; data?: string; reason?: string; expired?: boolean } | undefined;
      if (held?.expired && reviewId) composerImage.reset();
      if (!held?.data || !held.id) return;
      const [header, payload] = held.data.split(',');
      const blob = new Blob([Uint8Array.from(atob(payload), c => c.charCodeAt(0))], { type: header.slice(5).split(';')[0] });
      const scan = composerImage.scan(new File([blob], 'attachment', { type: blob.type }));
      reviewId = held.id;
      choices.textContent = held.reason + ' The chat service may receive the original immediately.';
      for (const label of ['Attach original anyway', 'Cancel']) {
        const button = document.createElement('button');
        button.textContent = label;
        button.onclick = async event => {
          if (!event.isTrusted || reviewId !== held.id) return;
          const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (active?.id !== tabId || active.url !== target?.url) return;
          await chrome.tabs.sendMessage(tabId, { type: label === 'Cancel' ? 'review:cancel' : 'review:original', id: held.id, url: target?.url }, { frameId: 0 });
          composerImage.reset();
        };
        choices.append(button);
      }
      await scan;
    } catch { /* The chat may have closed. */ }
    finally { loading = false; }
  };
  void syncReview();
  window.setInterval(syncReview, 1200);
}

