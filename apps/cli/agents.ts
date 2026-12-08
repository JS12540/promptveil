import { readFile, lstat, mkdir, writeFile, rename, unlink, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { claudeCode } from '../../adapters/claude-code/index.ts';
import { codex } from '../../adapters/codex/index.ts';
import { cursor } from '../../adapters/cursor/index.ts';
import { gemini } from '../../adapters/gemini/index.ts';
import { antigravity } from '../../adapters/antigravity/index.ts';
import { isCredentialField, protect, redact } from '../../packages/core/index.ts';
import { imageFormat } from '../../packages/core/image.ts';
import { maxInlineImageBytes, protectInlineImage } from './image-protection.ts';

const adapters = { 'claude-code': claudeCode, codex, cursor, gemini };

function agent(name: string): keyof typeof adapters {
  if (!Object.hasOwn(adapters, name)) throw new Error('Unsupported agent.');
  return name as keyof typeof adapters;
}

const eventNames = { 'claude-code': 'UserPromptSubmit', codex: 'UserPromptSubmit', cursor: 'beforeSubmitPrompt', gemini: 'BeforeAgent' };

function safeHookFailure(agentName: string) {
  if (agentName === 'cursor') return cursor.block('PromptVeil could not verify this prompt.');
  if (agentName === 'gemini' || agentName === 'gemini-tool-output') return gemini.block('PromptVeil could not verify this content, so it was withheld.');
  if (agentName === 'antigravity') return antigravity.block('PromptVeil could not verify this prompt.');
  if (agentName === 'claude-code-tool-output') {
    return { hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: 'PromptVeil could not verify this tool result, so it was withheld.' } };
  }
  return { decision: 'block', reason: 'PromptVeil could not verify this content, so it was withheld.' };
}

/**
 * Build one shell-neutral Node launcher for host hook command fields. Node is
 * required by the CLI itself; it locates npm's platform-specific shim, invokes
 * it with stdin unchanged, and emits only a value-free host denial if startup
 * or output validation fails. The command string contains no shell operators.
 */
export function portableHookCommand(agentName: string, managed = false) {
  const alias = agentName;
  const args = ['hook', agentName, ...(managed ? ['--promptveil-managed'] : [])];
  const failure = Buffer.from(JSON.stringify(safeHookFailure(alias))).toString('base64');
  const argsLiteral = `[${args.map(value => `'${value}'`).join(',')}]`;
  const script = `const c=require('node:child_process'),f=require('node:fs'),p=require('node:path'),w=process.platform==='win32';let b,r;for(const d of(process.env.PATH||'').split(p.delimiter)){const q=p.join(d,w?'promptveil.cmd':'promptveil');try{if(f.statSync(q).isFile()){b=q;break}}catch{}}try{if(b)r=c.spawnSync(b,${argsLiteral},{input:f.readFileSync(0),encoding:'utf8',shell:w,windowsHide:true})}catch{}let ok=false;if(r&&!r.error&&r.status===0){try{JSON.parse(r.stdout);ok=true}catch{}}process.stdout.write(ok?r.stdout:Buffer.from('${failure}','base64').toString())`;
  if (/[\r\n\0"$`]/.test(script)) throw new Error('Unsafe hook launcher command.');
  return `node -e "${script}"`;
}

export function nativeHookCommand(agentName: string, _platform = process.platform) {
  const name = agent(agentName);
  return portableHookCommand(name, true);
}

export function guard(agentName: string, body: string) {
  const name = agentName === 'antigravity' || agentName === 'grok-build' ? agentName : agent(agentName);
  const adapter = name === 'antigravity' ? antigravity : name === 'grok-build' ? codex : adapters[name];
  try {
    const event = JSON.parse(body);
    const prompt = name === 'antigravity' ? event?.lastUserInput : event?.prompt;
    if (typeof prompt !== 'string') throw new Error();
    if (name === 'antigravity') {
      if (event.hookEventName !== 'PreInvocation') throw new Error();
    } else if (name === 'grok-build') {
      if (event.hookEventName !== 'user_prompt_submit' || event.hook_event_name !== 'UserPromptSubmit') throw new Error();
    } else if (name !== 'cursor' && event.hook_event_name !== eventNames[name]) {
      throw new Error();
    }
    const result = protect(prompt);
    if (result.status === 'ok' && !result.findings.length) return name === 'cursor' ? cursor.allow : {};
  } catch {
    return adapter.block('PromptVeil could not verify this prompt.');
  }
  return adapter.block('PromptVeil flagged this prompt. Protect the input locally and resubmit.');
}

type ToolOutputResult = { flagged: boolean; failed: boolean; value: unknown };

/** Scan model-bound tool output without ever echoing the original sensitive value. */
function inspectToolOutput(value: unknown): ToolOutputResult {
  let size = 0;
  let flagged = false;
  let failed = false;
  const visit = (item: unknown, key = ''): unknown => {
    if (typeof item === 'string') {
      size += item.length;
      if (size > 65_536) { failed = true; return '[PromptVeil withheld unverified tool output]'; }
      const normalizedKey = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2');
      if (isCredentialField(normalizedKey)) {
        flagged = true;
        return '[PV_REDACTED]';
      }
      // Tool output is usually logs, source code, or command diagnostics, not a
      // configuration document. Broad config mode treats every `key: value`
      // line (for example `Routes: 8` or `Error: ...`) as sensitive. Standard
      // detection still catches labeled PII, credentials, tokens, and secret
      // values without masking ordinary diagnostic text.
      const result = redact(item);
      if (result.status !== 'ok') {
        failed = true;
        return '[PromptVeil withheld unverified tool output]';
      }
      if (result.findings.length) flagged = true;
      return result.sanitizedText;
    }
    if (Array.isArray(item)) return item.map(entry => visit(entry));
    if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>;
      const normalizedKey = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2');
      if (key && isCredentialField(normalizedKey)) {
        flagged = true;
        return '[PV_REDACTED]';
      }
      const type = typeof record.type === 'string' ? record.type.toLowerCase() : '';
      const mime = typeof record.mimeType === 'string' ? record.mimeType.toLowerCase() : '';
      if (type === 'image' || mime.startsWith('image/') || record.isImage === true) failed = true;
      return Object.fromEntries(Object.entries(record).map(([name, entry]) => [name, visit(entry, name)]));
    }
    return item;
  };
  const safe = visit(value);
  if (failed) {
    const withhold = (item: unknown): unknown => {
      if (typeof item === 'string') return '[PromptVeil withheld unverified tool output]';
      if (Array.isArray(item)) return item.map(withhold);
      if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([key, entry]) => [key, withhold(entry)]));
      return item;
    };
    return { flagged: true, failed: true, value: withhold(safe) };
  }
  return { flagged, failed: false, value: safe };
}

