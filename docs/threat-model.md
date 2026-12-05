# Threat model

## Protected workflows

PromptVeil reduces accidental disclosure of supported identifiers and credentials. The protected input enters the extension or PWA composer, the CLI, a configured native hook, or the dedicated Codex relay. The provider page receives only the approved output when transfer uses PromptVeil. The relay can send model content upstream after inspection.

## Boundaries

| Boundary | Behavior |
| --- | --- |
| Composer → provider | Keep the raw draft in the extension-owned side panel. The toolbar and host page launcher both open that panel. Only protected output goes to the selected provider editor. Keep restoration in memory in the local viewer. |
| Relay → provider | Use the fixed upstream API and a separate upstream API key. Reject unsupported request shapes and scan failures before forwarding. |
| Host → native hook | Coverage depends on the host invoking the configured hook, trust settings, and host handling of hook failures. |
| Website → app | Serve first-party static assets. Offline support covers local scanning after assets are cached. |

The PWA and CLI redaction modes replace detected credentials with irreversible markers. Config mode also masks values under unfamiliar names in JSON and common line-based configuration. Source matching covers common textual assignments and environment writes. It does not evaluate programs, resolve environment variables, or follow references into a vault. Encoded or computed secrets and unsupported syntax can escape detection. Treat the masked text as a copy for sharing. Redaction can change value types or remove parts of expressions. The Codex relay applies redaction to supported tool results it receives and leaves local file execution untouched. Native prompt hooks alone do not cover file reads. Agent logs and provider requests outside the relay remain separate paths.

On configured Chrome chat sites, the text paste guard cancels a recognized editor’s native text paste and inserts approved plain text. Coverage depends on the browser running the guard and recognizing the editor. It scans the clipboard text in that paste. The native Enter and Send safeguard checks recognized UI actions. The private composer pauses those actions in its configured chat tab while scanning and transferring through a tab-local extension connection. Text typed in the provider can already be visible to its page before that check. The private composer protects prompts typed there before transfer. Shell tools, browser tools, and MCP services may send data independently. The scanner can miss unknown formats, paraphrases of sensitive facts, and data that needs more context. Browser extensions, compromised devices, clipboard utilities, and users with privileged local access may observe raw input. Providers can still see unmasked content and infer details from context. Keep sensitive payloads out of reproduced bug reports, logs, and evidence.

## Image protection boundary

The image composer decodes and scans pixels locally using bundled English OCR and a Devanagari-script fallback (Hindi, Marathi, Nepali, Sanskrit, and English). Image files, recognized text, and mask coordinates are kept in memory during the scan and review. Re-encoding exports a new PNG with opaque masks and does not carry original image metadata into it. OCR can miss text; this model is not universal regional-language coverage, and face portraits and QR codes are not automatically redacted. Review before exporting or attaching an image.

On supported top-level chat pages, the attachment guard handles trusted file input, paste, and drop events. It masks detected sensitive text with opaque pixels before relaying a new PNG. It blocks suspected identity and financial documents, uncertain scans, and failures. This is a UI event guard. Provider paths using an alternative picker API, other frames, direct network calls, or existing cloud files may bypass it. Site access and provider acceptance of replayed attachment events determine compatibility.

The dedicated Codex relay scans up to two inline PNG/JPEG images totaling at most 4 MiB of decoded input per request. It covers supported message content and structured tool outputs that actually cross the relay. Local OCR runs in a worker with a deadline. The relay re-encodes image pixels as PNG and withholds the request if an image is unsupported, unreadable, or looks like an identity document or bank statement. It rejects remote image URLs and uploaded file IDs because it cannot inspect their bytes. OCR can miss sensitive content. Direct model traffic and independent tool uploads bypass the relay. Cursor checks only the local image paths exposed in its prompt hook. It cannot enforce what the client reads from those paths after the hook returns. An allowed Cursor attachment retains its original bytes and metadata.
