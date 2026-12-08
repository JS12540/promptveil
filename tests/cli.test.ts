import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { guard, guardToolOutput, nativeHookCommand } from '../apps/cli/agents.ts';

test('output-capable agent confusion matrices have no false positives or false negatives', t => {
  const agents = [
    { label: 'Codex', name: 'codex', event: 'PostToolUse' },
    { label: 'Claude Code', name: 'claude-code', event: 'PostToolUse' },
    { label: 'Gemini CLI', name: 'gemini', event: 'AfterTool' },
  ] as const;
  const samples = [
    { label: 'labeled customer identifier', sensitive: true, value: '73918426', text: 'Customer ID: 73918426' },
    { label: 'email address', sensitive: true, value: 'alex@example.test', text: 'Contact email: alex@example.test' },
    { label: 'date of birth', sensitive: true, value: '1987-04-21', text: 'DOB: 1987-04-21' },
    { label: 'social security number', sensitive: true, value: '000-12-3456', text: 'SSN: 000-12-3456' },
    { label: 'dotenv credential', sensitive: true, value: 'synthetic-nonfunctional-value', text: 'MAIL_PASSWORD=synthetic-nonfunctional-value' },
    { label: 'JavaScript environment credential', sensitive: true, value: 'synthetic-nonfunctional-value', text: 'process.env.API_KEY = "synthetic-nonfunctional-value"' },
    { label: 'Go environment credential', sensitive: true, value: 'synthetic-nonfunctional-value', text: 'os.Setenv("MAIL_PASSWORD", "synthetic-nonfunctional-value")' },
    { label: 'nested JSON credential', sensitive: true, value: 'synthetic-nonfunctional-value', text: '{"config":{"MAIL_PASSWORD":"synthetic-nonfunctional-value"}}' },
    { label: 'Node runtime version', sensitive: false, text: 'Node.js v26.13.1' },
    { label: 'ordinary route count', sensitive: false, text: 'Routes: 8' },
    { label: 'boolean build diagnostic', sensitive: false, text: 'Production configured: false' },
    { label: 'Windows config path in build error', sensitive: false, text: 'Error: Could not resolve "C:\\dev\\sample\\frontend\\vite.config.js"' },
    { label: 'Linux stack path and line numbers', sensitive: false, text: 'at compile (/home/runner/work/sample/app.js:42:11)' },
    { label: 'macOS Python source path', sensitive: false, text: 'Traceback: File "/Users/runner/work/sample/app.py", line 28, in build' },
    { label: 'ordinary port environment setting', sensitive: false, text: 'PORT=8080' },
    { label: 'environment reference placeholder', sensitive: false, text: 'API_TOKEN=$API_TOKEN' },
    { label: 'ordinary currency and percentages', sensitive: false, text: 'Invest ₹25,000 at 2.5%; customer number is optional.' },
  ];
  const counts = { truePositive: 0, trueNegative: 0, falsePositive: 0, falseNegative: 0 };

  for (const agent of agents) {
    for (const sample of samples) {
      const response = guardToolOutput(agent.name, JSON.stringify({
        hook_event_name: agent.event,
        tool_response: { content: [{ type: 'text', text: sample.text }] },
      }));
      const output = JSON.stringify(response);
      const detected = Object.keys(response).length > 0;
      if (sample.sensitive && detected) {
        counts.truePositive++;
        assert.equal(output.includes(sample.value!), false, `${agent.label}: ${sample.label} value must not reach the model`);
        assert.match(output, /\[PV_REDACTED\]/, `${agent.label}: ${sample.label} must have a protected replacement`);
      } else if (!sample.sensitive && !detected) counts.trueNegative++;
      else if (sample.sensitive) counts.falseNegative++;
      else counts.falsePositive++;
    }
  }

  assert.deepEqual(counts, { truePositive: 24, trueNegative: 27, falsePositive: 0, falseNegative: 0 });
  t.diagnostic(`Across ${agents.length} agents: TP=${counts.truePositive}, TN=${counts.trueNegative}, FP=${counts.falsePositive}, FN=${counts.falseNegative}`);
});