export function guardToolOutput(agentName: string, body: string) {
  const name = agentName;
  const notify = (systemMessage: string) => ({ systemMessage });
  const fail = (message: string) => name === 'claude-code'
    ? { ...notify(message), hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: message } }
    : name === 'gemini'
      ? { ...notify(message), decision: 'deny', reason: message }
      : { ...notify(message), decision: 'block', reason: message };
  try {
    const event = JSON.parse(body);
    const expected = name === 'gemini' ? 'AfterTool' : 'PostToolUse';
    if (event?.hook_event_name !== expected) throw new Error();
    const response = event.tool_response ?? event.tool_output;
    if (response === undefined) throw new Error();
    const inspected = inspectToolOutput(response);
    if (!inspected.flagged) return {};
    if (inspected.failed) {
      return fail('PromptVeil found content it could not safely redact. The original tool result was withheld; review or sanitize it locally before asking the agent to use it.');
    }
    const notice = 'PromptVeil detected sensitive content and redacted it before passing the protected result to the agent.';
    if (name === 'claude-code') {
      return { ...notify(notice), hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: inspected.value } };
    }
    // Gemini and Codex replace the model-visible tool result with hook feedback.
    // Carry the sanitized value in that feedback so the agent can keep working;
    // never pass through the original result after a finding.
    const protectedResult = typeof inspected.value === 'string' ? inspected.value : JSON.stringify(inspected.value);
    if (typeof protectedResult !== 'string' || protectedResult.length > 65_536) {
      return fail('PromptVeil redacted the tool result but could not safely fit the protected copy into this agent hook. The result was withheld.');
    }
    const replacement = `${notice}\n\nProtected tool result:\n${protectedResult}`;
    return name === 'gemini'
      ? { ...notify(notice), decision: 'deny', reason: replacement }
      : { ...notify(notice), decision: 'block', reason: replacement };
  } catch {
    return fail('PromptVeil could not verify the tool output, so it was withheld.');
  }
}

export async function guardCursorImages(body: string) {
  const result = guard('cursor', body);
  if (!('continue' in result) || !result.continue) return result;
  try {
    const { attachments } = JSON.parse(body);
    if (attachments === undefined) return cursor.allow;
    if (!Array.isArray(attachments)) throw new Error();
    const images = [];
    for (const attachment of attachments) {
      const path = attachment?.file_path;
      if (typeof path !== 'string' || !/\.(?:png|jpe?g|gif|webp|avif|heic|heif|bmp|tiff?|svg|ico)$/i.test(path)) continue;
      if (!isAbsolute(path) || /^[\\/]{2}/.test(path) || images.length >= 2) throw new Error();
      images.push(path);
    }
    const signal = AbortSignal.timeout(18_000);
    for (const path of images) {
      const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
      try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size < 1 || stat.size > maxInlineImageBytes) throw new Error();
        const bytes = Buffer.alloc(stat.size + 1);
        let offset = 0;
        while (offset < bytes.length) {
          const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
          if (!bytesRead) break;
          offset += bytesRead;
        }
        if (offset !== stat.size) throw new Error();
        const input = bytes.subarray(0, offset);
        const format = imageFormat(input);
        if (!format) throw new Error();
        await protectInlineImage(input, format, signal, true);
        const checked = await file.stat();
        if (checked.mtimeMs !== stat.mtimeMs || checked.size !== stat.size) throw new Error();
      } finally {
        await file.close();
      }
    }
    return cursor.allow;
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    if (code === 'identity_document_blocked') return cursor.block('PromptVeil blocked a possible identity document.');
    if (code === 'sensitive_image_blocked') return cursor.block('PromptVeil blocked an image containing sensitive information.');
    return cursor.block('PromptVeil could not verify an image attachment.');
  }
}

