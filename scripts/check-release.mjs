import assert from 'node:assert/strict';
import { chatOrigins } from '../apps/extension/providers.ts';
import { createHash } from 'node:crypto';
import { access, readFile, stat } from 'node:fs/promises';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const { version: extensionVersion } = JSON.parse(await readFile('apps/extension/package.json', 'utf8'));
const files = new Map([
  ['extension.zip', 'dist/extension.zip'],
  ['site.zip', 'dist/site.zip'],
  ['agent-plugins.zip', 'dist/agent-plugins.zip'],
  [`promptveil-${version}.tgz`, `dist/cli/promptveil-${version}.tgz`],
]);
const hashes = (await readFile('dist/SHA256SUMS', 'utf8')).trimEnd().split('\n');
assert.equal(hashes.length, files.size, 'Expected a checksum for every distribution asset.');
for (const entry of hashes) {
  const [expected, name] = entry.split('  ');
  assert.ok(files.has(name), `Unexpected or duplicate checksum entry: ${name}`);
  const buffer = await readFile(files.get(name));
  assert.equal(createHash('sha256').update(buffer).digest('hex'), expected, `Checksum mismatch: ${name}`);
  if (name === 'extension.zip') assert.ok(buffer.length <= 32_000_000, `Size budget exceeded: ${name}`);
  else if (name !== 'site.zip') assert.ok(buffer.length <= 12_000_000, `Size budget exceeded: ${name}`);
  files.delete(name);
  console.log(`${name}: ${buffer.length} bytes, checksum verified`);
}

const manifest = JSON.parse(await readFile('dist/extension/manifest.json', 'utf8'));
assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'offscreen', 'scripting', 'sidePanel']);
assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.version, extensionVersion);
const pluginRoot = 'dist/agent-plugins/';
for (const file of [
  'plugins/claude-code/.claude-plugin/plugin.json',
  'plugins/codex-marketplace/promptveil/.codex-plugin/plugin.json',
  'plugins/gemini/gemini-extension.json',
  'plugins/cursor/.cursor-plugin/plugin.json',
  'plugins/antigravity/plugin.json',
  'plugins/grok-build/plugin.json',
  'gemini-extension.json',
  'plugin.json',
]) {
  const manifest = JSON.parse(await readFile(pluginRoot + file, 'utf8'));
  assert.equal(manifest.name, 'promptveil');
  assert.equal(manifest.version, version);
}
await assert.rejects(access(pluginRoot + 'plugins/codex-marketplace/promptveil/plugin.json'),
  'Codex package must not contain a portable root plugin.json that shadows its hook manifest.');
assert.equal(JSON.parse(await readFile(pluginRoot + 'plugins/codex-marketplace/promptveil/.codex-plugin/plugin.json', 'utf8')).hooks,
  './hooks/hooks.json');
assert.equal(JSON.parse(await readFile(pluginRoot + 'plugins/cursor/.cursor-plugin/plugin.json', 'utf8')).hooks,
  './hooks/hooks.json');
for (const file of [
  '.claude-plugin/marketplace.json',
  '.agents/plugins/marketplace.json',
  '.cursor-plugin/marketplace.json',
  'plugins/codex-marketplace/.agents/plugins/marketplace.json',
]) {
  const catalog = JSON.parse(await readFile(pluginRoot + file, 'utf8'));
  assert.equal(catalog.plugins[0].name, 'promptveil');
}
assert.deepEqual(JSON.parse(await readFile(pluginRoot + 'hooks/hooks.json', 'utf8')),
  JSON.parse(await readFile(pluginRoot + 'plugins/gemini/hooks/hooks.json', 'utf8')));
assert.deepEqual(JSON.parse(await readFile(pluginRoot + 'hooks.json', 'utf8')),
  JSON.parse(await readFile(pluginRoot + 'plugins/antigravity/hooks.json', 'utf8')));