test('preserves ordinary build and runtime diagnostics across tool-output hooks', () => {
  const output = [
    'Node.js v26.13.1',
    'Test database path is non-default: false',
    'Production configured: false',
    'Routes: 8',
    '0.28.1',
    '✘ [ERROR] Cannot read directory "../../../../..": Access is denied.',
    '✘ [ERROR] Could not resolve "C:\\dev\\sample\\frontend\\vite.config.js"',
    '    at failureErrorWithLog (/home/runner/work/sample/frontend/node_modules/esbuild/lib/main.js:1752:15)',
    'Traceback: File "/Users/runner/work/sample/service/app.py", line 28, in build',
    '2026/12/07 18:45:00 server listening on :8080',
    'System.InvalidOperationException at C:\\agent\\work\\sample\\Program.cs:line 42',
  ].join('\n');

  assert.deepEqual(guardToolOutput('codex', JSON.stringify({
    hook_event_name: 'PostToolUse', tool_response: { content: [{ type: 'text', text: output }] },
  })), {});
  assert.deepEqual(guardToolOutput('claude-code', JSON.stringify({
    hook_event_name: 'PostToolUse', tool_response: { content: [{ type: 'text', text: output }] },
  })), {});
  assert.deepEqual(guardToolOutput('gemini', JSON.stringify({
    hook_event_name: 'AfterTool', tool_response: { llmContent: output },
  })), {});
});

const cli = fileURLToPath(new URL('../apps/cli/index.ts', import.meta.url));
function run(args: string[], input = '', env = process.env) {
  return spawnSync(process.execPath, ['--experimental-strip-types', cli, ...args], {
    input,
    env: { ...env, NODE_NO_WARNINGS: '1' },
    encoding: 'utf8',
  });
}

test('protect writes only approved text and fails closed on private or unsupported input', () => {
  const allowed = run(['protect'], 'Invest ₹25,000.');
  assert.equal(allowed.status, 0);
  assert.equal(allowed.stdout, 'Invest ₹25,000.');
  assert.equal(allowed.stderr, '');
  const blocked = run(['protect'], 'Password: never-valid-fixture');
  assert.equal(blocked.status, 2);
  assert.equal(blocked.stdout, '');
  assert.doesNotMatch(blocked.stderr, /never-valid-fixture/);
  const errored = run(['protect'], 'a'.repeat(65_537));
  assert.equal(errored.status, 3);
  assert.equal(errored.stdout, '');
  const redacted = run(['protect', '--redact'], 'Password: "synthetic phrase"');
  assert.equal(redacted.status, 0);
  assert.equal(redacted.stdout, 'Password: [PV_REDACTED]');
  const dotenv = run(['protect', '--dotenv'], 'CUSTOM_SETTING=fixture-value\n');
  assert.equal(dotenv.status, 0);
  assert.equal(dotenv.stdout, 'CUSTOM_SETTING=[PV_REDACTED]\n');
  const config = run(['protect', '--config'], '{"profile":{"custom":"fixture-value","active":true}}');
  assert.equal(config.status, 0);
  assert.deepEqual(JSON.parse(config.stdout), { profile: { custom: '[PV_REDACTED]', active: '[PV_REDACTED]' } });
});

test('scan --file returns only value-free findings', t => {
  const temp = mkdtempSync(join(tmpdir(), 'promptveil-scan-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const input = join(temp, 'fixture.txt');
  writeFileSync(input, 'Customer ID: 73918426');
  const result = run(['scan', '--file', input, '--json']);
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).findings[0].type, 'customer_id');
  assert.doesNotMatch(result.stdout, /73918426/);
});

test('both adapters block protected prompts without returning detected values', () => {
  const prompt = 'Customer ID: 73918426';
  for (const agent of ['claude-code', 'codex']) {
    assert.deepEqual(guard(agent, JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: 'Invest ₹25,000.' })), {});
    const result = guard(agent, JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt }));
    assert.equal('decision' in result && result.decision, 'block');
    assert.doesNotMatch(JSON.stringify(result), /73918426/);
    const invalid = guard(agent, '{');
    assert.equal('decision' in invalid && invalid.decision, 'block');
  }
});

