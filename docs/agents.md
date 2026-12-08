# Coding-agent setup

Install PromptVeil from its public GitHub repository or tagged release. End users do not need to clone the source repository or unpack a plugin archive. PromptVeil 1.3.9 is the documented package version; the public CLI tarball is available after its GitHub release is published. Check the [compatibility matrix](compatibility.md) before relying on a host or platform.

## Install the local CLI once

Agent plugins use a small Node launcher to find and run the installed PromptVeil CLI, passing the hook input through stdin. If Node or the CLI is unavailable, the launcher returns a value-free block response. Install Node.js 22.18 or later, then install the versioned CLI package directly from the GitHub Release:

```sh
npm install -g https://github.com/JS12540/promptveil/releases/download/v1.3.9/promptveil-1.3.9.tgz
promptveil --help
```

On Windows PowerShell, use `npm.cmd` if PowerShell blocks the npm script. The launcher is shell-neutral and resolves the npm shim on Windows, macOS, and Linux. Codex uses its documented Windows-specific command field to invoke `promptveil.cmd` directly because Codex wraps Windows hook commands through `cmd.exe`. The native `promptveil install` command also supports Windows, macOS, and Linux.

## Choose one agent installation

Restart the agent after installation, review the installed hook, and run the synthetic verification below. Don’t install both the marketplace plugin and direct native guard for the same host.

