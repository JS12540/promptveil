# PromptVeil Chrome extension privacy policy

This policy describes how the PromptVeil Chrome extension handles data. Jay Shah maintains PromptVeil.

## What the extension processes

- **Prompts and pasted text.** PromptVeil processes text you enter in its composer. On supported AI chat sites, it also checks plain text pasted into a recognized chat editor and checks the current draft on recognized Send actions. This text can contain personal identifiers, credentials, or other information you include.
- **Responses you choose to restore.** If you paste a response into the local restoration tool, PromptVeil uses the current session's placeholder mappings to restore supported values.
- **Local diagnostics.** The guard records event types, counts, and status information to help troubleshoot supported chat editors. The diagnostic report does not include prompt or clipboard text.

## Where processing happens

The extension scans and restores text in your browser. It does not send prompts, detected values, restoration mappings, or diagnostic reports to PromptVeil servers. The extension has no PromptVeil sign-in or analytics tracking. PromptVeil does not sell extension user data or use it for advertising. Its handling of extension user data follows the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including its Limited Use requirements.

## How long data stays in the extension

The composer keeps text and restoration mappings in memory for the current composer session. Use **Clear session** or close the composer to end that session. The extension does not keep a persistent prompt history. Clearing the composer does not erase text already copied to your system clipboard, inserted into another site, or submitted to a chat service.

## What AI chat sites receive

If you choose **Copy protected text**, the result is written to your device's clipboard. If you choose to insert a protected draft, PromptVeil places the result in the chat editor. Text you type directly into a chat editor can already be visible to that site before PromptVeil checks a Send action. The chat service handles text it receives under its own privacy policy. Review the draft before sending, since supported detection rules can miss sensitive details.

## Site access and your choices

The extension uses named site access to run its paste, Send, and attachment checks on supported AI chat sites. It uses active-tab access and scripting for user-initiated draft insertion and the browser side panel for its private composer. It uses the offscreen permission to run its bundled local OCR worker for native attachments. You can manage site access, disable the extension, or remove it from Chrome's extensions page.

## Contact

For privacy questions, contact the maintainer through [PromptVeil on GitHub](https://github.com/JS12540/promptveil/issues). Keep real prompts, credentials, and personal information out of public issues.

## Images you choose to protect

When you select, paste, or drop files on a supported chat page, the extension can hold them for a local scan. It processes file bytes and OCR results in memory. It masks detected sensitive text on an image that passes the check and passes a newly encoded PNG to the chat page through the attachment control. If a supported image needs review, PromptVeil holds it in memory for up to five minutes. You can review that same image in the private composer, cancel, or explicitly attach the original once. Choosing the original transfers the unchanged file, including any sensitive details and metadata, to the current chat. The chat provider can receive the attachment immediately.

When you open the image composer and choose or paste a PNG or JPEG, the extension processes its pixels and recognized text on your device. The preview remains in the current composer until you clear it, select another image, or close the composer. PromptVeil does not upload the source image or recognized text to its servers. Copying creates a protected PNG on your clipboard, downloading writes it to your device, and **Attach reviewed PNG to chat** transfers the masked PNG to the selected chat after you confirm your review. The service that receives the copy handles it under its own policy.