test('post-tool hooks replace sensitive results with redacted output and notify the user', () => {
  const secretOutput = { content: [{ type: 'text', text: 'MAIL_PASSWORD=fixture-never-valid\nCustomer ID: 73918426' }] };
  const clean = JSON.stringify({ hook_event_name: 'PostToolUse', tool_response: { content: [{ type: 'text', text: 'ordinary source code' }] } });
  assert.deepEqual(guardToolOutput('codex', clean), {});
  assert.deepEqual(guardToolOutput('claude-code', clean), {});
  assert.deepEqual(guardToolOutput('gemini', JSON.stringify({ hook_event_name: 'AfterTool', tool_response: { llmContent: 'ordinary source code' } })), {});

  const codex = guardToolOutput('codex', JSON.stringify({ hook_event_name: 'PostToolUse', tool_response: secretOutput }));
  assert.equal('decision' in codex && codex.decision, 'block');
  assert.match(JSON.stringify(codex), /\[PV_REDACTED\]/);
  assert.match(JSON.stringify(codex), /systemMessage/);
  assert.doesNotMatch(JSON.stringify(codex), /fixture-never-valid|73918426/);

  const claude = guardToolOutput('claude-code', JSON.stringify({ hook_event_name: 'PostToolUse', tool_response: secretOutput }));
  const claudeText = JSON.stringify(claude);
  assert.match(claudeText, /\[PV_REDACTED\]/);
  assert.match(claudeText, /systemMessage/);
  assert.doesNotMatch(claudeText, /fixture-never-valid|73918426/);

  const gemini = guardToolOutput('gemini', JSON.stringify({ hook_event_name: 'AfterTool', tool_response: { llmContent: 'Customer ID: 73918426' } }));
  assert.equal('decision' in gemini && gemini.decision, 'deny');
  assert.match(JSON.stringify(gemini), /\[PV_REDACTED\]/);
  assert.match(JSON.stringify(gemini), /systemMessage/);
  assert.doesNotMatch(JSON.stringify(gemini), /73918426/);
});

test('post-tool output redacts nested credential objects and withholds content it cannot safely transform', () => {
  const nested = guardToolOutput('codex', JSON.stringify({ hook_event_name: 'PostToolUse', tool_response: {
    config: { credentials: { MAIL_PASSWORD: { current: 'fixture-never-valid' } } },
  } }));
  assert.equal('decision' in nested && nested.decision, 'block');
  assert.match(JSON.stringify(nested), /\[PV_REDACTED\]/);
  assert.doesNotMatch(JSON.stringify(nested), /fixture-never-valid/);

  const image = guardToolOutput('codex', JSON.stringify({ hook_event_name: 'PostToolUse', tool_response: {
    content: [{ type: 'image', data: 'synthetic-image-payload' }],
  } }));
  assert.match(JSON.stringify(image), /could not safely redact/);
  assert.match(JSON.stringify(image), /systemMessage/);
  assert.doesNotMatch(JSON.stringify(image), /synthetic-image-payload/);
});

test('post-tool hooks withhold malformed and oversized results without echoing them', () => {
  const malformed = guardToolOutput('codex', '{');
  assert.equal('decision' in malformed && malformed.decision, 'block');
  const huge = guardToolOutput('codex', JSON.stringify({ hook_event_name: 'PostToolUse', tool_response: 'x'.repeat(65_537) }));
  assert.equal('decision' in huge && huge.decision, 'block');
});

test('native hook command uses one portable Node launcher on every platform', () => {
  for (const [agent, platform] of [['claude-code', 'linux'], ['gemini', 'darwin'], ['codex', 'win32']] as const) {
    assert.equal(nativeHookCommand(agent, platform), nativeHookCommand(agent));
    assert.match(nativeHookCommand(agent, platform), /^node -e "/);
  }
});

test('installer previews, applies idempotently, and preserves unrelated hooks on every OS', t => {
  const temp = mkdtempSync(join(tmpdir(), 'promptveil-agent-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const config = join(temp, 'hooks.json');
  mkdirSync(join(temp, 'existing'));
  const existing = { description: 'synthetic config', hooks: {
    UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'local-existing-hook' }] }],
    Stop: [{ hooks: [{ type: 'command', command: 'local-stop-hook' }] }],
  } };
  writeFileSync(config, JSON.stringify(existing));
  const env = { ...process.env, CODEX_HOME: temp };
  assert.equal(run(['install', 'codex'], '', env).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), existing);
  assert.equal(run(['install', 'codex', '--apply'], '', env).status, 0);
  assert.equal(run(['install', 'codex', '--apply'], '', env).status, 0);
  const afterInstall = JSON.parse(readFileSync(config, 'utf8'));
  assert.equal(afterInstall.hooks.UserPromptSubmit.length, 2);
  assert.deepEqual(afterInstall.hooks.UserPromptSubmit[0], existing.hooks.UserPromptSubmit[0]);
  assert.deepEqual(afterInstall.hooks.Stop, existing.hooks.Stop);
  assert.match(run(['doctor', 'codex'], '', env).stdout, /configured/i);
  assert.equal(run(['uninstall', 'codex', '--apply'], '', env).status, 0);
  assert.equal(run(['uninstall', 'codex', '--apply'], '', env).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), existing);
});

