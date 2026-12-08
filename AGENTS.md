# PromptVeil contributor and coding-agent guide

This file is the working guide for contributors and coding agents. Follow it before changing code. Use the linked documentation for user-facing instructions and host-specific details.

## Project purpose and assumptions

PromptVeil scans prompt text and supported image attachments locally before users transfer them to AI chats or coding agents. Shared recognition and masking rules live in the core packages; browser, CLI, and agent adapters connect those rules to their host interfaces.

Treat these as engineering assumptions, not universal guarantees:

- Detection covers documented patterns and tested language/input combinations. It is not a promise to find every secret, identity document, language, OCR variant, or contextual personal detail.
- Scans are bounded and local. Do not upload user content to PromptVeil services, add telemetry for content, or add a model-provider proxy/relay.
- Host hooks have different powers. A prompt hook may block but be unable to rewrite a prompt. A post-tool hook runs after the tool action and can only change model-bound output when that host's contract permits replacement.
- Unsupported, malformed, oversized, binary, or uncertain input must follow the documented safe outcome for that integration. Never claim coverage for content a host does not expose.
- Tests and examples use fictional, nonfunctional data. Never copy real secrets, prompts, personal information, account names, or personal paths into the repository, logs, screenshots, or evidence.

## Technology and workspace

- **Language/runtime:** TypeScript and JavaScript ES modules on Node.js `>=22.18.0`; `.node-version` pins the local development version. The Node built-in test runner runs unit tests and supports native TypeScript stripping.
- **Package management:** pnpm workspace, pinned to `pnpm@10.11.0` in `package.json`. `pnpm-workspace.yaml` includes `apps/*`, `packages/*`, and `adapters/*`.
- **Browser clients:** static HTML/CSS/TypeScript PWA and a Manifest V3 Chromium extension. The shared composer UI is in `packages/ui`; extension permissions and supported sites are deliberately scoped.
- **Recognition:** shared text and image policy in `packages/core`; local OCR uses the packaged Tesseract WASM runtime and English/Devanagari model assets. Image support also uses MediaPipe face detection and jsQR. Do not add remote OCR or a provider API dependency.
- **CLI and host integrations:** `apps/cli` provides local commands, image protection, and native hook installation. `adapters/` describes host-specific protocols. Current maintained output replacement is host-specific; see the compatibility matrix before extending claims.
- **CI:** GitHub Actions runs documentation/link and workflow checks, cross-platform CLI/unit jobs, agent integration, packaged browser E2E, evaluation/package verification, and security scans.

| Path | Responsibility |
| --- | --- |
| `packages/contracts` | Shared findings and result types |
| `packages/core` | Text detection, policy, span handling, image policy |
| `packages/ui` | Private composer, scan worker, OCR and image-review UI |
| `apps/web` | Static website and installable offline web app |
| `apps/extension` | Chromium extension, supported-site bridge, paste/send and attachment guards |
| `apps/cli` | CLI, filesystem operations, native agent installer, image-protection worker |
| `adapters/` | Agent-specific hook configuration and response contracts |
| `tests/` | Unit, host-contract, packaging and browser tests using synthetic fixtures |
| `eval/` | Deterministic synthetic quality evaluation |
| `docs/` | User guides, architecture, threat model and compatibility boundaries |
| `evidence/` | Sanitized record of work and observed verification |
| `.github/workflows/` | CI and release automation |

## First-time setup

Use Node.js 22.18 or later and Git. Install the pinned workspace dependencies from the repository root:

```sh
corepack pnpm install --frozen-lockfile
```

If Corepack is unavailable, install pnpm 10.11.0 and run `pnpm install --frozen-lockfile`. On Windows PowerShell, use `npm.cmd` when a PowerShell execution policy blocks an npm script shim. CI uses the lockfile and does not depend on global project packages.

Start the local web app:

```sh
npm run dev
```

Open `http://127.0.0.1:8000/`. Stop the server with Ctrl+C. `npm run dev` builds the web app before starting the local static server. The app and scanner work offline after their assets are cached.

## Common commands

Run from the repository root. npm aliases are provided for the main tasks; `corepack pnpm` is also supported.

| Command | Purpose |
| --- | --- |
| `npm test` | Run every `tests/*.test.ts` Node test |
| `npm run test:security` | Run core, OCR/image, text/configuration, paste, send, pause and worker security regressions |
| `npm run typecheck` | Type-check the TypeScript project |
| `npm run eval` | Run the deterministic synthetic evaluation and print its measured metrics |
| `npm run build` | Build the web app, extension, CLI and agent packages, then produce release archives and checksums under `dist/` |
| `npm run build:web` | Build only the static web app for local preview or web deployment |
| `npm run release:check` | Validate generated archive presence, size limits and checksums; run after `npm run build` |
| `git diff --check` | Detect whitespace errors before committing |
| `node --test tests/agent-plugins.test.ts` | Run the focused agent hook and installer contract tests |
| `node --experimental-strip-types --test tests/cli.test.ts tests/agent-plugins.test.ts` | Run focused CLI and agent integration tests |

