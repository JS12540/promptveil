import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { renderRelayProfile } from '../../adapters/codex/index.ts';
const { createGateway } = await import(process.env.PROMPTVEIL_GATEWAY_MODULE ?? '../../apps/gateway/index.ts');

const codex = process.env.CODEX_BIN || 'codex';
const expectedVersion = '0.172.0';
const model = 'gpt-5.4';
const marker = '82469315';
const mockReply = 'PromptVeil synthetic relay verified.';
const token = randomBytes(32).toString('hex');
const temp = await mkdtemp(join(tmpdir(), 'promptveil-codex-'));
const appHome = join(temp, 'codex');
let requests = [];

const environment = {
  PATH: process.env.PATH,
  ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot, TEMP: tmpdir(), USERPROFILE: temp } : {}),
  HOME: temp,
  CODEX_HOME: appHome,
  XDG_CACHE_HOME: join(temp, 'cache'),
  XDG_CONFIG_HOME: join(temp, 'config'),
  XDG_DATA_HOME: join(temp, 'data'),
  TMPDIR: tmpdir(),
  NO_PROXY: '127.0.0.1,localhost',
  PROMPTVEIL_GATEWAY_TOKEN: token,
};

function run(args, input = '') {
  const child = spawn(codex, args, {
    cwd: temp,
    env: environment,
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 45_000,
    killSignal: 'SIGKILL',
  });
  const chunks = { stdout: '', stderr: '' };
  for (const stream of ['stdout', 'stderr']) {
    child[stream].setEncoding('utf8');
    child[stream].on('data', chunk => {
      if (chunks[stream].length < 60_000) chunks[stream] += chunk;
    });
  }
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  return once(child, 'close').then(([code, signal]) => ({ code, signal, ...chunks }));
}

function syntheticStream() {
  const item = {
    id: 'msg_promptveil_smoke',
    type: 'message',
    role: 'assistant',
    status: 'completed',
    content: [{ type: 'output_text', text: mockReply, annotations: [] }],
  };
  const response = { id: 'resp_promptveil_smoke', model, output: [item], end_turn: true };
  const events = [
    { type: 'response.created', response: { id: response.id, model } },
    { type: 'response.output_item.added', output_index: 0, item: { ...item, content: [], status: 'in_progress' } },
    { type: 'response.output_text.delta', output_index: 0, item_id: item.id, content_index: 0, delta: mockReply },
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response },
  ];
  return new Response(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
}

const gateway = createGateway({
  token,
  apiKey: 'synthetic-upstream-placeholder',
  async forward(url, init) {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(init.headers.authorization, 'Bearer synthetic-upstream-placeholder');
    requests.push(JSON.parse(init.body));
    return syntheticStream();
  },
});