assert.ok(chatOrigins.every(origin => /^https:\/\/[a-z0-9.-]+$/.test(origin)));
assert.deepEqual(manifest.host_permissions, [...new Set(chatOrigins)].map(origin => origin + '/*'));
assert.equal(manifest.optional_host_permissions, undefined);
assert.equal(manifest.optional_permissions, undefined);
assert.equal(manifest.externally_connectable, undefined);
assert.equal(manifest.content_security_policy.extension_pages, "script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; connect-src 'self'");
for (const script of manifest.content_scripts) assert.deepEqual(script.matches, manifest.host_permissions);
assert.equal(manifest.content_scripts.length, 2);
const paste = manifest.content_scripts.find(script => script.js.includes('apps/extension/paste.js'));
assert.equal(paste?.run_at, 'document_start');
assert.equal(paste?.world, 'ISOLATED');
const picker = manifest.content_scripts.find(script => script.js.includes('apps/extension/file-picker.js'));
assert.equal(picker?.run_at, 'document_start');
assert.equal(picker?.world, 'MAIN');
assert.equal(manifest.web_accessible_resources, undefined);
assert.equal(manifest.action.default_popup, undefined);
for (const file of [manifest.side_panel.default_path, manifest.background.service_worker,
  'attachment-scan.html', 'apps/extension/attachment-scan.js', 'diagnostics.html', 'assets/diagnostics.css',
  'apps/extension/diagnostics-page.js', ...manifest.content_scripts.flatMap(script => script.js)]) {
  assert.ok((await stat(`dist/extension/${file}`)).isFile());
}

const web = JSON.parse(await readFile('dist/web/app/manifest.webmanifest', 'utf8'));
assert.equal(web.scope, './');
assert.equal(web.start_url, './');
assert.equal(web.display, 'standalone');
assert.equal(web.short_name, 'PromptVeil');
assert.ok(web.icons.some(icon => icon.purpose === 'maskable' && icon.sizes === '512x512'));
for (const { src } of web.icons) assert.ok((await stat(`dist/web/app/${src}`)).isFile());
assert.match(await readFile('dist/web/app/sw.js', 'utf8'), /promptveil-[a-f0-9]{16}/);
const webApp = await readFile('dist/web/app/index.html', 'utf8');
assert.match(webApp, /<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; connect-src 'self'; base-uri 'none'; form-action 'none'">/);
assert.doesNotMatch(webApp, /<script(?![^>]*\ssrc="\.\/apps\/web\/app\/index\.js")[^>]*>/i);
for (const name of ['LICENSE', 'NOTICE', 'README.md']) assert.ok((await stat(`dist/cli/package/${name}`)).isFile());

for (const file of [
  'apps/gateway/image-worker.js',
  'apps/cli/ocr/tesseract-core.wasm',
  'apps/cli/ocr/eng.traineddata.gz',
  'apps/cli/ocr/deva.traineddata.gz',
]) {
  assert.ok((await stat('dist/cli/package/' + file)).isFile());
}
for (const file of [
  'dist/extension/packages/ui/ocr/deva.traineddata.gz',
  'dist/extension/packages/ui/ocr/vision_bundle.mjs',
  'dist/extension/packages/ui/ocr/qr.js',
  'dist/extension/packages/ui/ocr/vision/blaze_face_short_range.tflite',
  'dist/extension/packages/ui/ocr/vision/wasm/vision_wasm_module_internal.wasm',
  'dist/web/app/packages/ui/ocr/deva.traineddata.gz',
  'dist/web/app/packages/ui/ocr/vision_bundle.mjs',
  'dist/web/app/packages/ui/ocr/qr.js',
  'dist/web/app/packages/ui/ocr/vision/blaze_face_short_range.tflite',
  'dist/web/app/packages/ui/ocr/vision/wasm/vision_wasm_module_internal.wasm',
]) assert.ok((await stat(file)).isFile(), `Missing bundled local image-scanning asset: ${file}`);
