# 07 · Ship

The README now documents publication and installation for Chrome, Brave, Edge, Firefox, and Safari. The local extension ZIP contains its manifest at the archive root. [Browser publication guide](../../README.md#publish-the-extension) · [PS-019](../sessions/PS-019.md)

A clean source ZIP passed archive checks and a fresh-extraction build and test run. [PS-020](../sessions/PS-020.md)

Public release, deployment, and signed-out checks are pending. Use the [release procedure](../../docs/releasing.md) and [submission checklist](../submission-checklist.md). Link the tagged artifacts, checksums, compatibility attestations, and demo after verification.

Local build produced the extension ZIP, site ZIP, and npm-installable CLI tarball. Checksums and archive integrity passed. A clean local npm prefix installed the CLI and passed the synthetic mixed-ID smoke. [PS-002](../sessions/PS-002.md)

The public README and its CI guide were updated and verified in [PS-022](../sessions/PS-022.md).

The refreshed landing page and desktop and mobile browser checks are recorded in [PS-023](../sessions/PS-023.md).

The public customer-support example and its browser verification are recorded in [PS-024](../sessions/PS-024.md).

The generated documentation hub and its verification are recorded in [PS-025](../sessions/PS-025.md).

See [PS-026](../sessions/PS-026.md) for the Chrome extension privacy policy and packaged browser verification.

See [PS-031](../sessions/PS-031.md) for the 1.1.0 artifacts, store screenshots, and remaining manual checks.

See [PS-032](../sessions/PS-032.md) for verified 1.1.0 store screenshots and the local YouTube Short.

See [PS-035](../sessions/PS-035.md) for the 1.2.0 release artifacts and remaining publication steps.

See [PS-040](../sessions/PS-040.md) for the package title change and Chrome Web Store upload instructions.

See [PS-041](../sessions/PS-041.md) for public repository/marketplace installation routes across supported agents and the terminal CLI. External-host installation and v1.3.2 release publication remain pending.
- [Prepare 1.3.3 and verify release archives](../sessions/PS-044.md)
- [Add local tool-result protection for Codex, Claude Code, and Gemini CLI; prepare 1.3.4](../sessions/PS-045.md). Local tests and archives passed; host installation, CI, release tagging, and publication remain pending.
- [Fix Codex plugin hook discovery and prepare 1.3.5](../sessions/PS-046.md). Local tests and release archive checks passed; hosted CI and live Codex `/hooks` verification remain pending.
- [Audit and fix hook discovery across agent packages; prepare 1.3.6](../sessions/PS-047.md). Local tests and release archive checks passed; live host UI checks remain pending.
- [Fix Codex hook command failure on Windows; prepare 1.3.7](../sessions/PS-048.md). Windows command-shim smoke checks and local unit, security, typecheck, build, and release checks passed; live Codex UI verification remains pending.
- [Make maintained coding-agent hook launchers portable and enable the native installer on Windows; prepare 1.3.8](../sessions/PS-049.md). Local unit, security, PowerShell, Git Bash, Codex `cmd.exe`, typecheck, build, and archive checks passed. Hosted CI, live agent trust checks, and the 1.3.8 GitHub release remain pending; no browser-store submission was made.
- [Replace flagged Codex and Gemini tool results with redacted text, notify users, and prepare 1.3.9](../sessions/PS-050.md). Local unit, security, typecheck, build, and release archive checks passed. Hosted CI and live host checks remain pending; no release or browser-store submission was made.
- [Preserve ordinary agent diagnostics while scanning tool output](../sessions/PS-051.md). The broad configuration parser was removed from generic hook output; multi-platform and multi-language diagnostic fixtures pass alongside secret-redaction checks. Local unit, security, typecheck, build, release archive, and diff checks passed; hosted CI and live hook verification remain pending.
- [Add tool-output confusion-matrix coverage](../sessions/PS-052.md). Codex, Claude Code, and Gemini CLI tests report 24 true positives, 27 true negatives, zero false positives, and zero false negatives across synthetic PII, credentials, structured output, and ordinary diagnostics. Local test, security, typecheck, build, and archive checks passed; hosted CI is pending.

See [PS-053](../sessions/PS-053.md) for automatic publication of the synthetic regression matrix to the README and homepage after all Verify jobs pass on main. The CI job writes only the two generated documentation files with a scoped GitHub token, skips pull requests and stale runs, and links the successful run and commit. Local verification passed; hosted CI and any resulting Vercel deployment remain pending.

- [Redact supported relay prompts before forwarding](../sessions/PS-054.md). Native prompt-submit hooks cannot rewrite the submitted prompt; a local Responses relay now redacts supported text and continues. The synthetic relay matrix covers 480 prompts (TP=300, TN=180, FP=0, FN=0); unit/security tests, Codex mock relay E2E, typecheck, build, release check, and diff check passed locally. Hosted CI and live provider verification remain pending; no commit or push was made.

- [Remove the API-key-backed Codex relay](../sessions/PS-055.md). The relay command, gateway package, relay-only tests, and setup guidance were removed. Native hook behavior remains unchanged and does not require a PromptVeil or provider API key; flagged native prompt submissions are still blocked because the host hook cannot rewrite prompt text. Local checks passed; hosted CI and live host verification remain pending.
