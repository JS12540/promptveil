# Threat model

## Protected workflows

PromptVeil reduces accidental disclosure of supported identifiers and credentials. The protected input enters the extension or PWA composer, the CLI, or a configured native hook. The provider page receives only the approved output when transfer uses PromptVeil.

## Boundaries

| Boundary | Behavior |
| --- | --- |
| Composer → provider | Keep the raw draft in the extension-owned side panel. The toolbar and host page launcher both open that panel. Only protected output goes to the selected provider editor. Keep restoration in memory in the local viewer. |
| Host → native hook | Coverage depends on the host invoking the configured hook, trust settings, and host handling of hook failures. |
| Website → app | Serve first-party static assets. Offline support covers local scanning after assets are cached. |

The PWA and CLI redaction modes replace detected credentials with irreversible markers. Config mode also masks values under unfamiliar names in JSON and common line-based configuration. Source matching covers common textual assignments and environment writes. It does not evaluate programs, resolve environment variables, or follow references into a vault. Encoded or computed secrets and unsupported syntax can escape detection. Treat the masked text as a copy for sharing. Redaction can change value types or remove parts of expressions. Native prompt hooks alone do not cover file reads. Agent logs and provider requests remain separate paths.

On configured Chrome chat sites, the text paste guard cancels a recognized editor’s native text paste and inserts approved plain text. Coverage depends on the browser running the guard and recognizing the editor. It scans the clipboard text in that paste. The native Enter and Send safeguard checks recognized UI actions. The private composer pauses those actions in its configured chat tab while scanning and transferring through a tab-local extension connection. Text typed in the provider can already be visible to its page before that check. The private composer protects prompts typed there before transfer. Shell tools, browser tools, and MCP services may send data independently. The scanner can miss unknown formats, paraphrases of sensitive facts, and data that needs more context. Browser extensions, compromised devices, clipboard utilities, and users with privileged local access may observe raw input. Providers can still see unmasked content and infer details from context. Keep sensitive payloads out of reproduced bug reports, logs, and evidence.

## Image protection boundary

The image composer decodes and scans pixels locally using bundled English OCR and a Devanagari-script fallback (Hindi, Marathi, Nepali, Sanskrit, and English). Image files, recognized text, and mask coordinates are kept in memory during the scan and review. Re-encoding exports a new PNG with opaque masks and does not carry original image metadata into it. OCR can miss text; this model is not universal regional-language coverage, and face portraits and QR codes are not automatically redacted. Review before exporting or attaching an image.

On supported top-level chat pages, the attachment guard handles trusted file input, paste, and drop events. It masks detected sensitive text with opaque pixels before relaying a new PNG. It blocks suspected identity and financial documents, uncertain scans, and failures. This is a UI event guard. Provider paths using an alternative picker API, other frames, direct network calls, or existing cloud files may bypass it. Site access and provider acceptance of replayed attachment events determine compatibility.