export async function configure(agentName: string, action: 'install' | 'uninstall' | 'doctor', apply: boolean) {
  const name = agent(agentName);
  const adapter = adapters[name];
  const configHome = name === 'codex' ? process.env.CODEX_HOME : name === 'claude-code' ? process.env.CLAUDE_CONFIG_DIR : undefined;
  const isCursor = name === 'cursor';
  const eventName = eventNames[name];
  const path = configHome
    ? join(configHome, name === 'codex' ? 'hooks.json' : 'settings.json')
    : join((name === 'gemini' && process.env.GEMINI_CLI_HOME) || homedir(), adapter.config);
  const command = nativeHookCommand(name);
  const owns = (hook: { command?: string }) => typeof hook.command === 'string' && hook.command.includes("'--promptveil-managed'");
  const handler = {
    type: 'command', command,
    ...(name === 'codex' ? { commandWindows: 'promptveil.cmd hook codex --promptveil-managed' } : {}),
    timeout: name === 'gemini' ? 5000 : isCursor ? 22 : 5,
  };
  let original: string | undefined;
  try {
    if (!(await lstat(path)).isFile()) throw new Error();
    original = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Cannot safely read agent config.');
  }
  const config = JSON.parse(original ?? '{}');
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Invalid agent config.');
  if (config.hooks !== undefined && (!config.hooks || typeof config.hooks !== 'object' || Array.isArray(config.hooks))) throw new Error('Invalid agent hooks.');
  if (isCursor && config.version !== undefined && config.version !== 1) throw new Error('Unsupported Cursor hook config version.');
  const entries = config.hooks?.[eventName] ?? [];
  const isHook = (hook: unknown) => hook && typeof hook === 'object' && !Array.isArray(hook);
  if (!Array.isArray(entries) || !entries.every(entry => isHook(entry) &&
    (isCursor || (Array.isArray(entry.hooks) && entry.hooks.every(isHook))))) throw new Error('Invalid prompt hooks.');
  const owned = (isCursor ? entries : entries.flatMap(group => group.hooks)).filter(owns);
  if (action === 'doctor') {
    if (name === 'gemini' && (config.hooksConfig?.enabled === false ||
      (Array.isArray(config.hooksConfig?.disabled) && config.hooksConfig.disabled.includes(command)))) {
      return 'Gemini CLI hook execution is disabled in user settings.';
    }
    return owned.some(hook => hook.command === command) ? 'Prompt guard configured. Verify agent trust and run the documented smoke test.' : 'Prompt guard missing or executable path changed.';
  }
  if ((action === 'uninstall' && owned.length === 0) || (action === 'install' && owned.length === 1 &&
    owned[0].command === command && (!isCursor || (owned[0].timeout === handler.timeout && owned[0].failClosed === true)))) return 'No change required.';
  if (!apply) return `Preview: ${action === 'install' ? 'add or update' : 'remove'} the PromptVeil ${eventName} hook. Existing hooks are preserved. Use --apply to write.`;
  const next = isCursor ? entries.filter(entry => !owns(entry)) : entries.flatMap(group => {
    const hooks = group.hooks.filter((hook: { command?: string }) => !owns(hook));
    return hooks.length || !group.hooks.length ? [{ ...group, hooks }] : [];
  });
  if (action === 'install') {
    if (isCursor) {
      config.version ??= 1;
      next.push({ ...handler, failClosed: true });
    } else {
      next.push({ hooks: [handler] });
    }
  }
  config.hooks = { ...config.hooks, [eventName]: next };
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const lock = resolve(`${path}.promptveil.lock`);
  const temporary = `${path}.promptveil-${crypto.randomUUID()}.tmp`;
  await writeFile(lock, '', { flag: 'wx', mode: 0o600 });
  try {
    const latest = await readFile(path, 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (latest !== original) throw new Error('Agent configuration changed. Retry the preview.');
    if (original !== undefined) await writeFile(`${temporary}.backup`, original, { flag: 'wx', mode: 0o600 });
    await writeFile(temporary, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await rename(temporary, path);
  } finally {
    await unlink(temporary).catch(() => {});
    await unlink(lock);
  }
  return 'Agent configuration updated.';
}