For local extension testing, build with `npm run build`, then load the generated unpacked extension directory described in `docs/releasing.md`; Chrome/Edge load an extracted directory, not the ZIP. Browser E2E uses packaged synthetic fixtures and a controlled test page. Do not weaken a browser assertion because a host changed; update the integration based on observed behavior and keep deterministic local coverage.

Before handing off a substantive code change, run the applicable focused checks. For broad changes run, in order:

```sh
npm test
npm run test:security
npm run typecheck
npm run eval
npm run build
npm run release:check
git diff --check
```

Build before release-check because release-check inspects generated artifacts. State any failed, skipped, timed-out, or host-dependent check honestly. Do not say CI passed until a GitHub Actions run confirms it.

## Coding rules

- Put shared detection and redaction logic in `packages/core`; do not duplicate or fork recognizers in apps/adapters.
- Keep filesystem access in the CLI or the owning host adapter. Keep browser insertion in `apps/extension`, rendering in the UI/app, and all network boundaries out of prompt scanning.
- Treat each host hook as a protocol boundary. Read its current event schema and return only fields that host documents. Never include original flagged values in messages, logs, stderr, or hook feedback.
- Preserve ordinary diagnostic output and unrelated structured content. For hosts supporting replacement, return sanitized content in the host's documented shape. If content cannot be safely transformed, use the documented value-free withholding/denial response.
- Never imply that a post-tool event reverses a file read, command, network request, or other side effect. It only controls what may reach the model afterward.
- Preserve unrelated user settings, plugins, hooks, and files. Installer updates must be previewable, atomic where practical, idempotent, and limited to PromptVeil-owned entries. Uninstall must not remove user configuration.
- Keep supported-site permissions narrow. New sites or permissions need a clear single-purpose reason, tests, privacy-policy review, and release documentation.
- Do not add real identity-document images. Generate fictional fixtures and ensure any synthetic credential patterns cannot be used for authentication.
- Do not assert universal detection or a numerical accuracy guarantee from a synthetic corpus. Document recognizers, model assets, tested languages, and OCR limits precisely.

## Tests and CI expectations

Add regression coverage beside the owning subsystem:

- `tests/core.test.ts` and `tests/text-coverage.test.ts`: identifiers, credentials, language labels, false-positive preservation, Unicode spans and structured assignments.
- `tests/image.test.ts`: OCR boxes, masks, image-document screening, uncertainty, size bounds and synthetic fixtures.
- `tests/paste.test.ts`, `tests/send.test.ts`, and `tests/scan-pause.test.ts`: browser event interception and recognized Send paths.
- `tests/agent-plugins.test.ts` and `tests/cli.test.ts`: hook schemas, sensitive-value removal, installer safety, command behavior and output handling.
- `tests/e2e/browser.mjs`: packaged browser interactions and local OCR fixtures. Only add deterministic synthetic cases; avoid dependence on signed-in third-party sites.

The CI workflow has separate quality, cross-platform unit/CLI, agent integration, browser E2E, evaluation/package, security, and generated detection-matrix jobs. A passing local test is not proof that each live agent version, browser store, provider, or marketplace works. Verify the relevant compatibility entry and report live checks as pending unless actually observed.

The synthetic detection matrix distinguishes true positives, true negatives, false positives, and false negatives for its selected fixtures. These counts describe that test corpus only; they are not a real-world accuracy claim.

## Agent-specific boundaries

Read [`docs/agents.md`](docs/agents.md) for installation and host-specific commands and [`docs/compatibility.md`](docs/compatibility.md) before claiming a feature works in a host.

- **Codex:** native prompt-submit hooks can block flagged prompts but cannot rewrite submitted prompt text. The post-tool hook can replace a flagged tool result with sanitized feedback according to the supported contract. PromptVeil does not route Codex traffic through a provider relay and does not require a separate model API key.
- **Claude Code:** prompt and tool-result events have distinct contracts; tool-result replacement must preserve the compatible response shape.
- **Gemini CLI:** use its documented `BeforeAgent` and `AfterTool` response formats; unsupported or unsafe results must not be echoed.
- **Cursor, Antigravity, Grok Build/Grok Bot, and other agents:** coverage differs. Do not infer output protection from prompt hooks or marketplace installation. Respect the exact limitations in `docs/compatibility.md`.

Test prompt events and tool-result events separately. A prompt-only hook does not protect a later read. A native hook is only protection for data and actions the host exposes to it.

## Evidence, release, and Git hygiene

For substantive work, add a concise sanitized record under `evidence/sessions/` and update the relevant stage file under `evidence/stages/`. Include the actual commands, outcomes, pending CI or host checks, and commit/CI links once available. Never store original findings in evidence.

Before committing:

1. Review `git status` and inspect the diff.
2. Stage only files related to the requested change. Do not stage local build output, `.env` files, real screenshots, credentials, personal paths, or unrelated user files.
3. Run `git diff --cached --check` and verify generated versions/checksums if packaging changed.
4. Use a concise commit subject describing the change.

Follow [`docs/releasing.md`](docs/releasing.md) for tags, archive checks, GitHub Releases, web deployment, and browser-store updates. Do not publish a store package, GitHub release, or live integration just because a local build passes. Coding-agent-only changes do not require a Chrome Web Store submission.
