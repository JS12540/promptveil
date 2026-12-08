# PromptVeil contributor and coding-agent guide

PromptVeil is a local-first privacy guard for text prompts and image attachments. Keep this file as the short, durable rulebook for humans and coding agents working in this repository. Detailed setup, commands, hook behavior, and compatibility belong in the linked documentation.

## Privacy and security rules

- Process prompt, file, and image content locally. Never add real prompts, credentials, personal data, account names, or absolute personal paths to tests, fixtures, logs, screenshots, or evidence.
- Use clearly synthetic values in every test and example. Synthetic credential strings must be nonfunctional and must not resemble live secrets closely enough to trigger secret scanners accidentally.
- Never print, persist, or include detected values in hook messages, CLI diagnostics, tests, or evidence. Assert that values are absent from returned output.
- Treat every scan as bounded input. Oversized, malformed, unsupported, binary, or failed scans must produce an explicit safe outcome; do not silently pass content that the hook contract permits withholding.
- Do not claim universal detection, coverage, or accuracy. Describe the exact recognizers, input types, host hooks, and tested limits.
- Keep the data-flow boundary clear: scanning and redaction stay on-device; browser insertion, filesystem access, and rendering stay in their owning app boundary. Do not add a model relay, telemetry, or remote scanning for prompt data.

## Architecture

- Put shared text recognition and policy in `packages/core`. Put shared image OCR and masking policy in the core image modules. App-specific adapters translate host input/output contracts; they must not fork detection rules.
- Keep filesystem access in the CLI or host adapter that owns it, browser transfer in `apps/extension`, and UI/rendering in `packages/ui` or the owning app. Coding-agent hooks use each host's native hook protocol; PromptVeil does not proxy model-provider requests.
- Treat a host hook as a protocol boundary. Match the documented event and payload and return only its documented response schema. Never include detected values in notices or diagnostics; only pass the locally sanitized replacement to the model when the host supports replacing tool output.
- Do not imply that a post-tool hook can undo a file read, command, network request, or other side effect. A result hook can only change what the model receives after the tool has already run.
- Preserve unrelated settings, hooks, plugin configuration, and user data when installing, updating, or removing integrations. Preview changes, make writes atomic, and keep uninstall limited to PromptVeil-owned entries.
- Maintain explicit support boundaries for hosts whose hooks cannot expose or replace tool output. In particular, do not claim read-result protection for an integration whose post-tool event omits output or cannot replace/block it.
- Update `docs/agents.md` and `docs/compatibility.md` whenever host coverage, install steps, runtime requirements, or limitations change. Keep commands usable by end users who do not clone the repository.

## Agent output protection

- User-prompt hooks scan text before submission. Tool-output hooks scan the result returned by file reads, shells, MCP calls, and other host tools before that result reaches the model.
- Use each host's own output contract. Codex can replace a flagged result with hook feedback, so provide the sanitized result in that feedback and a value-free terminal notice; structured data becomes text. Claude Code can replace a tool result with a shape-compatible redacted result. Gemini CLI can hide a result and use the redacted content in its replacement reason. Other hosts must be evaluated against their current documentation before being advertised as covered.
- For hosts that support safe output replacement, redact string values locally and never log originals. Preserve response structure where the host permits it. If a host only supports withholding, or the result is oversized, malformed, binary, or cannot be safely transformed, return a short explanation without an excerpt. Keep unverified output out of model context where the host allows it.
- Test ordinary output, supported identifiers, credentials, structured key/value output, oversized input, malformed events, and image/binary output. Verify the original sensitive values do not appear in the hook response.
- Prompts and tool results are separate flows. A prompt-only hook is not evidence that a later file read is protected. Verify every advertised event independently with a synthetic read result.
- Codex, Claude Code, and Gemini CLI currently have documented post-tool output control in the maintained integration. Cursor, Antigravity, Grok Build/Grok Bot, and other agents have different coverage; see the compatibility matrix. Do not infer universal support from marketplace availability.

## Tests and verification

- Use Node.js `>=22.18.0` and the pinned package-manager metadata in `package.json`.
- Start with focused tests for the changed component, such as `node --experimental-strip-types --test tests/cli.test.ts tests/agent-plugins.test.ts` for CLI/plugin hooks.
- Before handoff, run the relevant documented checks: `npm test`, `npm run test:security`, `npm run typecheck`, `npm run build`, `npm run release:check`, and `git diff --check`. Do not report a check as passing unless it completed successfully.
- Do not add a flaky browser test or weaken an assertion to make CI green. Keep browser fixtures deterministic and synthetic; document a pending live-host check rather than claiming it passed.
- Inspect packaged artifacts and manifest versions after changing packaging or release metadata. Keep user-facing version references and checksums synchronized.

## Evidence Pack and releases

- For substantive implementation or release work, add a concise sanitized session record under `evidence/sessions/`, update the relevant stage record under `evidence/stages/`, and record actual commands and outcomes.
- Mark host/account access, CI runs, release publication, and live marketplace verification as unavailable or pending when they were not observed. Link commits and CI run URLs only when they exist.
- Do not stage unrelated user files, local build output, real screenshots, `.env` files, credentials, or personal paths. Review `git status` and staged diffs before committing.
- Use the release guide in `docs/releasing.md`; do not publish a store release, GitHub release, or live integration merely because a local build succeeds.
