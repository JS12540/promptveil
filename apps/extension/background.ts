import { findChatProvider } from './providers.ts';

declare const chrome: {
  runtime: {
    id: string;
    getURL(path: string): string;
    getContexts(filter: { contextTypes: string[]; documentUrls: string[] }): Promise<unknown[]>;
    sendMessage(message: unknown): Promise<unknown>;
    onMessage: {
      addListener(listener: (message: unknown, sender: { id?: string; url?: string; frameId?: number; tab?: { id?: number } }, respond: (result: unknown) => void) => boolean | void): void;
    };
  };
  sidePanel: {
    open(options: { tabId: number }): Promise<void>;
    setPanelBehavior(options: { openPanelOnActionClick: boolean }): Promise<void>;
  };
  offscreen: { createDocument(options: { url: string; reasons: string[]; justification: string }): Promise<void> };
};

const scanner = 'attachment-scan.html';
let scanning = false;

void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(error => {
  console.error('PromptVeil could not enable the toolbar side panel.', error);
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id ||
      sender.frameId !== 0 || sender.tab?.id === undefined || !findChatProvider(sender.url)) return;
  if (message === 'promptveil:open-composer') {
    chrome.sidePanel.open({ tabId: sender.tab.id }).then(() => respond(true), () => respond(false));
    return true;
  }
  const request = message as { type?: unknown; data?: unknown } | undefined;
  if (request?.type !== 'promptveil:scan-attachment') return;
  const { data } = request;
  if (scanning || typeof data !== 'string' || data.length > 16 * 1024 * 1024 + 1024) {
    respond('unverified');
    return;
  }
  scanning = true;
  void (async () => {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [chrome.runtime.getURL(scanner)] });
    if (!contexts.length) await chrome.offscreen.createDocument({
      url: scanner, reasons: ['WORKERS'], justification: 'Run the bundled OCR worker to check chat attachments locally.',
    });
    return chrome.runtime.sendMessage({ type: 'promptveil:run-attachment-scan', data });
  })().then(respond, () => respond('unverified')).finally(() => { scanning = false; });
  return true;
});
