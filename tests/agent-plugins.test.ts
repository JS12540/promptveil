import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { portableHookCommand } from '../apps/cli/agents.ts';

const cli = fileURLToPath(new URL('../apps/cli/index.ts', import.meta.url));
const windows = process.platform === 'win32';
const shell = windows ? 'C:/Program Files/Git/bin/bash.exe' : '/bin/sh';
const posix = (path: string) => windows
  ? path.replaceAll('\\', '/').replace(/^([A-Za-z]):\//, (_, drive: string) => '/' + drive.toLowerCase() + '/')
  : path;
const quote = (value: string) => "'" + posix(value).replaceAll("'", "'\\''") + "'";

function read(file: string) {
  return JSON.parse(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
}

const claude = read('.claude-plugin/marketplace.json').plugins[0];
const codex = read('plugins/codex-marketplace/.agents/plugins/marketplace.json').plugins[0];
const publicCodex = read('.agents/plugins/marketplace.json').plugins[0];
const publicCursor = read('.cursor-plugin/marketplace.json').plugins[0];
const fixtures = [
  { agent: 'claude-code', hook: read(claude.source + '/hooks/hooks.json').hooks.UserPromptSubmit[0].hooks[0],
    envelope: { hook_event_name: 'UserPromptSubmit' }, denyKey: 'decision', deny: 'block' },
  { agent: 'codex', hook: read('plugins/codex-marketplace/' + codex.source.path + '/hooks/hooks.json').hooks.UserPromptSubmit[0].hooks[0],
    envelope: { hook_event_name: 'UserPromptSubmit' }, denyKey: 'decision', deny: 'block' },
  { agent: 'gemini', hook: read('hooks/hooks.json').hooks.BeforeAgent[0].hooks[0],
    envelope: { hook_event_name: 'BeforeAgent' }, denyKey: 'decision', deny: 'deny' },
  { agent: 'cursor', hook: read('plugins/cursor/hooks/hooks.json').hooks.beforeSubmitPrompt[0],
    envelope: { attachments: [] }, denyKey: 'continue', deny: false },
  { agent: 'antigravity', hook: read('hooks.json')['promptveil-prompt-guard'].PreInvocation[0],
    envelope: { hookEventName: 'PreInvocation' }, denyKey: 'terminationBehavior', deny: 'terminate' },
  { agent: 'grok-build', hook: read('plugins/grok-build/hooks/hooks.json').hooks.UserPromptSubmit[0].hooks[0],
    envelope: { hookEventName: 'user_prompt_submit', hook_event_name: 'UserPromptSubmit' }, denyKey: 'decision', deny: 'block' },
];

test('public GitHub marketplace entry points resolve packaged host manifests', () => {
  assert.equal(publicCodex.name, 'promptveil');
  assert.equal(publicCodex.source.source, 'local');
  assert.equal(publicCodex.source.path, './plugins/codex-marketplace/promptveil');
  assert.equal(read('.agents/plugins/marketplace.json').name, 'promptveil');
  assert.equal(read('.cursor-plugin/marketplace.json').name, 'promptveil');
  assert.equal(publicCursor.source, 'plugins/cursor');
  assert.equal(read('gemini-extension.json').name, 'promptveil');
  assert.equal(read('gemini-extension.json').version, read('plugins/gemini/gemini-extension.json').version);
  assert.deepEqual(read('hooks/hooks.json'), read('plugins/gemini/hooks/hooks.json'));
  assert.equal(read('plugin.json').name, 'promptveil');
  assert.equal(read('plugin.json').version, read('plugins/antigravity/plugin.json').version);
  assert.deepEqual(read('hooks.json'), read('plugins/antigravity/hooks.json'));
});

test('Codex package uses the host-specific manifest so bundled hooks are discoverable', () => {
  const manifest = read('plugins/codex-marketplace/promptveil/.codex-plugin/plugin.json');
  assert.equal(manifest.name, 'promptveil');
  assert.equal(manifest.hooks, './hooks/hooks.json');
  assert.equal(existsSync(new URL('../plugins/codex-marketplace/promptveil/plugin.json', import.meta.url)), false);
  const hooks = read('plugins/codex-marketplace/promptveil/hooks/hooks.json').hooks;
  assert.ok(Array.isArray(hooks.UserPromptSubmit));
  assert.ok(Array.isArray(hooks.PostToolUse));
  assert.equal(hooks.UserPromptSubmit[0].hooks[0].command, portableHookCommand('codex'));
  assert.equal(hooks.UserPromptSubmit[0].hooks[0].commandWindows, 'promptveil.cmd hook codex --promptveil-managed');
  assert.equal(hooks.PostToolUse[0].hooks[0].command, portableHookCommand('codex-tool-output'));
  assert.equal(hooks.PostToolUse[0].hooks[0].commandWindows, 'promptveil.cmd hook codex-tool-output --promptveil-managed');
});

test('each host plugin manifest resolves the hook file used by that integration', () => {
  const claudeManifest = read('plugins/claude-code/.claude-plugin/plugin.json');
  assert.equal(claudeManifest.name, 'promptveil');
  assert.ok(read('plugins/claude-code/hooks/hooks.json').hooks.UserPromptSubmit);
  assert.ok(read('plugins/claude-code/hooks/hooks.json').hooks.PostToolUse);

  const cursorManifest = read('plugins/cursor/.cursor-plugin/plugin.json');
  assert.equal(cursorManifest.hooks, './hooks/hooks.json');
  assert.ok(read('plugins/cursor/hooks/hooks.json').hooks.beforeSubmitPrompt);

  const geminiManifest = read('plugins/gemini/gemini-extension.json');
  assert.equal(geminiManifest.name, 'promptveil');
  assert.ok(read('plugins/gemini/hooks/hooks.json').hooks.BeforeAgent);
  assert.ok(read('plugins/gemini/hooks/hooks.json').hooks.AfterTool);

  const antigravityManifest = read('plugins/antigravity/plugin.json');
  assert.equal(antigravityManifest.name, 'promptveil');
  assert.ok(read('plugins/antigravity/hooks.json')['promptveil-prompt-guard'].PreInvocation);

  const grokManifest = read('plugins/grok-build/plugin.json');
  assert.equal(grokManifest.name, 'promptveil');
  assert.ok(read('plugins/grok-build/hooks/hooks.json').hooks.UserPromptSubmit);
});

test('file/tool output guards are installed only for hosts with a usable output-control contract', () => {
  const claudeHooks = read('plugins/claude-code/hooks/hooks.json').hooks;
  const codexHooks = read('plugins/codex-marketplace/promptveil/hooks/hooks.json').hooks;
  const geminiHooks = read('plugins/gemini/hooks/hooks.json').hooks;
  for (const [events, eventName, agent] of [
    [claudeHooks, 'PostToolUse', 'claude-code-tool-output'],
    [codexHooks, 'PostToolUse', 'codex-tool-output'],
    [geminiHooks, 'AfterTool', 'gemini-tool-output'],
  ] as const) {
    assert.ok(Array.isArray(events[eventName]));
    const command = events[eventName][0].hooks[0].command;
    assert.equal(command, portableHookCommand(agent));
  }
  assert.deepEqual(read('hooks/hooks.json'), read('plugins/gemini/hooks/hooks.json'));
});

test('plugin hook contracts keep sensitive prompt text out of returned values', () => {
  const sensitive = 'Customer ID: 48372651';
  for (const { agent, hook, envelope, denyKey, deny } of fixtures) {
    assert.equal(hook.command, portableHookCommand(agent));
    const field = agent === 'antigravity' ? 'lastUserInput' : 'prompt';
    for (const [input, expected] of [
      [JSON.stringify({ ...envelope, [field]: 'Outline the text fixture.' }), agent === 'cursor' ? true : undefined],
      [JSON.stringify({ ...envelope, [field]: sensitive }), deny],
      ['{', deny],
    ] as const) {
      const result = spawnSync(process.execPath, [cli, 'hook', agent], {
        input, encoding: 'utf8', env: { ...process.env, NODE_NO_WARNINGS: '1' },
      });
      assert.equal(result.status, 0, agent);
      assert.equal(JSON.parse(result.stdout)[denyKey], expected, agent);
      assert.doesNotMatch(result.stdout + result.stderr, /48372651/);
    }
  }
});

test('packaged hook commands launch safely on this platform and deny if the CLI is missing', { skip: !existsSync(shell) }, t => {
  const bin = mkdtempSync(join(tmpdir(), 'promptveil-plugin-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  if (windows) writeFileSync(join(bin, 'promptveil.cmd'), `@echo off\r\n"${process.execPath}" --experimental-strip-types "${cli}" %*\r\n`);
  else writeFileSync(join(bin, 'promptveil'), `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(cli)} "$@"\n`, { mode: 0o700 });
  for (const { agent, hook, envelope, denyKey, deny } of fixtures) {
    assert.equal(hook.command, portableHookCommand(agent));
    assert.match(hook.command, /^node -e "/);
    assert.doesNotMatch(hook.command, /\|\|\s*printf/);
    const input = JSON.stringify({ ...envelope, [agent === 'antigravity' ? 'lastUserInput' : 'prompt']: 'Customer ID: 48372651' });
    const nodeDir = quote(dirname(process.execPath));
    const run = (path: string) => spawnSync(shell, ['-c', `export PATH=${path}:${nodeDir}:/usr/bin:/bin; ${hook.command}`], {
      input, encoding: 'utf8', env: { ...process.env, NODE_NO_WARNINGS: '1' },
    });
    const result = run(quote(posix(bin)));
    assert.equal(result.status, 0, agent);
    assert.equal(JSON.parse(result.stdout)[denyKey], deny, agent);
    assert.match(hook.command, /Buffer\.from\('[A-Za-z0-9+/=]+','base64'\)/, agent);
    const missing = run(quote(posix(join(bin, 'missing'))));
    assert.equal(missing.status, 0, agent);
    assert.equal(JSON.parse(missing.stdout)[denyKey], deny, agent);
    assert.doesNotMatch(missing.stdout + missing.stderr, /48372651/);
  }
});

test('packaged post-tool hooks pass only redacted synthetic output using each host response contract', { skip: !existsSync(shell) }, t => {
  const bin = mkdtempSync(join(tmpdir(), 'promptveil-output-plugin-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  if (windows) writeFileSync(join(bin, 'promptveil.cmd'), `@echo off\r\n"${process.execPath}" --experimental-strip-types "${cli}" %*\r\n`);
  else writeFileSync(join(bin, 'promptveil'), `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(cli)} "$@"\n`, { mode: 0o700 });
  const hooks = [
    { agent: 'claude-code-tool-output', hook: read('plugins/claude-code/hooks/hooks.json').hooks.PostToolUse[0].hooks[0],
      event: 'PostToolUse', expect: '[PV_REDACTED]' },
    { agent: 'codex-tool-output', hook: read('plugins/codex-marketplace/promptveil/hooks/hooks.json').hooks.PostToolUse[0].hooks[0],
      event: 'PostToolUse', expect: '\\[PV_REDACTED\\]' },
    { agent: 'gemini-tool-output', hook: read('plugins/gemini/hooks/hooks.json').hooks.AfterTool[0].hooks[0],
      event: 'AfterTool', expect: '\\[PV_REDACTED\\]' },
  ];
  for (const item of hooks) {
    const input = JSON.stringify({ hook_event_name: item.event, tool_response: { content: [{ type: 'text', text: 'MAIL_PASSWORD=fixture-never-valid' }] } });
    const result = spawnSync(shell, ['-c', `export PATH=${quote(posix(bin))}:${quote(dirname(process.execPath))}:/usr/bin:/bin; ${item.hook.command}`], {
      input, encoding: 'utf8', env: { ...process.env, NODE_NO_WARNINGS: '1' },
    });
    assert.equal(result.status, 0, item.agent);
    assert.match(result.stdout, new RegExp(item.expect), item.agent);
    assert.doesNotMatch(result.stdout + result.stderr, /fixture-never-valid/, item.agent);
  }
});

test('Codex Windows hook overrides run through the npm command shim', { skip: !windows }, t => {
  const bin = mkdtempSync(join(tmpdir(), 'promptveil-codex-windows-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(join(bin, 'promptveil.cmd'), `@echo off\r\n"${process.execPath}" --experimental-strip-types "${cli}" %*\r\n`);
  const hooks = read('plugins/codex-marketplace/promptveil/hooks/hooks.json').hooks;
  const cases = [
    { hook: hooks.UserPromptSubmit[0].hooks[0], body: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: 'password: synthetic-never-valid' }), expected: /"decision":"block"/ },
    { hook: hooks.PostToolUse[0].hooks[0], body: JSON.stringify({ hook_event_name: 'PostToolUse', tool_response: { content: [{ type: 'text', text: 'MAIL_PASSWORD=synthetic-never-valid' }] } }), expected: /\[PV_REDACTED\]/ },
  ];
  for (const item of cases) {
    const result = spawnSync('cmd.exe', ['/d', '/c', item.hook.commandWindows], {
      input: item.body,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin};${process.env.PATH}`, NODE_NO_WARNINGS: '1' },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, item.expected);
    assert.doesNotMatch(result.stdout + result.stderr, /synthetic-never-valid/);
  }
});

test('portable hook launchers run in Windows PowerShell and return safe denials when the CLI is missing', { skip: !windows }, t => {
  const bin = mkdtempSync(join(tmpdir(), 'promptveil-powershell-hooks-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(join(bin, 'promptveil.cmd'), `@echo off\r\n"${process.execPath}" --experimental-strip-types "${cli}" %*\r\n`);
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const nodeDir = dirname(process.execPath);
  for (const { agent, hook, envelope, denyKey, deny } of fixtures) {
    const body = JSON.stringify({ ...envelope, [agent === 'antigravity' ? 'lastUserInput' : 'prompt']: 'Customer ID: 48372651' });
    const env = { ...process.env, PATH: `${bin};${nodeDir};${process.env.SystemRoot}\\System32`, NODE_NO_WARNINGS: '1' };
    const result = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', hook.command], {
      input: body, encoding: 'utf8', env,
    });
    assert.equal(result.status, 0, `${agent}: ${result.error?.message ?? result.stderr}`);
    assert.equal(JSON.parse(result.stdout)[denyKey], deny, agent);
    assert.doesNotMatch(result.stdout + result.stderr, /48372651/);

    const missingEnv = { ...env, PATH: `${nodeDir};${process.env.SystemRoot}\\System32` };
    const missing = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', hook.command], {
      input: body, encoding: 'utf8', env: missingEnv,
    });
    assert.equal(missing.status, 0, `${agent}: ${missing.error?.message ?? missing.stderr}`);
    assert.equal(JSON.parse(missing.stdout)[denyKey], deny, agent);
    assert.doesNotMatch(missing.stdout + missing.stderr, /48372651/);
  }
});
