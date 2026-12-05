# 03 · Build

Repository documentation and the evidence structure were implemented and checked against the CLI and relay source. See [PS-001](../sessions/PS-001.md) and the [documentation index](../../docs/README.md). Add relevant implementation commits and verified feature sessions.

The local build produced installable CLI, extension, and website artifacts from the shared engine. The dependency registry was unavailable, so the web surfaces use native browser modules and a plain MV3 manifest. [Architecture](../../docs/architecture.md) · [PS-002](../sessions/PS-002.md)

The website now has an npm-only preview and static Vercel build. [PS-003](../sessions/PS-003.md)

Added Cursor Agent Chat support and expanded repository installation instructions. [PS-004](../sessions/PS-004.md)

Replaced prefixed sample IDs with realistic fictional numeric identifiers throughout the examples and fixtures. [PS-005](../sessions/PS-005.md)

Implemented the Chrome side panel and automatic protected transfer to the provider draft. [PS-007](../sessions/PS-007.md)

Extended the one-step composer to ten chat products with a focused-editor fallback for other HTTPS chats. [PS-008](../sessions/PS-008.md)

Added automatic protected paste for recognized Chrome chat editors. [PS-009](../sessions/PS-009.md)

Added tab-scoped Send cancellation while the private composer scans and inserts. [PS-011](../sessions/PS-011.md)

Extended shared PII and credential detection and added a Gemini CLI prompt hook. [PS-015](../sessions/PS-015.md)

Added shared redaction for the PWA, terminal stdin, and supported Codex relay tool results. [PS-016](../sessions/PS-016.md)

Expanded shared redaction to common source and configuration syntax. [PS-017](../sessions/PS-017.md)

See [PS-027](../sessions/PS-027.md) for multilingual and configuration scanner coverage and verification.

See [PS-028](../sessions/PS-028.md) for local screenshot redaction and its packaged verification.

See [PS-029](../sessions/PS-029.md) for automatic Codex image protection and its mock-provider verification.

See [PS-030](../sessions/PS-030.md) for the image attachment controls and Android launcher icon checks.

See [PS-033](../sessions/PS-033.md) for the automatic browser attachment guard and agent image checks.

See [PS-034](../sessions/PS-034.md) for automatically masked replacement attachments.

Added a bundled Devanagari OCR fallback for local image scans and the CLI, with Hindi, Marathi, Nepali, Sanskrit, and English coverage. See [PS-042](../sessions/PS-042.md) for implementation and measured package sizes.
