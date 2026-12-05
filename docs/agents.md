# Coding-agent setup

PromptVeil 1.3.0 offers plugins and extensions that run the local prompt scanner through each host’s own hook system. You can also install a guard directly into the user configuration of Claude Code, Codex, Cursor, or Gemini CLI. Check the [compatibility matrix](compatibility.md) for verification status.

## Quick start

1. Install the [PromptVeil 1.3.0 CLI](cli.md#install-the-cli-package) and confirm `promptveil --help` works in the environment that launches your agent. Use macOS or Linux with a POSIX shell for these setups.
2. Start from the PromptVeil 1.3.0 checkout, or extract `agent-plugins.zip` from the matching release and open a terminal at the extracted root. From source, `npm run build` creates the CLI tarball and plugin archive after the [pinned dependencies are installed](install.md#build-from-source).
3. Pick one installation method for your agent. If you switch from a directly configured guard to a plugin, [remove the direct guard](#verify-and-remove-the-guard) first to avoid running two copies.
4. Restart or reload the agent and [verify the hook with synthetic data](#verify-and-remove-the-guard).

| Host | Install method | What the hook checks |
| --- | --- | --- |
| [Claude Code](#claude-code-marketplace) | Claude Code marketplace | Submitted prompt text |
| [Codex](#codex-local-marketplace) | Codex local marketplace | Submitted prompt text |
| [Gemini CLI](#gemini-cli-extension) | Gemini CLI extension | Submitted prompt text |
| [Cursor Agent Chat](#cursor-local-plugin) | Cursor local plugin | Submitted prompt text and exposed local image paths |
| [Google Antigravity](#antigravity-plugin) | Antigravity local plugin | User text supplied to the pre-invocation hook |
| [Grok Build](#grok-build-terminal-plugin) | Grok Build Terminal UI plugin | Submitted prompt text |
| [Grok Bot](#grok-bot) | Local CLI or browser composer | Text and images you explicitly scan before sharing |

## Claude Code marketplace

Use Claude Code **2.1.295 or later** for the hook’s failure-blocking setting. In Claude Code opened from the checkout or extracted archive root, run:

```text
/plugin marketplace add .
/plugin install promptveil@promptveil
```

Confirm the installation in the plugin panel. Start a new session and check `UserPromptSubmit` under `/hooks`. After the marketplace files are published to GitHub, `/plugin marketplace add JS12540/promptveil` can register the same catalog remotely. Remove the plugin with `/plugin uninstall promptveil@promptveil`. [Claude Code marketplace guide](https://code.claude.com/docs/en/plugins/create-marketplace) · [Hook failure behavior](https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails)

## Codex local marketplace

Run these commands from the checkout or extracted archive root:

```sh
codex plugin marketplace add ./plugins/codex-marketplace
codex plugin add promptveil@promptveil
```

You can also register the source with the first command and install PromptVeil from that source in the Codex desktop Plugins directory. Open a new Codex session, review the hook in `/hooks`, and trust the exact definition after checking its command. Remove the plugin with `codex plugin remove promptveil@promptveil`. [Codex plugin packaging](https://developers.openai.com/plugins/build/plugins) · [Hook trust](https://learn.chatgpt.com/docs/hooks#plugin-bundled-hooks)

## Gemini CLI extension

```sh
gemini extensions install ./plugins/gemini
gemini extensions list
```

Review the extension and its local hook command when Gemini CLI prompts. Restart the client and verify the `BeforeAgent` hook with the synthetic example below. Remove it with `gemini extensions uninstall promptveil`. [Gemini CLI extensions](https://geminicli.com/docs/extensions/reference/#hooks) · [BeforeAgent protocol](https://geminicli.com/docs/hooks/reference/#beforeagent)

## Cursor local plugin

1. Copy the `plugins/cursor` folder to `~/.cursor/plugins/local/promptveil`. Keep its hidden `.cursor-plugin` directory and `hooks` folder.
2. Reload Cursor. Confirm the plugin is enabled in **Customize**, and check that your Cursor and organization settings permit local plugin imports and plugin hooks.
3. Open local Agent Chat and verify the `beforeSubmitPrompt` hook with a synthetic prompt. Remove the local plugin folder to uninstall this copy, then reload Cursor.

If local plugin imports are unavailable, try the [direct native guard](#install-a-native-guard) where user hooks are permitted. [Cursor local plugin instructions](https://docs.grok.com/build/agents-window/plugins#test-plugins-locally) · [Cursor hook contract](https://docs.grok.com/build/agents-window/hooks#beforesubmitprompt)

## Antigravity plugin

```sh
agy plugin validate ./plugins/antigravity
agy plugin install ./plugins/antigravity
agy plugin list
```

In the Antigravity CLI session, you can also run `/plugin install <local-path>` with the path to `plugins/antigravity`. Check the enabled `PreInvocation` hook and verify it with synthetic text. Remove the plugin with `agy plugin uninstall promptveil`. [Antigravity local installation](https://antigravity.google/docs/marketplace/#inline-plugin-commands) · [PreInvocation protocol](https://antigravity.google/docs/hooks/#preinvocation)

## Grok Build Terminal plugin

```sh
grok plugin install ./plugins/grok-build --trust
grok plugin enable promptveil
grok plugin list
```

Review the plugin’s hook and command before using `--trust`. Open a fresh Terminal UI session, check `/hooks`, and verify `UserPromptSubmit` with synthetic text. Remove it with `grok plugin uninstall promptveil`. [Grok Build plugin commands](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/09-plugins.md) · [Terminal hook contract](https://docs.grok.com/build/features/hooks)

## Grok Bot

Scan text or images in the [local browser composer](image-guide.md), or run text through `promptveil protect --strict`. Review the result, then share the protected text or PNG in Grok Bot. Grok Bot’s enterprise inference hooks require a public HTTPS receiver, which is outside PromptVeil’s local processing model. [Grok Bot inference hook requirements](https://docs.grok.com/grok-bot/inference-hooks#endpoint-requirements)

## Install a native guard

[Install the CLI](cli.md#install-the-cli-package) first. Preview and inspect the proposed change before applying it. Use the agent name from the following table in each command.

| Agent | Name | Where to verify |
| --- | --- | --- |
| Claude Code | claude-code | Restart and review the UserPromptSubmit guard under /hooks. |
| Codex | codex | Restart and review and trust the PromptVeil entry under /hooks. |
| Cursor Agent Chat | cursor | Check the local Agent Chat configuration and run a synthetic prompt. |
| Gemini CLI | gemini | Restart and verify the BeforeAgent hook with a synthetic prompt. |

```sh
promptveil install claude-code
promptveil install claude-code --apply
promptveil doctor claude-code
```

## Verify and remove the guard

Send an ordinary synthetic prompt first, then use the fictional [customer-support example](quick-start.md#scan-your-first-prompt). The guard should stop the flagged submission. Run the prompt through the CLI and resubmit the protected text. Hook execution, trust, and failure behavior depend on the host. Verify the guard in the agent session you plan to use.

For a directly configured guard, run `promptveil uninstall claude-code --apply` with your actual agent name. For a plugin or extension, use its removal command above.

## Optional Codex relay

The relay handles supported text and inline PNG/JPEG requests through a dedicated local provider configuration. Attach an image normally in the routed Codex session, or use `codex exec --image ./fixture.png`. The relay scans and re-encodes supported images automatically before forwarding. A possible identity document blocks the whole request, including when the photo came from a tool result. Native prompt hooks still check prompt text. See the [relay installation and verification steps](install.md#codex-relay) and the [privacy boundary](threat-model.md).

The Cursor `beforeSubmitPrompt` integration scans local image paths provided in the `attachments` field and stops the prompt if it finds supported PII or cannot verify an image. For an existing managed hook, run `promptveil install cursor --apply` again to update its scan timeout. Image paths omitted by Cursor and later tool reads are outside this hook's coverage. [Cursor hook reference](https://cursor.com/docs/hooks#beforesubmitprompt)

## Other coding agents

A client that supports a configurable **OpenAI Responses API** endpoint can use the same automatic protection path if it sends inline PNG or JPEG data. Point that client at the loopback relay using base URL `http://127.0.0.1:8787/v1` and the relay token. The relay holds the upstream OpenAI API key separately. Verify the client and attachment flow with fictional data before relying on it.

The relay handles OpenAI Responses requests. Other endpoints and provider protocols need their own integration. Native hooks can only inspect the data each client exposes, and a client may send attachments outside its prompt hook. Use the protected image from the browser composer with any client that accepts PNG attachments.