try {
  await mkdir(appHome, { mode: 0o700 });
  const version = await run(['--version']);
  assert.equal(version.code, 0);
  assert.equal(version.stdout.trim(), `codex-cli ${expectedVersion}`);
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const port = gateway.address().port;
  await writeFile(join(appHome, 'config.toml'), `
model = "${model}"
model_reasoning_effort = "none"
check_for_update_on_startup = false
approval_policy = "never"

${renderRelayProfile(port)}stream_idle_timeout_ms = 15000

[analytics]
enabled = false

[feedback]
enabled = false
`, { mode: 0o600 });
  const report = join(temp, 'reply.txt');
  const options = ['exec', '--ephemeral', '--ignore-rules', '--skip-git-repo-check', '--sandbox', 'read-only', '--color', 'never'];
  const approved = await run([...options, '--output-last-message', report, '-'], `Customer ID: ${marker}. Invest â‚¹25,000. No tool calls are needed.`);
  assert.equal(approved.code, 0, approved.stderr);
  assert.equal((await readFile(report, 'utf8')).trim(), mockReply);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].store, false);
  const forwarded = JSON.stringify(requests[0]);
  assert.ok(forwarded.includes('[PV_CUSTOMER_ID_'));
  assert.ok(forwarded.includes('â‚¹25,000'));
  assert.ok(!forwarded.includes(marker), 'Synthetic identifier reached the mock upstream');

  requests = [];
  const protectedPrompt = await run([...options, '-'], 'password: synthetic-code-smoke-value');
  assert.equal(protectedPrompt.signal, null);
  assert.equal(protectedPrompt.code, 0, 'Codex did not continue with the locally redacted prompt');
  assert.equal(requests.length, 1);
  const protectedRequest = JSON.stringify(requests[0]);
  assert.match(protectedRequest, /\\[PV_REDACTED\\]/);
  assert.doesNotMatch(protectedRequest, /synthetic-never-valid/);
  const imagePath = fileURLToPath(new URL('../fixtures/agent-image.png', import.meta.url));
  const original = PNG.sync.read(await readFile(imagePath));
  const withImage = await run([...options, '--image', imagePath, '-'], 'Describe the synthetic screenshot. No tool calls are needed.');
  assert.equal(withImage.code, 0, 'Codex could not complete the synthetic image turn');
  assert.equal(requests.length, 2);
  const image = requests[1].input.flatMap(item => item.content ?? []).find(item => item.type === 'input_image');
  assert.ok(image?.image_url.startsWith('data:image/png;base64,'));
  const output = PNG.sync.read(Buffer.from(image.image_url.split(',')[1], 'base64'));
  assert.deepEqual([output.width, output.height], [original.width, original.height]);
  const blackAt = (x, y) => [...output.data.subarray((y * output.width + x) * 4, (y * output.width + x) * 4 + 4)];
  for (const point of [[300, 50], [260, 125]]) assert.deepEqual(blackAt(...point), [0, 0, 0, 255]);
  assert.deepEqual(output.data.subarray(output.width * 4 * 190), original.data.subarray(original.width * 4 * 190));

  const ignored = join(temp, 'blank.png');
  const blank = new PNG({ width: 200, height: 200 });
  blank.data.fill(255);
  await writeFile(ignored, PNG.sync.write(blank));
  requests = [];
  const blankTurn = await run([...options, '--image', ignored, '-'], 'Describe the synthetic screenshot.');
  assert.notEqual(blankTurn.code, 0, 'Image with no readable text must not be forwarded');
  assert.equal(requests.length, 0);
  const identityPath = fileURLToPath(new URL('../fixtures/identity-document.png', import.meta.url));
  const identity = await run([...options, '--image', identityPath, '-'], 'Describe the synthetic document.');
  assert.notEqual(identity.code, 0, 'A possible ID must be denied before reaching the provider');
  assert.match(identity.stderr + identity.stdout, /identity_document_blocked/);
  assert.equal(requests.length, 0);
  const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  const sendToolImage = image => fetch('http://127.0.0.1:' + port + '/v1/responses', {
    method: 'POST', headers,
    body: JSON.stringify({ model, input: [{ type: 'function_call_output', call_id: 'call_fixture', output: [image] }] }),
  });
  const tool = await sendToolImage({ type: 'input_image', image_url: 'data:image/png;base64,' + (await readFile(imagePath)).toString('base64') });
  assert.equal(tool.status, 200);
  await tool.text();
  assert.equal(requests.length, 1);
  const toolResult = requests[0].input[0];
  assert.equal(toolResult.call_id, 'call_fixture');
  assert.deepEqual(PNG.sync.read(Buffer.from(toolResult.output[0].image_url.split(',')[1], 'base64')).data, output.data);
  requests = [];
  const remote = await sendToolImage({ type: 'input_image', image_url: 'https://fixture.invalid/photo.png' });
  assert.equal(remote.status, 422);
  await remote.text();
  const opaque = await sendToolImage({ type: 'input_image', file_id: 'file_fixture' });
  assert.equal(opaque.status, 422);
  await opaque.text();
  assert.equal(requests.length, 0);
  const fileReference = await sendToolImage({ type: 'input_file', file_id: 'file_fixture' });
  assert.equal(fileReference.status, 422);
  await fileReference.text();
  assert.equal(requests.length, 0);
  const identityOutput = await sendToolImage({ type: 'input_image',
    image_url: 'data:image/png;base64,' + (await readFile(identityPath)).toString('base64') });
  assert.equal(identityOutput.status, 422);
  assert.equal((await identityOutput.json()).error.code, 'identity_document_blocked');
  assert.equal(requests.length, 0);
  console.log(`Codex CLI ${expectedVersion} mock relay verified (text and image masking, SSE, denial before forwarding).`);
} finally {
  gateway.closeAllConnections();
  if (gateway.listening) {
    gateway.close();
    await once(gateway, 'close');
  }
  await rm(temp, { recursive: true, force: true });
}
