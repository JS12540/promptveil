# Changelog

## 1.3.9

- Replace flagged Codex and Gemini tool results with locally redacted content so the agent can continue without receiving the original values.
- Show value-free terminal notices when tool results are redacted or withheld; keep unsafe, oversized, malformed, and binary results out of model context.
- Redact structured values beneath credential-labelled keys and add synthetic regression coverage for nested secret fields.

## 1.3.8

- Replace POSIX-only fallbacks with portable Node hook launchers that return a value-free denial when they cannot start or validate CLI output.
- Enable the native hook installer on Windows and keep Codex on a simple Windows command to avoid its `cmd.exe` embedded-quote failure.
- Add Windows PowerShell and CLI-missing regression coverage for all maintained prompt hook packages.

## 1.3.7

- Use Codex's Windows-specific hook commands so PowerShell does not parse the POSIX fallback syntax.
- Add regression coverage for the Windows hook command mapping.

## 1.3.6

- Point the Cursor plugin manifest to its prompt hook configuration.
- Add packaging regression checks across all maintained agent integrations.

## 1.3.5

- Use Codex's host-specific plugin manifest so bundled prompt and tool-result hooks are discoverable.
- Add release and regression checks for the Codex hook manifest layout.

## 1.3.0

- Add host-specific plugin or extension installation for coding-agent prompt guards. Include a local protection workflow for Grok Bot.
- Open the private composer in the browser side panel from the toolbar, intercept native file pickers created outside the chat page, and allow clipboard images and reviewed PNGs in the composer.

## 1.2.0

- Scan native file-picker selections, image pastes, and drops locally on supported chat pages. Mask detected sensitive text and attach a freshly encoded PNG.
- Block suspected identity and financial documents, unreadable or unsupported images, and mixed selections containing blocked files.
- Block suspected identity and financial documents in the configured Responses relay. Check image paths exposed to the Cursor prompt hook.
- Add verified before-and-after examples, an identity-document specimen, and a publisher checklist for the new offscreen OCR permission.

## 1.1.0

- Protect PNG and JPEG screenshots on-device in the extension, web app, and CLI.
- Review and add opaque masks, then copy, download, or share the protected PNG.
- Automatically inspect supported inline images through the configured Codex relay before model forwarding.
- Add the Android adaptive install icon and an illustrated image protection guide.
- Expand multilingual prompt and credential fixture coverage and remove the diagnostic badge from the chat launcher.

## 0.1.0

- Shared rules-based detector and terminal CLI.
- Browser private composer, static landing page, and installable offline web app.
- Native Claude Code and Codex prompt guards and a separate local Codex relay.
- Repository checks, release artifacts, installation guides, and challenge evidence structure.
- Privacy regression checks, OSV lockfile scanning, CodeQL, Dependabot, and archive provenance for tagged releases.
