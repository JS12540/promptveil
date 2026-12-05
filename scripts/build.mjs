import { cp, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chatOrigins } from '../apps/extension/providers.ts';
import { buildDocs } from './build-docs.mjs';
import { renderGuide } from './markdown.mjs';

const output = 'dist';
const web = join(output, 'web');
const extension = join(output, 'extension');
const cli = join(output, 'cli');
const webOnly = process.argv.includes('--web-only');
const { VERCEL_GIT_PROVIDER, VERCEL_GIT_REPO_OWNER, VERCEL_GIT_REPO_SLUG } = process.env;
const vercelRepository = VERCEL_GIT_PROVIDER === 'github' && VERCEL_GIT_REPO_OWNER && VERCEL_GIT_REPO_SLUG
  ? `${VERCEL_GIT_REPO_OWNER}/${VERCEL_GIT_REPO_SLUG}`
  : '';
const repository = process.env.GITHUB_REPOSITORY || vercelRepository;
if (repository && !/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error('Invalid GITHUB_REPOSITORY.');
const sourceLink = `https://github.com/${repository || 'JS12540/promptveil'}`;
const releaseLink = repository ? `${sourceLink}/releases/latest` : './docs/install/#laptop';
const html = (title, head, content) => `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>${head}</head><body>${content}</body></html>\n`;
const localCsp = '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; object-src \'none\'; connect-src \'none\'; base-uri \'none\'; form-action \'none\'">';

async function put(file, content) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

async function compile(destination, files) {
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    let stripped = stripTypeScriptTypes(source, { mode: 'strip' })
      .replace(/(from |new URL\(|import\()(['"])(\.[^'"\n]+)\.ts\2/g, '$1$2$3.js$2');
    if (file === 'packages/ui/ocr.ts' || file === 'apps/cli/image.ts') {
      stripped = stripped.replace("from 'tesseract-wasm'", "from './ocr/lib.js'");
    }
    if (file === 'packages/ui/visual.ts') {
      stripped = stripped.replace("from '@mediapipe/tasks-vision'", "from './ocr/vision_bundle.mjs'")
        .replace("from 'jsqr'", "from './ocr/qr.js'");
    }
    if (file === 'apps/cli/image.ts') {
      stripped = stripped.replace("from 'pngjs'", "from './vendor/pngjs/lib/png.js'")
        .replace("from 'jpeg-js'", "from './vendor/jpeg-js/index.js'")
        .replaceAll("new URL('../../packages/core/assets/", "new URL('./ocr/")
        .replace("new URL('./tesseract-core.wasm', import.meta.resolve('tesseract-wasm'))", "new URL('./ocr/tesseract-core.wasm', import.meta.url)");
    }
    const target = join(destination, file.replace(/\.ts$/, '.js'));
    await put(target, stripped);
  }
}

// Static content scripts run as classic scripts. Bundle this local, acyclic entry
// with its named imports so the clipboard handler can run synchronously.
async function buildPasteScript() {
  const order = ['packages/core/index.ts', 'apps/extension/providers.ts', 'apps/extension/send.ts', 'apps/extension/scan-pause.ts', 'apps/extension/guard-diagnostics.ts', 'apps/extension/launcher.ts', 'apps/extension/attachment.ts', 'apps/extension/paste.ts'];
  const parts = [];
  for (const file of order) {
    const source = stripTypeScriptTypes(await readFile(file, 'utf8'), { mode: 'strip' });
    const classic = source
      .replace(/^import \{[^}\r\n]+\} from '[^'\r\n]+';\r?$/gm, '')
      .replace(/^export (?=(?:const|function) )/gm, '');
    if (/^\s*(?:import|export)\s/m.test(classic)) throw new Error(`Unsupported module declaration in ${file}`);
    parts.push(classic);
  }
  await put(join(extension, 'apps/extension/paste.js'), '(() => {\n' + parts.join('\n') + '\n})();\n');
}

async function copyOcr(destination, browser = false) {
  await mkdir(destination, { recursive: true });
  const files = ['lib.js', 'tesseract-core.wasm', ...(browser ? ['tesseract-worker.js'] : [])];
  for (const file of files) await cp(join('node_modules/tesseract-wasm/dist', file), join(destination, file));
  await cp('packages/core/assets/eng.traineddata.gz', join(destination, 'eng.traineddata.gz'));
  await cp('packages/core/assets/deva.traineddata.gz', join(destination, 'deva.traineddata.gz'));
  await cp('node_modules/tesseract-wasm/LICENSE.md', join(destination, 'tesseract-wasm-LICENSE.md'));
  await cp('LICENSE', join(destination, 'Apache-2.0.txt'));
  await cp('docs/ocr-notices.txt', join(destination, 'NOTICE.txt'));
  await cp('packages/core/assets/leptonica-license.txt', join(destination, 'leptonica-license.txt'));
  if (browser) await copyVision(destination);
}

async function copyVision(destination) {
  const root = join('packages/ui/node_modules/@mediapipe/tasks-vision');
  await cp(join(root, 'vision_bundle.mjs'), join(destination, 'vision_bundle.mjs'));
  const wasm = join(destination, 'vision/wasm');
  await mkdir(wasm, { recursive: true });
  for (const file of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm',
    'vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) {
    await cp(join(root, 'wasm', file), join(wasm, file));
  }
  await cp('packages/ui/assets/blaze_face_short_range.tflite', join(destination, 'vision/blaze_face_short_range.tflite'));
  const qr = await readFile('packages/ui/node_modules/jsqr/dist/jsQR.js', 'utf8');
  await put(join(destination, 'qr.js'), qr + '\nexport default self.jsQR;\n');
  await cp(join(root, 'package.json'), join(destination, 'mediapipe-tasks-vision-package.json'));
  await cp('LICENSE', join(destination, 'mediapipe-tasks-vision-LICENSE'));
  await cp('packages/ui/node_modules/jsqr/LICENSE', join(destination, 'jsqr-LICENSE'));
}

async function filesIn(root, path = '') {
  const result = [];
  for (const entry of await readdir(join(root, path), { withFileTypes: true })) {
    const name = [path, entry.name].filter(Boolean).join('/');
    if (entry.isDirectory()) result.push(...await filesIn(root, name));
    else result.push(name);
  }
  return result.sort();
}

await rm(webOnly ? web : output, { recursive: true, force: true });
await mkdir(join(web, 'assets'), { recursive: true });
const composer = await readFile('packages/ui/composer.html', 'utf8');
const landing = (await readFile('apps/web/index.html', 'utf8'))
  .replaceAll('@@REPO@@', sourceLink).replaceAll('@@RELEASE@@', releaseLink);
await put(join(web, 'index.html'), landing);
await put(join(web, 'app/index.html'), html('PromptVeil · Private composer',
  localCsp.replace("default-src 'self'", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'")
    .replace("connect-src 'none'", "connect-src 'self'") + '<link rel="stylesheet" href="../assets/style.css"><link rel="manifest" href="./manifest.webmanifest"><link rel="apple-touch-icon" href="./icon-192.png">',
  composer.replace('Scan locally, then copy or transfer the protected text.', 'Mask detected values locally, then copy the protected text.')
    .replace('</header>', '<button id="install" hidden>Install PromptVeil</button><button id="update" hidden>Apply update and clear session</button></header>')
    .replace(/<label class="check">.*?<\/label>/, '<input id="strict" type="checkbox" hidden><label class="check"><input id="config-values" type="checkbox"> Mask all config values, including unknown fields</label>')
  + '<script type="module" src="./apps/web/app/index.js"></script>'));
await cp('packages/ui/style.css', join(web, 'assets/style.css'));
await cp('apps/web/landing.css', join(web, 'assets/landing.css'));
await put(join(web, 'app/manifest.webmanifest'), JSON.stringify({
  id: './', start_url: './', scope: './', name: 'PromptVeil', short_name: 'PromptVeil',
  display: 'standalone', background_color: '#0a1423', theme_color: '#0a1423',
  icons: [
    ...[192, 512].map(size => ({ src: `icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any' })),
    { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}, null, 2));

const modules = ['packages/core/index.ts', 'packages/core/image.ts', 'packages/ui/composer.ts', 'packages/ui/image.ts',
  'packages/ui/ocr.ts', 'packages/ui/visual.ts', 'packages/ui/worker.ts'];
// Keep the worker and its module imports inside the PWA service worker scope.
await compile(join(web, 'app'), [...modules, 'apps/web/app/index.ts']);
await copyOcr(join(web, 'app/packages/ui/ocr'), true);

await buildDocs(web, html, sourceLink, localCsp);
const policyFile = 'docs/extension-privacy.md';
const { content: policy } = renderGuide(await readFile(policyFile, 'utf8'), {
  file: policyFile, routes: new Map(), docsRoot: '../docs/', source: sourceLink,
});
await put(join(web, 'privacy/index.html'), html('Privacy Policy | PromptVeil',
  localCsp + '<link rel="stylesheet" href="../assets/style.css">',
  '<main class="composer"><a href="../">PromptVeil home</a><h1>PromptVeil Chrome extension privacy policy</h1>' + policy + '</main>'));

for (const size of [192, 512]) {
  await cp(`apps/web/icons/icon-${size}.png`, join(web, `app/icon-${size}.png`));
}
await cp('apps/web/icons/icon-maskable-512.png', join(web, 'app/icon-maskable-512.png'));
const offlineFiles = (await filesIn(web)).filter(name => !name.startsWith('docs/') && !name.startsWith('privacy/') && name !== 'index.html' && name !== 'assets/landing.css');
const cacheHash = createHash('sha256');
for (const file of offlineFiles) cacheHash.update(await readFile(join(web, file)));
const sw = (await readFile('apps/web/app/sw.js', 'utf8'))
  .replace('/* CACHE_NAME */ null', JSON.stringify(`promptveil-${cacheHash.digest('hex').slice(0, 16)}`))
  .replace('/* PRECACHE */ null', JSON.stringify(['./', ...offlineFiles.map(file => `../${file}`)]));
await put(join(web, 'app/sw.js'), sw);
await cp('docs/assets/promptveil-hero.png', join(web, 'assets/promptveil-hero.png'));

if (webOnly) {
  console.log('Built the static website in dist/web/.');
} else {
  await buildRelease();
}

async function buildRelease() {
  const { version } = JSON.parse(await readFile('package.json', 'utf8'));
  const python = process.platform === 'win32' ? 'python' : 'python3';
  const panel = composer.replace('Scan locally, then copy or transfer the protected text.', 'Write here. Protect and insert places the checked draft in your chat.');
  await put(join(extension, 'panel.html'), html('PromptVeil · Private chat composer',
    '<link rel="stylesheet" href="./assets/style.css">',
    panel.replace('</main>', '<footer><button class="secondary" type="button" id="open-guard-diagnostics">Open guard diagnostics in a new tab</button><div id="diagnostics-open-status" role="status"></div></footer></main>') +
    '<script type="module" src="./apps/extension/index.js"></script>'));
  await put(join(extension, 'attachment-scan.html'), html('PromptVeil attachment scanner', '',
    '<script type="module" src="./apps/extension/attachment-scan.js"></script>'));
  await cp('apps/extension/diagnostics.html', join(extension, 'diagnostics.html'));
  await cp('apps/extension/diagnostics.css', join(extension, 'assets/diagnostics.css'));
  await cp('packages/ui/style.css', join(extension, 'assets/style.css'));
  const manifest = JSON.parse(await readFile('apps/extension/manifest.json', 'utf8'));
  manifest.host_permissions = chatOrigins.map(origin => origin + '/*');
  for (const script of manifest.content_scripts) script.matches = manifest.host_permissions;
  await put(join(extension, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  await compile(extension, [...modules, 'apps/extension/index.ts', 'apps/extension/insert.ts',
    'apps/extension/providers.ts', 'apps/extension/background.ts', 'apps/extension/attachment-scan.ts',
    'apps/extension/scan-pause.ts', 'apps/extension/guard-diagnostics.ts', 'apps/extension/diagnostics-page.ts']);
  await copyOcr(join(extension, 'packages/ui/ocr'), true);
  const picker = stripTypeScriptTypes(await readFile('apps/extension/file-picker.ts', 'utf8'), { mode: 'strip' });
  await put(join(extension, 'apps/extension/file-picker.js'), '(() => {\n' + picker + '\n})();\n');
  await buildPasteScript();
  execFileSync(python, ['scripts/artifacts.py', 'icons', join(extension, 'assets'), '16', '32', '48', '128'], { stdio: 'inherit' });

  const packageRoot = join(cli, 'package');
  await compile(packageRoot, ['apps/cli/index.ts', 'apps/cli/image.ts', 'apps/cli/agents.ts', 'apps/gateway/index.ts', 'apps/gateway/images.ts', 'apps/gateway/image-worker.ts',
    'adapters/claude-code/index.ts', 'adapters/codex/index.ts', 'adapters/cursor/index.ts', 'adapters/gemini/index.ts',
    'adapters/antigravity/index.ts', 'packages/core/index.ts', 'packages/core/image.ts']);
  await copyOcr(join(packageRoot, 'apps/cli/ocr'));
  for (const codec of ['pngjs', 'jpeg-js']) {
    const vendor = join(packageRoot, 'apps/cli/vendor', codec);
    await mkdir(vendor, { recursive: true });
    const source = await realpath(join('node_modules', codec));
    const files = codec === 'pngjs' ? ['lib', 'LICENSE', 'package.json'] : ['lib', 'index.js', 'LICENSE', 'package.json'];
    for (const file of files) await cp(join(source, file), join(vendor, file), { recursive: true });
  }
  await put(join(packageRoot, 'package.json'), JSON.stringify({
    name: 'promptveil', version, type: 'module', license: 'Apache-2.0',
    description: 'Local context-aware prompt protection',
    engines: { node: '>=22.18.0' }, bin: { promptveil: 'apps/cli/index.js' },
  }, null, 2));
  for (const name of ['README.md', 'LICENSE', 'NOTICE']) {
    await cp(name, join(packageRoot, name)).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
  const plugins = join(output, 'agent-plugins');
  for (const source of ['.claude-plugin', '.agents', '.cursor-plugin', 'plugins', 'gemini-extension.json', 'hooks', 'plugin.json', 'hooks.json', 'LICENSE', 'NOTICE']) {
    await cp(source, join(plugins, source), { recursive: true });
  }
  execFileSync(python, ['scripts/artifacts.py', 'pack', output, version], { stdio: 'inherit' });
  const artifacts = ['extension.zip', 'site.zip', 'agent-plugins.zip', `cli/promptveil-${version}.tgz`];
  const sums = await Promise.all(artifacts.map(async name =>
    `${createHash('sha256').update(await readFile(join(output, name))).digest('hex')}  ${name.split('/').at(-1)}`));
  await put(join(output, 'SHA256SUMS'), sums.join('\n') + '\n');
  console.log('Built web, extension, CLI, agent plugins, and checksums in dist/.');
}
