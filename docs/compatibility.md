# Compatibility matrix

The table lists capabilities in the prerelease and the checks used to establish support. Use synthetic data for verification.

| Surface | Scope | Verification |
| --- | --- | --- |
| CLI from source | stdin protection and value-free findings | Node.js v26.0.0 on macOS. The synthetic ID was masked, ₹25,000 was preserved, and a synthetic credential was blocked with exit code 2. |
| Packaged CLI | Clean installation and stdin protection | Installed the local tarball into a clean npm prefix on macOS using Node.js v26.0.0. The CLI masked the synthetic ID and preserved the currency amount. |
| Chrome and Edge | Private scan, approved copy or insertion | Focused editor transfer passed synthetic fixture checks. Branded browser checks pending. |
| ChatGPT, Claude, Gemini, Grok, DeepSeek, Perplexity, Microsoft Copilot, Mistral Vibe, Poe, and Qwen | In-page launcher, one-step draft insertion, and automatic paste and Send checks for recognized editors in Chrome | Origin, editor selection, paste recovery, Send gestures, and scan-pause fixture checks passed. Live signed-in provider checks are pending. See the [provider audit](../evidence/audit/chrome-providers.md). |
| Other HTTPS chats | Toolbar Protect and insert into a compatible focused editor | Focused editor and ambiguity fixtures passed. Results depend on the provider editor. |
| Android Chrome and iPhone Safari | Installation, offline app, clipboard | Physical-device checks pending. |
| Claude Code | `UserPromptSubmit` prompt protection and `PostToolUse` result redaction | Synthetic adapter tests verify prompt protection, shape-preserving result redaction, and a value-free user notice. Live Claude Code result replacement, timeout, and cloud-tool behavior remain pending. |
| Codex | Native `UserPromptSubmit` prompt protection and `PostToolUse` result redaction; optional Responses relay for redact-and-continue | Native prompt hooks cannot rewrite a submitted prompt, so the direct-session hook blocks flagged prompts. The optional local relay redacts supported text and continues the request before forwarding; synthetic regression tests cover 300 sensitive and 180 benign prompts. Post-tool feedback replaces flagged results with locally redacted text. Live Codex behavior and trust remain pending. |
| Cursor Agent Chat | Native `beforeSubmitPrompt` blocking for prompt text and image paths exposed as attachments | Synthetic hook checks cover identity images, sensitive screenshots, and unreadable files. Desktop client verification pending. |
| Gemini CLI | Native `BeforeAgent` prompt protection and `AfterTool` result redaction | Synthetic adapter tests verify prompt protection, replacement of flagged results with redacted text, user notices, and withholding of oversized, malformed, or image results. Live Gemini CLI result replacement remains pending. |
| Claude Code, Codex, Gemini CLI, Cursor, Antigravity, and Grok Build packages | Public GitHub repository or host marketplace installation with PromptVeil 1.3.9 CLI installed | Synthetic command-launch tests cover POSIX shell and Windows PowerShell; Codex Windows uses `commandWindows` to invoke the npm shim directly. Live marketplace/repository installation and blocking checks remain pending for hosts identified as pending below. |
| Google Antigravity | Plugin-based text guard at `PreInvocation` | Live host installation and blocking checks pending. The documented `PostToolUse` payload omits tool output, so file-read result scanning is unavailable through this hook. |
| Grok Build Terminal UI | Plugin-based text guard at `UserPromptSubmit` | Live host installation and blocking checks pending. Tool-result coverage is not claimed; behavior differs between Terminal UI, Agents Window, and hosted tools. |
| Grok Bot | Manual scanning in the local CLI or browser composer | Review the protected result before sharing. Grok Bot’s enterprise inference hooks require a public HTTPS endpoint. [Endpoint requirements](https://docs.grok.com/grok-bot/inference-hooks#endpoint-requirements) |
| Codex HTTP Responses relay | Supported model-bound text through isolated API-key configuration | Socket-free fixtures verify masking in forwarded file-read text and structured environment maps. Live API-key smoke pending. |

Document browser and OS versions, provider URL, auth mode, and insertion versus copy on each run. Coverage applies to the tested workflow and configuration.

Live ChatGPT testing of G4 confirmed that standard customer ID labels were masked and two misspelled labels escaped. The G5 regression tests cover both spellings, and the diagnostics tab exposes typing scans and canceled gestures. Live G5 verification is pending. [G5 audit](../evidence/audit/chrome-typing-diagnostics.md)

The packaged PWA caches its scan worker and module dependencies within the composer service worker scope for offline reloads.

The shared text test matrix exercises selected localized customer ID and date-of-birth labels, Unicode digits, and source and dotenv forms. See the [coverage matrix](testing.md#multilingual-and-configuration-coverage) for exact languages and fixture boundaries.

Agent tool-output hooks use the standard PII and credential recognizers rather than broad configuration parsing, which avoids masking ordinary diagnostic key/value lines. Arbitrary unlabeled values in logs or config-like output are outside that detection guarantee.

Image protection uses bundled English and Devanagari OCR, local MediaPipe face detection, and jsQR for PNG and JPEG. The Devanagari model covers Hindi, Marathi, Nepali, Sanskrit, and English. Identity images auto-attach only after readable text, face, and QR regions are all masked; failed coverage stays blocked. This does not cover every regional or world script or every barcode format. Packaged Chromium fixtures cover ordinary image reattachment; the new face and Aadhaar-style auto-attachment path still needs browser integration verification. Live provider acceptance of replayed attachments remains to be checked. See [image usage](usage.md#protect-images) and the [packaged checks](testing.md#image-redaction-checks).

The dedicated Codex relay supports inline PNG/JPEG input in supported Responses message and structured tool output items. It redacts supported text in prompts and forwards the protected request; it stops possible identity documents and bank statements. Codex's native prompt hook cannot rewrite prompt text, and direct model traffic is outside the relay. Other host integrations continue to follow the event and response capabilities in this matrix; do not assume their prompt hooks can rewrite submitted text.