| Host | End-user install route | Coverage |
| --- | --- | --- |
| [Claude Code](#claude-code) | Add PromptVeil’s GitHub marketplace | Submitted prompt text; replaces supported flagged tool-result text with the shape-preserving redacted result before the model receives it |
| [Codex](#codex) | Add PromptVeil’s GitHub marketplace | Native prompt hook can block flagged text but cannot rewrite it; optional local Responses relay redacts supported prompts before forwarding. Tool-result hook replaces flagged output with locally redacted text. |
| [Gemini CLI](#gemini-cli) | Install the GitHub extension | Submitted prompt text; replaces flagged tool results with redacted text in the hook reason before the model receives it |
| [Cursor Agent Chat](#cursor-agent-chat) | Import the GitHub marketplace in Customize | Submitted prompt text and exposed local image paths; tool-result rewriting is not supported |
| [Google Antigravity](#google-antigravity) | Install the GitHub plugin | User text provided to the pre-invocation hook; post-tool events do not expose tool output |
| [Grok Build Terminal UI](#grok-build-terminal-ui) | Import the GitHub repo in its marketplace | Submitted prompt text; tool-result coverage depends on the selected Grok surface and is not claimed |
| [Other hook-capable agents](#other-hook-capable-agents) | Use a native PromptVeil guard if supported | Text exposed by that host’s hook |
| [Grok Bot](#grok-bot) | Scan in the PromptVeil composer or CLI before sharing | Text and images explicitly scanned by the user |

## What happens when an agent reads a file

Prompt checks and tool-result checks are separate hooks. A prompt-only integration does not protect later reads. On supported clients, PromptVeil scans the model-facing result from file reads, shell commands, MCP tools, and other tools after the tool finishes but before the result is passed back to the model. The user sees a short notice when supported sensitive text is redacted. This does not undo the read or any other tool side effect.

| Host | File/tool result behavior | Practical limit |
| --- | --- | --- |
| Claude Code | Replaces supported result text with locally redacted text while keeping the tool response shape. | Output is already produced; files, commands, and network effects are not undone. Some cloud tools may ignore output replacement. |
| Codex | Replaces the original flagged result with hook feedback containing the locally redacted result. The user receives a value-free notice; the agent continues with the protected text. | Codex does not expose a shape-preserving output rewrite field, so structured results are serialized into text. Oversized, malformed, binary, or unscannable results are withheld. |
| Gemini CLI | Hides the original flagged result and uses the redacted result in the hook reason sent to the agent; the user also receives a value-free notice. | The result is text in the hook reason rather than the original tool-response object. Oversized, malformed, binary, or unscannable results are withheld. |
| Cursor Agent Chat | No supported general result replacement is enabled. | `beforeReadFile` behavior and hook logging vary by Cursor version; verify the current client before relying on it. |
| Antigravity | Prompt guard only. | Its documented `PostToolUse` event contains tool-call details and errors, not the returned tool output. |
| Grok Build / Grok Bot | No general local read-result protection is claimed. | Hosted tools can redact results before a local hook sees them; some surfaces only allow MCP output replacement. Grok Bot server hooks require a public endpoint. |

The scan and redaction run locally. A terminal notice never includes the detected value. If scanning or replacement fails, supported output-control hooks withhold the result instead of returning the original. Images and binary tool results are treated as unverified; use PromptVeil’s image composer or CLI image workflow. No hook can guarantee that every coding agent, plugin, shell, remote tool, or future client routes all model-bound data through that hook.

Tool-output scanning uses the standard supported PII and credential recognizers. It does not treat arbitrary `key: value` diagnostic lines as configuration: broad configuration mode would incorrectly redact ordinary output such as route counts, build errors, and stack traces. As a result, unlabeled or unsupported values in configuration-like output may not be detected; use explicit labels for supported sensitive fields and review outputs before sharing.

## Claude Code

In Claude Code, add the public GitHub repository as a marketplace and install the plugin:

```text
/plugin marketplace add JS12540/promptveil
/plugin install promptveil@promptveil
```

Use Claude Code 2.1.295 or later for the failure-blocking hook behavior. Start a new session and inspect `UserPromptSubmit` and `PostToolUse` under `/hooks`. Remove it with `/plugin uninstall promptveil@promptveil`. [Claude Code marketplace guide](https://code.claude.com/docs/en/plugin-marketplaces) · [Hook failure behavior](https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails)

## Codex

From the Codex CLI, register the public repository—no `./plugins/...` path or local folder is needed:

```sh
codex plugin marketplace add JS12540/promptveil
codex plugin add promptveil@promptveil
codex plugin list
```

On Windows, Codex uses its explicit `commandWindows` entries and invokes the npm `promptveil.cmd` shim directly because Codex runs Windows hook commands through `cmd.exe`. On macOS and Linux, the hook launcher locates the CLI shim and returns a value-free block response if it cannot start or validate the hook output. Keep the installed CLI on `PATH` on every platform.

After an update, refresh the repository marketplace and restart Codex:

```sh
codex plugin marketplace upgrade promptveil
```

Codex may require renewed hook review after a plugin update. After restarting, open `/hooks` and review and trust both PromptVeil entries again before testing; non-interactive `codex exec` cannot show the review prompt.

Then inspect both `UserPromptSubmit` and `PostToolUse` under `/hooks`, and review and trust the displayed definitions. If `/hooks` still lists no PromptVeil entries, remove and reinstall the plugin with `codex plugin remove promptveil@promptveil` and `codex plugin add promptveil@promptveil`, then restart Codex. Remove the marketplace with `codex plugin marketplace remove promptveil`. In Codex desktop, add `JS12540/promptveil` as a repository marketplace in Plugins, then install PromptVeil from that source and restart the app. Plugin-bundled hooks are declared by the Codex-specific `.codex-plugin/plugin.json`; they are loaded from the installed plugin cache, not directly from the working tree. [Codex marketplace sources](https://developers.openai.com/plugins/build/plugins#add-a-marketplace-from-the-cli) · [Hook trust](https://learn.chatgpt.com/docs/hooks#plugin-bundled-hooks)

## Gemini CLI

The repository includes a root-level Gemini extension manifest, so install directly from GitHub:

```sh
gemini extensions install https://github.com/JS12540/promptveil --ref main
gemini extensions list
```

Restart Gemini CLI and verify the `BeforeAgent` and `AfterTool` hooks with synthetic prompt and tool-result checks. Update later with `gemini extensions update promptveil`; remove it with `gemini extensions uninstall promptveil`. [Gemini CLI install and update](https://geminicli.com/docs/extensions/reference/#manage-extensions) · [Hook protocol](https://geminicli.com/docs/hooks/reference/)

## Cursor Agent Chat

In Cursor’s **Customize → Plugins** marketplace view, choose **Add Marketplace → Import from GitHub** and enter:

```text
JS12540/promptveil
```

Install **PromptVeil** from the imported marketplace, enable **Include Third-Party Plugins, Skills, and Other Configs** in Cursor if plugin hooks are disabled, then reload Cursor and verify `beforeSubmitPrompt` in local Agent Chat. The plugin manifest explicitly points to `hooks/hooks.json`. The hook checks prompt text and image paths Cursor exposes. Remove the plugin from **Customize**. Cursor organization settings may restrict importing repositories or running plugin hooks. [Cursor marketplace import](https://docs.grok.com/build/agents-window/plugins#add-a-team-marketplace) · [Cursor hook contract](https://docs.grok.com/build/agents-window/hooks#beforesubmitprompt)

## Google Antigravity

Install the root-level plugin from its public GitHub repository:

```sh
agy plugin install https://github.com/JS12540/promptveil
agy plugin list
```

In the Antigravity CLI, you can also run `/plugin install https://github.com/JS12540/promptveil`. Verify the enabled `PreInvocation` hook and test it with synthetic text. Remove it with `agy plugin uninstall promptveil`. [Antigravity GitHub and plugin installation](https://antigravity.google/docs/cli/plugins/) · [PreInvocation protocol](https://antigravity.google/docs/hooks/#preinvocation)

## Grok Build Terminal UI

Grok Build’s terminal UI reads Claude Code marketplace packages. Register PromptVeil’s public repository in Grok Build’s Marketplace manager, install **PromptVeil**, and verify the `UserPromptSubmit` hook in `/hooks`. In the Agents Window, import `JS12540/promptveil` under **Dashboard → Plugins & MCPs → New marketplace → Import from a repository**, then install the plugin in **Customize**. The TUI plugin hook checks submitted text. [Grok Build marketplace and Claude compatibility](https://docs.grok.com/build/features/skills-plugins-marketplaces)

## Other hook-capable agents

Native prompt hooks differ in what their responses can do. Codex, Claude Code, and Cursor prompt-submit hooks do not provide a way to replace the submitted text; their native guard can block a flagged prompt but cannot silently redact and continue. Gemini CLI can add context to a prompt, but that does not replace the original either. Do not append a redacted copy as extra context and then allow a flagged original through. For redact-and-continue, an agent must route model-bound requests through an interception point that can rewrite the request before forwarding. The optional [Codex relay](#optional-codex-relay) supports the OpenAI Responses API and selected text and inline PNG/JPEG inputs. Other clients and protocols need their own verified adapters; consult the [compatibility matrix](compatibility.md) and each host’s current hook documentation.

## Terminal CLI

The CLI is useful even without a supported agent hook. It reads text explicitly supplied on stdin or from a file and reports or masks supported findings locally:

```sh
printf '%s\n' 'Draft a reply for customer ID 48372651 and maya.patel@example.com.' | promptveil protect
promptveil scan --file ./prompt.txt --json
```

On Windows PowerShell, use a quoted string piped to `promptveil protect`. For image files, `promptveil protect-image --file ./input.jpg --out ./protected.png` writes a reviewed PNG before you attach it. CLI scanning is explicit; it does not silently intercept arbitrary terminal commands. See the [command-line reference](cli.md).

## Install a native guard

For Claude Code, Codex, Cursor, or Gemini CLI, the native installer can add a hook to your user configuration while preserving existing hooks. It works on Windows, macOS, and Linux. Preview before applying:

```sh
promptveil install claude-code
promptveil install claude-code --apply
promptveil doctor claude-code
```

| Agent | Name | Where to verify |
| --- | --- | --- |
| Claude Code | `claude-code` | Restart; review `UserPromptSubmit` under `/hooks`. |
| Codex | `codex` | Restart; review and trust the PromptVeil entry under `/hooks`. |
| Cursor Agent Chat | `cursor` | Check the local Agent Chat configuration and run a synthetic prompt. |
| Gemini CLI | `gemini` | Restart; verify the `BeforeAgent` hook with a synthetic prompt. |

## Verify and remove

Send an ordinary synthetic prompt first, then try the fictional [customer-support example](quick-start.md#scan-your-first-prompt). The guard should stop the flagged submission. Protect the prompt with the CLI and submit the protected text. Hook execution, trust, and failure behavior depend on the host, so verify in the agent session you plan to use.

For read-result coverage, inspect the installed host’s tool-result hook and use a synthetic service tree containing source, deployment, and configuration files. Ask the agent to trace API and worker configuration, report paths and sensitive setting names, make no edits, and never repeat credential values. Confirm that the host either returns masked content or withholds the flagged result. Do not use a real `.env`, production repository, or personal data for this smoke test.

Remove a directly configured guard with `promptveil uninstall claude-code --apply`, substituting the agent name you installed. Remove a marketplace plugin with the host’s uninstall command above. Update the CLI with `npm install -g https://github.com/JS12540/promptveil/releases/download/v1.3.9/promptveil-1.3.9.tgz` after a newer release is published.

## Optional Codex relay

The relay handles supported text and inline PNG/JPEG requests through a dedicated local provider configuration. Supported sensitive text is redacted locally, then the protected request continues upstream. Attach an image normally in the routed Codex session, or use `codex exec --image ./fixture.png`. The relay scans and re-encodes supported images automatically before forwarding. A possible identity document blocks the whole request, including when the photo came from a tool result. Native prompt hooks still block flagged prompt text because they cannot rewrite it. The relay requires an OpenAI API key and uses API billing, separately from a ChatGPT subscription. See the [relay installation and verification steps](install.md#codex-relay) and the [privacy boundary](threat-model.md).

## Grok Bot

Scan text or images in the [local browser composer](image-guide.md), or run text through `promptveil protect --strict`. Review the result, then share the protected text or PNG in Grok Bot. Grok Bot’s enterprise inference hooks require a public HTTPS receiver, which is outside PromptVeil’s local processing model. [Grok Bot inference hook requirements](https://docs.grok.com/grok-bot/inference-hooks#endpoint-requirements)