test('installer leaves malformed config untouched on every OS', t => {
  const temp = mkdtempSync(join(tmpdir(), 'promptveil-invalid-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const config = join(temp, 'hooks.json');
  writeFileSync(config, '{ invalid');
  const env = { ...process.env, CODEX_HOME: temp };
  assert.equal(run(['install', 'codex', '--apply'], '', env).status, 3);
  assert.equal(readFileSync(config, 'utf8'), '{ invalid');
});

test('Cursor hook returns the native allow and deny responses without exposing prompt values', () => {
  assert.deepEqual(guard('cursor', JSON.stringify({ prompt: 'Invest ₹25,000.', attachments: [] })), { continue: true });
  const result = run(['hook', 'cursor'], JSON.stringify({ prompt: 'Customer ID: 12345678.', attachments: [] }));
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).continue, false);
  assert.doesNotMatch(result.stdout, /12345678/);
  assert.match(JSON.stringify(guard('cursor', '{')), /"continue":false/);
});

test('Cursor installer preserves existing array hooks and removes only its own entry on every OS', t => {
  const home = mkdtempSync(join(tmpdir(), 'promptveil-cursor-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, '.cursor'));
  const config = join(home, '.cursor', 'hooks.json');
  const original = { version: 1, hooks: { beforeSubmitPrompt: [{ command: './other-hook' }], stop: [{ command: './stop-hook' }] } };
  writeFileSync(config, JSON.stringify(original));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  assert.match(run(['install', 'cursor'], '', env).stdout, /Preview.*beforeSubmitPrompt/);
  assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), original);
  assert.equal(run(['install', 'cursor', '--apply'], '', env).status, 0);
  assert.match(run(['install', 'cursor', '--apply'], '', env).stdout, /No change required/);
  const installed = JSON.parse(readFileSync(config, 'utf8'));
  assert.deepEqual(installed.hooks.beforeSubmitPrompt[0], original.hooks.beforeSubmitPrompt[0]);
  assert.equal(installed.hooks.beforeSubmitPrompt[1].failClosed, true);
  assert.equal(installed.hooks.beforeSubmitPrompt[1].command, nativeHookCommand('cursor'));
  assert.deepEqual(installed.hooks.stop, original.hooks.stop);
  assert.match(run(['doctor', 'cursor'], '', env).stdout, /configured/i);
  assert.equal(run(['uninstall', 'cursor', '--apply'], '', env).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), original);
});

test('every installed adapter denies labeled credentials and PII before prompt submission', () => {
  for (const [agent, hook_event_name] of [['claude-code', 'UserPromptSubmit'], ['codex', 'UserPromptSubmit'], ['cursor', 'beforeSubmitPrompt'], ['gemini', 'BeforeAgent']]) {
    const event = (prompt: string) => JSON.stringify({ hook_event_name, prompt });
    assert.deepEqual(guard(agent, event('Invest ₹25,000.')), agent === 'cursor' ? { continue: true } : {});
    for (const prompt of ['ACME_CLIENT_SECRET=fixture-never-valid', 'Patient name: Noor Example']) {
      const result = guard(agent, event(prompt));
      if (agent === 'cursor') assert.ok('continue' in result && result.continue === false);
      else assert.ok('decision' in result && result.decision === (agent === 'gemini' ? 'deny' : 'block'));
      assert.doesNotMatch(JSON.stringify(result), /fixture-never-valid|Noor Example/);
    }
  }
});

test('Gemini installer preserves settings and uses the platform CLI shim for BeforeAgent', t => {
  const home = mkdtempSync(join(tmpdir(), 'promptveil-gemini-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, '.gemini'));
  const config = join(home, '.gemini', 'settings.json');
  const original = { hooksConfig: { enabled: true }, hooks: { BeforeAgent: [{ hooks: [{ type: 'command', command: 'existing-hook' }] }] } };
  writeFileSync(config, JSON.stringify(original));
  const env = { ...process.env, GEMINI_CLI_HOME: home };
  assert.match(run(['install', 'gemini'], '', env).stdout, /Preview.*BeforeAgent/);
  assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), original);
  assert.equal(run(['install', 'gemini', '--apply'], '', env).status, 0);
  assert.match(run(['install', 'gemini', '--apply'], '', env).stdout, /No change required/);
  const installed = JSON.parse(readFileSync(config, 'utf8'));
  assert.deepEqual(installed.hooks.BeforeAgent[0], original.hooks.BeforeAgent[0]);
  const { command, timeout } = installed.hooks.BeforeAgent[1].hooks[0];
  assert.equal(timeout, 5000);
  assert.equal(command, nativeHookCommand('gemini'));
  assert.equal(run(['uninstall', 'gemini', '--apply'], '', env).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), original);
});
