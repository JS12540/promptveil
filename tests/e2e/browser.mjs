import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cp, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { webContentType } from '../../scripts/serve-web.mjs';
import { PNG } from 'pngjs';
import { insertIntoFocusedEditor } from '../../apps/extension/insert.ts';

const execute = promisify(execFile);
const modulePath = process.env.BROWSER_MODULE || 'playwright';
const { chromium } = await import(modulePath);
const temp = await mkdtemp(join(tmpdir(), 'promptveil-browser-'));
const web = resolve('dist/web');
const prefix = '/promptveil/';
const marker = '48372651';
const sampleEmail = 'maya.patel@example.com';
const supportPrompt = `Draft a friendly reply to a customer whose package arrived damaged. Customer ID: ${marker}. Email: ${sampleEmail}. Offer a replacement or a $48 refund.`;

const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://127.0.0.1');
  if (!pathname.startsWith(prefix)) {
    response.writeHead(404).end();
    return;
  }
  try {
    let path = resolve(web, decodeURIComponent(pathname.slice(prefix.length)));
    if (path !== web && !path.startsWith(web + sep)) {
      response.writeHead(403).end();
      return;
    }
    if ((await stat(path)).isDirectory()) path = join(path, 'index.html');
    response.writeHead(200, { 'content-type': webContentType(path) });
    response.end(await readFile(path));
  } catch {
    response.writeHead(404).end();
  }
});


async function imageFixture(page, mime = 'image/png', dark = false, blank = false) {
  const data = await page.evaluate(({ mime, dark, blank }) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 310;
    const context = canvas.getContext('2d');
    context.fillStyle = dark ? '#243346' : '#f9f8f5';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = dark ? '#ffffff' : '#202020';
    context.font = '40px Arial';
    if (!blank) {
      context.fillText('Customer ID: 48372651', 30, 68);
      context.fillText('Email: maya.patel@example.com', 30, 142);
      context.fillText('Offer a $48 refund.', 30, 234);
    }
    return canvas.toDataURL(mime, 0.88).split(',')[1];
  }, { mime, dark, blank });
  return Buffer.from(data, 'base64');
}

async function verifyImageMask(page, input, mime) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Attach image' }).click(),
  ]);
  const started = performance.now();
  await chooser.setFiles({ name: mime === 'image/png' ? 'fixture.png' : 'fixture.jpg', mimeType: mime, buffer: input });
  await page.locator('#image-status').getByText(/Review the/).waitFor({ timeout: 25_000 });
  console.log('Local OCR ' + mime + ' fixture: ' + Math.round(performance.now() - started) + ' ms');
  const canvas = page.locator('#image-preview');
  const pixels = await canvas.evaluate(element => {
    const context = element.getContext('2d');
    const black = (left, top, width, height) => {
      const data = context.getImageData(left, top, width, height).data;
      let count = 0;
      for (let index = 0; index < data.length; index += 4) {
        if (data[index] === 0 && data[index + 1] === 0 && data[index + 2] === 0 && data[index + 3] === 255) count++;
      }
      return count;
    };
    return [black(240, 25, 240, 55), black(155, 98, 550, 55), black(25, 190, 550, 64)];
  });
  assert.ok(pixels[0] > 1500 && pixels[1] > 2000, 'Synthetic ID and email regions must receive opaque masks');
  assert.equal(pixels[2], 0, 'The neighboring refund line stays visible');
  assert.equal(await page.getByRole('button', { name: 'Download protected PNG' }).isEnabled(), true);
}


async function verifyImageFailures(page) {
  const field = page.getByLabel('Image file');
  const download = page.getByRole('button', { name: 'Download protected PNG' });
  await field.setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from('invalid image') });
  await page.getByText('Choose a PNG or JPEG within the image size limits.').waitFor();
  assert.equal(await download.isEnabled(), false);

  await page.getByText('Protect an image', { exact: true }).click();
  const buffer = await imageFixture(page, 'image/png', false, true);
  await page.evaluate(base64 => {
    const payload = Uint8Array.from(atob(base64), value => value.charCodeAt(0));
    const clipboard = new DataTransfer();
    clipboard.items.add(new File([payload], 'fixture.png', { type: 'image/png' }));
    document.querySelector('#input').dispatchEvent(new ClipboardEvent('paste', {
      clipboardData: clipboard, bubbles: true, cancelable: true,
    }));
  }, buffer.toString('base64'));
  await page.getByText('No suggested masks. Add a mask to enable export.').waitFor({ timeout: 25_000 });
  assert.equal(await download.isEnabled(), false);
  const width = page.getByLabel('Width', { exact: true });
  assert.ok(await width.isVisible(), 'Manual mask controls should open when no masks are suggested');
  await width.fill('20');
  await page.getByLabel('Height', { exact: true }).fill('20');
  await page.getByRole('button', { name: 'Add mask', exact: true }).click();
  const share = page.getByRole('button', { name: 'Share protected image' });
  await share.click();
  await page.waitForFunction(() => Boolean(globalThis.sharedImage));
  assert.deepEqual(await page.evaluate(() => globalThis.sharedImage), {
    name: 'promptveil-protected.png', type: 'image/png', opaqueMask: true,
  });
  const [saved] = await Promise.all([page.waitForEvent('download'), download.click()]);
  const { PNG } = await import('../../dist/cli/package/apps/cli/vendor/pngjs/lib/png.js');
  const result = PNG.sync.read(await readFile(await saved.path()));
  assert.deepEqual(Array.from(result.data.subarray(0, 4)), [0, 0, 0, 255]);
  const outside = (30 * result.width + 30) * 4;
  assert.deepEqual(Array.from(result.data.subarray(outside, outside + 4)), [249, 248, 245, 255]);
  await page.getByRole('button', { name: 'Clear image' }).click();
  assert.equal(await download.isEnabled(), false);
  assert.equal(await page.locator('#image-preview').isVisible(), false);
  assert.equal(await share.isVisible(), false);
  await page.getByLabel('Prompt', { exact: true }).evaluate(element => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['invalid image'], 'invalid.png', { type: 'image/png' }));
    element.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
  });
  await page.getByText('Choose a PNG or JPEG within the image size limits.').waitFor();
  assert.equal(await download.isEnabled(), false);
}

async function verifyImageCli(page, fixture) {
  const file = join(temp, 'fixture.png');
  const output = join(temp, 'protected.png');
  await writeFile(file, fixture);
  const cli = resolve('dist/cli/package/apps/cli/index.js');
  await execute(process.execPath, [cli, 'protect-image', '--file', file, '--out', output]);
  const { PNG } = await import('../../dist/cli/package/apps/cli/vendor/pngjs/lib/png.js');
  const original = PNG.sync.read(fixture);
  const protectedImage = PNG.sync.read(await readFile(output));
  assert.equal(protectedImage.width, original.width);
  assert.equal(protectedImage.height, original.height);
  const { data, width } = protectedImage;
  const black = (left, top, right, bottom) => {
    let pixels = 0;
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const index = (y * width + x) * 4;
        if (data[index] === 0 && data[index + 1] === 0 && data[index + 2] === 0 && data[index + 3] === 255) pixels++;
      }
    }
    return pixels;
  };
  assert.ok(black(240, 25, 480, 80) > 1500);
  assert.ok(black(155, 98, 705, 153) > 2000);
  assert.deepEqual(data.subarray(width * 4 * 190), original.data.subarray(width * 4 * 190));
  await assert.rejects(execute(process.execPath, [cli, 'protect-image', '--file', file, '--out', output]), { code: 3 });
  await writeFile(file, await imageFixture(page, 'image/png', false, true));
  const blankOut = join(temp, 'blank-protected.png');
  await assert.rejects(execute(process.execPath, [cli, 'protect-image', '--file', file, '--out', blankOut]), { code: 2 });
  await assert.rejects(stat(blankOut), { code: 'ENOENT' });
}

async function scan(page) {
  await page.getByLabel('Prompt', { exact: true }).fill(supportPrompt);
  await page.getByRole('button', { name: 'Scan prompt' }).click();
  await page.getByText('Protected text is ready.').waitFor();
  const output = await page.getByLabel('Protected text').inputValue();
  assert.doesNotMatch(output, new RegExp(marker));
  assert.equal(output.includes(sampleEmail), false);
  assert.equal(output.replace(/\[PV_CUSTOMER_ID_[^\]]+\]/, marker).replace(/\[PV_EMAIL_[^\]]+\]/, sampleEmail), supportPrompt);
  assert.match(output, /\[PV_CUSTOMER_ID_/);
  return output;
}

async function verifyEditorTransfer(context, protectedText) {
  const fixtureUrl = 'https://provider.fixture.invalid/chat';
  const editor = await context.newPage();
  try {
    await editor.route(fixtureUrl, route => route.fulfill({
      contentType: 'text/html',
      body: '<form><textarea aria-label="Text composer"></textarea><div contenteditable="true" role="textbox" aria-label="Rich composer"><p><br></p></div><button>Send</button></form>',
    }));
    await editor.goto(fixtureUrl);
    await editor.bringToFront();
    await editor.evaluate(() => {
      document.querySelector('form').addEventListener('submit', event => {
        event.preventDefault();
        document.body.dataset.submitted = 'true';
      });
    });
    for (const label of ['Text composer', 'Rich composer']) {
      const field = editor.getByRole('textbox', { name: label });
      await field.click();
      const transfer = expectedUrl => editor.evaluate(
        ({ source, message, expectedUrl }) => globalThis.eval('(' + source + ')')(message, expectedUrl),
        { source: insertIntoFocusedEditor.toString(), message: protectedText, expectedUrl },
      );
      assert.equal(await transfer(fixtureUrl + '/changed'), false);
      assert.equal(await transfer(fixtureUrl), true, label);
      const value = await field.evaluate(element => element instanceof HTMLTextAreaElement ? element.value : element.textContent);
      assert.equal(value, protectedText);
      assert.doesNotMatch(value, new RegExp(marker));
    }
    assert.equal(await editor.locator('body').getAttribute('data-submitted'), null);
  } finally {
    await editor.close();
  }
}

async function verifyProtectedPaste(context, popup) {
  const origin = 'https://chatgpt.com';
  const pastePage = await context.newPage();
  try {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await pastePage.route(origin + '/**', async route => {
      if (route.request().url() !== origin + '/') return route.fulfill({ status: 404 });
      return route.fulfill({
        contentType: 'text/html',
        body: `<form><div id="prompt-textarea" role="textbox" contenteditable="true"></div><button data-testid="send-button" aria-label="Send"><svg width="20" height="20" aria-hidden="true"><rect width="20" height="20"/></svg></button></form>
          <script>
            window.addEventListener('paste', () => { document.body.dataset.pasteSeen = 'yes'; }, true);
            const editor = document.querySelector('#prompt-textarea');
            editor.addEventListener('keydown', event => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                editor.closest('form').requestSubmit();
              }
            });
            document.querySelector('form').addEventListener('submit', event => {
              event.preventDefault();
              document.body.dataset.sent = editor.innerText;
            });
          </script>`,
      });
    });
    await pastePage.goto(origin + '/');
    await pastePage.getByRole('button', { name: 'Write with PromptVeil' }).waitFor();
    assert.match(await pastePage.getByRole('button', { name: 'Write with PromptVeil' }).getAttribute('title'), /Paste and Send guard is active/);
    const editor = pastePage.getByRole('textbox');
    await editor.focus();
    const shortcut = process.platform === 'darwin' ? 'Meta+V' : 'Control+V';
    await pastePage.evaluate(text => navigator.clipboard.writeText(text), `Cutomer id : ${marker}. Invest ₹25,000.`);
    await editor.press(shortcut);
    await pastePage.getByText('PromptVeil pasted protected text.').waitFor();
    const approved = await editor.innerText();
    assert.match(approved, /PV_CUSTOMER_ID_.*₹25,000/);
    assert.doesNotMatch(approved, new RegExp(marker));
    assert.equal(await pastePage.locator('body').getAttribute('data-paste-seen'), null);

    await pastePage.evaluate(() => navigator.clipboard.writeText('Password: never-valid-fixture'));
    await editor.press(shortcut);
    await pastePage.getByText('PromptVeil blocked this paste.').waitFor();
    assert.equal(await editor.innerText(), approved);
    assert.equal(await pastePage.locator('body').getAttribute('data-paste-seen'), null);

    await editor.fill('');
    await editor.pressSequentially(`Cusotmer id : ${marker}`);
    await pastePage.getByText(/Sensitive text detected/).waitFor();
    assert.match(await editor.innerText(), new RegExp(marker));
    await editor.press('Enter');
    await pastePage.getByText(/protected the draft. Review it/).waitFor();
    assert.equal(await pastePage.locator('body').getAttribute('data-sent'), null);
    assert.doesNotMatch(await editor.innerText(), new RegExp(marker));
    await editor.press('Enter');
    assert.match(await pastePage.locator('body').getAttribute('data-sent'), /PV_CUSTOMER_ID_/);

    await pastePage.evaluate(() => { delete document.body.dataset.sent; });
    await editor.fill('');
    await editor.pressSequentially(`Cutomer id : ${marker}`);
    await pastePage.getByTestId('send-button').locator('rect').click();
    await pastePage.getByText(/protected the draft. Review it/).waitFor();
    assert.equal(await pastePage.locator('body').getAttribute('data-sent'), null);
    assert.doesNotMatch(await editor.innerText(), new RegExp(marker));
    await pastePage.getByTestId('send-button').locator('rect').click();
    assert.match(await pastePage.locator('body').getAttribute('data-sent'), /PV_CUSTOMER_ID_/);

    const reportUrl = await popup.evaluate(async origin => {
      const [tab] = await chrome.tabs.query({ url: origin + '/*' });
      return chrome.runtime.getURL('diagnostics.html?tab=' + tab.id);
    }, origin);
    const diagnostics = await context.newPage();
    try {
      await diagnostics.goto(reportUrl);
      await diagnostics.getByRole('heading', { name: 'Guard diagnostics' }).waitFor();
      await diagnostics.getByRole('status').filter({ hasText: 'Guard running' }).waitFor();
      const report = JSON.parse(await diagnostics.locator('#guard-report').textContent());
      assert.equal(report.extensionBuild, report.tab.build);
      assert.ok(report.tab.typingScans.flagged > 0);
      assert.ok(report.tab.events.enter.canceled > 0);
      assert.ok(report.tab.events.send.canceled > 0);
      assert.doesNotMatch(JSON.stringify(report), new RegExp(marker));
    } finally {
      await diagnostics.close();
      await pastePage.bringToFront();
    }

    await editor.fill('Password: never-valid-fixture');
    await pastePage.getByTestId('send-button').locator('rect').click();
    await pastePage.getByText(/blocked Send/).waitFor();
    assert.doesNotMatch(await pastePage.locator('body').getAttribute('data-sent'), /never-valid-fixture/);

    await editor.fill('Invest ₹25,000.');
    await pastePage.evaluate(() => { delete document.body.dataset.sent; });
    await popup.evaluate(async origin => {
      const [tab] = await chrome.tabs.query({ url: origin + '/*' });
      const port = chrome.tabs.connect(tab.id, { name: 'promptveil:pause-send', frameId: 0 });
      globalThis.testScanPort = port;
      await new Promise((resolve, reject) => {
        port.onDisconnect.addListener(() => reject(new Error('Scan pause port disconnected before acknowledgement.')));
        port.onMessage.addListener(message => { if (message === true) resolve(); });
      });
    }, origin);
    await editor.press('Enter');
    await pastePage.getByText(/checking the draft/).waitFor();
    assert.equal(await pastePage.locator('body').getAttribute('data-sent'), null);
    await pastePage.getByTestId('send-button').locator('rect').click();
    assert.equal(await pastePage.locator('body').getAttribute('data-sent'), null);
    await popup.evaluate(() => globalThis.testScanPort.disconnect());
    assert.equal(await pastePage.locator('body').getAttribute('data-sent'), null);

  } finally {
    await pastePage.close();
  }
}

async function verifyNativeAttachments(context, extensionOrigin) {
  const origin = 'https://chatgpt.com';
  const page = await context.newPage();
  const documentPath = resolve('tests/fixtures/identity-document.png');
  try {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await page.route(origin + '/attachment-fixture', route => route.fulfill({
      contentType: 'text/html',
      body: `<main style="height:300px"><form>
        <div id="prompt-textarea" role="textbox" contenteditable="true" style="min-height:48px">Attachment fixture</div>
        <label>Upload <input type="file" multiple></label><button data-testid="send-button">Send</button>
        <button type="button" id="detached-picker">Choose detached file</button>
        </form></main><script>
        window.attachments = [];
        const add = (source, files) => {
          for (const file of files ?? []) window.attachments.push({ source, name: file.name, file });
        };
        document.getElementById('detached-picker').onclick = () => {
          const input = document.createElement('input');
          input.type = 'file';
          input.addEventListener('input', () => add('detached-input', input.files));
          input.onchange = () => add('detached-change', input.files);
          input.click();
        };
        window.addEventListener('input', event => add('input', event.target.files), true);
        window.addEventListener('change', event => add('change', event.target.files), true);
        window.addEventListener('paste', event => add('paste', event.clipboardData.files), true);
        window.addEventListener('dragover', event => event.preventDefault());
        window.addEventListener('drop', event => { event.preventDefault(); add('drop', event.dataTransfer.files); }, true);
        document.querySelector('form').addEventListener('submit', event => { event.preventDefault(); });
        </script>`,
    }));
    await page.goto(origin + '/attachment-fixture');
    await page.getByRole('button', { name: 'Write with PromptVeil' }).waitFor();
    const picker = page.getByLabel('Upload');
    const blocked = page.getByText('Sensitive details may still be visible.');
    const checking = page.getByText('PromptVeil is checking your attachment locally…');
    await picker.setInputFiles(documentPath);
    await blocked.waitFor({ timeout: 45_000 });
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.attachments), []);
    assert.equal(await picker.evaluate(input => input.files.length), 0);

    const chooseDetached = async path => {
      await page.locator('[role="status"]').evaluateAll(notices => notices.forEach(notice => notice.remove()));
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Choose detached file' }).click();
      await (await chooser).setFiles(path);
    };
    await chooseDetached(documentPath);
    await blocked.waitFor({ timeout: 45_000 });
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.attachments), []);

    const editor = page.getByRole('textbox');
    const pasteImage = async path => {
      await page.evaluate(async data => {
        const png = Uint8Array.from(atob(data), char => char.charCodeAt(0));
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]);
      }, (await readFile(path)).toString('base64'));
      await editor.press(process.platform === 'darwin' ? 'Meta+V' : 'Control+V');
    };
    await pasteImage(documentPath);
    await checking.waitFor();
    await blocked.waitFor({ timeout: 45_000 });
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.attachments), []);

    const client = await context.newCDPSession(page);
    const dropImage = async path => {
      const drag = { x: 32, y: 60, data: { items: [], files: [path], dragOperationsMask: 1 } };
      for (const type of ['dragEnter', 'dragOver', 'drop']) await client.send('Input.dispatchDragEvent', { ...drag, type });
    };
    await dropImage(documentPath);
    await checking.waitFor();
    await blocked.waitFor({ timeout: 45_000 });
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.attachments), []);

    const sensitivePath = resolve('tests/fixtures/agent-image.png');
    const masked = page.getByText('PromptVeil masked detected text, faces, or QR codes and attached the protected image.');
    for (const attach of [path => picker.setInputFiles(path), chooseDetached, pasteImage, dropImage]) {
      await attach(sensitivePath);
      await masked.waitFor({ timeout: 25_000 });
    }
    const received = await page.evaluate(() => Promise.all(window.attachments.splice(0).map(({ file, source, name }) =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({ source, name, data: reader.result.split(',')[1] });
        reader.onerror = reject;
        reader.readAsDataURL(file);
      }))));
    assert.deepEqual(received.map(({ source, name }) => [source, name]),
      ['input', 'change', 'detached-input', 'detached-change', 'paste', 'drop'].map(source => [source, 'promptveil-protected.png']));
    const original = PNG.sync.read(await readFile(sensitivePath));
    for (const { data } of received) {
      const output = PNG.sync.read(Buffer.from(data, 'base64'));
      assert.deepEqual([output.width, output.height], [original.width, original.height]);
      for (const [x, y] of [[300, 50], [260, 125]]) {
        const index = (y * output.width + x) * 4;
        assert.deepEqual([...output.data.subarray(index, index + 4)], [0, 0, 0, 255]);
      }
      assert.deepEqual(output.data.subarray(output.width * 4 * 190), original.data.subarray(original.width * 4 * 190));
    }

    const fixtureFile = async (name, lines) => {
      const data = await page.evaluate(lines => {
        const canvas = document.createElement('canvas');
        canvas.width = 1000;
        canvas.height = 220;
        const context = canvas.getContext('2d');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, 1000, 220);
        context.fillStyle = '#000';
        context.font = '40px Arial';
        lines.forEach((line, i) => context.fillText(line, 32, 80 + i * 70));
        return canvas.toDataURL('image/png').split(',')[1];
      }, lines);
      const path = join(temp, name + '.png');
      await writeFile(path, Buffer.from(data, 'base64'));
      return path;
    };
    for (const [name, title] of [
      ['pan', 'Permanent Account Number Card'], ['passport', 'Passport'],
      ['licence', 'Driver License'], ['national-id', 'Documento Nacional de Identidad'],
      ['uk-licence', 'United Kingdom Driving Licence'], ['us-employment', 'Employment Authorization Document'],
      ['eu-residence', 'Biometric Residence Card'], ['canada-pr', 'Permanent Resident Card'],
      ['australia-proof', 'ImmiCard'], ['nz-licence', 'New Zealand Driver Licence'],
    ]) {
      await picker.setInputFiles(await fixtureFile(name, [title, 'SYNTHETIC TEST DOCUMENT']));
      await blocked.waitFor({ timeout: 45_000 });
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      assert.deepEqual(await page.evaluate(() => window.attachments), []);
    }
    const statement = await fixtureFile('statement', ['Details of Statement', 'Savings Account']);
    await picker.setInputFiles(statement);
    await blocked.waitFor({ timeout: 45_000 });
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();

    // Invalid image bytes reliably exercise the unverified path without OCR variance.
    const unverifiedPath = join(temp, 'unverified.png');
    await writeFile(unverifiedPath, Buffer.from('synthetic invalid image'));
    await picker.setInputFiles({ name: 'unverified.png', mimeType: 'image/png', buffer: await readFile(unverifiedPath) });
    await page.getByText('PromptVeil could not verify this image.').waitFor({ timeout: 10_000 });
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Attach original anyway' }).click();
    await page.waitForFunction(() => window.attachments.length === 2);
    assert.deepEqual(await page.evaluate(() => window.attachments.splice(0).map(x => x.name)), ['unverified.png', 'unverified.png']);

    // The approval expires with that file. A second upload needs a new decision.
    await picker.setInputFiles({ name: 'unverified.png', mimeType: 'image/png', buffer: await readFile(unverifiedPath) });
    await page.getByText('PromptVeil could not verify this image.').waitFor({ timeout: 10_000 });
    assert.deepEqual(await page.evaluate(() => window.attachments), []);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    const cleanPath = await fixtureFile('clean-forecast', ['Weekend forecast: Sunny skies.', 'Carry an umbrella on Monday.']);
    await picker.setInputFiles([sensitivePath, documentPath]);
    await blocked.waitFor({ timeout: 45_000 });
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.attachments), []);
    const checked = page.getByText('PromptVeil checked the attachment locally.');
    // Fixed pixels keep the small-text OCR input independent of host fonts.
    await picker.setInputFiles(resolve('tests/fixtures/dark-folder-tree.png'));
    const treeStatus = page.getByRole('status').filter({
      hasText: /^PromptVeil (?:masked|checked|blocked|could not)/,
    });
    await treeStatus.waitFor({ timeout: 25_000 });
    const treeOutcome = await treeStatus.innerText();
    assert.match(treeOutcome, /^PromptVeil masked .+ and attached the protected image\.$/);
    assert.deepEqual(await page.evaluate(() => window.attachments.splice(0).map(({ source, name }) => [source, name])),
      [['input', 'promptveil-protected.png'], ['change', 'promptveil-protected.png']]);
    await picker.setInputFiles(cleanPath);
    await checked.waitFor({ timeout: 25_000 });
    await pasteImage(cleanPath);
    await checking.waitFor();
    await checked.waitFor({ timeout: 25_000 });
    await dropImage(cleanPath);
    await checking.waitFor();
    await checked.waitFor({ timeout: 25_000 });
    assert.deepEqual(await page.evaluate(() => window.attachments.map(({ source, name }) => [source, name])),
      ['input', 'change', 'paste', 'drop'].map(source => [source, 'promptveil-checked.png']));
    await page.evaluate(() => { window.attachments = []; });

    // A normal tab stands in for the browser-owned side panel. Pin its
    // active-tab query to the fixture while exercising real extension messaging.
    const panel = await context.newPage();
    try {
      await panel.addInitScript(url => {
        const query = chrome.tabs.query.bind(chrome.tabs);
        chrome.tabs.query = options => options.active ? query({ url }) : query(options);
      }, origin + '/attachment-fixture');
      await panel.goto(extensionOrigin + '/panel.html');
      await page.bringToFront();
      await page.evaluate(async data => {
        const png = Uint8Array.from(atob(data), char => char.charCodeAt(0));
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]);
      }, (await readFile(documentPath)).toString('base64'));
      await panel.bringToFront();
      await panel.getByLabel('Prompt', { exact: true }).press(process.platform === 'darwin' ? 'Meta+V' : 'Control+V');
      await panel.getByText(/Possible sensitive document/).waitFor({ timeout: 25_000 });
      assert.equal(await panel.getByLabel('Prompt', { exact: true }).inputValue(), '');
      assert.deepEqual(await page.evaluate(() => window.attachments), []);
      const attachReviewed = panel.getByRole('button', { name: 'Attach reviewed PNG to chat' });
      assert.equal(await attachReviewed.isEnabled(), false);
      await panel.locator('#image-preview').evaluate(canvas => {
        const bounds = canvas.getBoundingClientRect();
        canvas.setPointerCapture = () => {};
        canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: bounds.left, clientY: bounds.top }));
        canvas.dispatchEvent(new PointerEvent('pointerup', { clientX: bounds.right, clientY: bounds.bottom }));
      });
      await panel.getByLabel(/I checked that sensitive text/).check();
      await attachReviewed.click();
      await panel.getByText(/Protected PNG passed to the chat/).waitFor();
      const [output] = await page.evaluate(async () => Promise.all(window.attachments.map(async ({ source, file }) =>
        ({ source, name: file.name, bytes: Array.from(new Uint8Array(await file.arrayBuffer())) }))));
      assert.equal(output.source, 'paste');
      assert.equal(output.name, 'promptveil-protected.png');
      assert.ok(PNG.sync.read(Buffer.from(output.bytes)).data.every((byte, index) => byte === (index % 4 === 3 ? 255 : 0)));
    } finally {
      await panel.close();
    }
    await client.detach();
    console.log('Native file picker, clipboard and drop replayed only protected image pixels and withheld synthetic IDs.');
  } finally {
    await page.close();
  }
}

function extensionID(publicKey) {
  return createHash('sha256').update(publicKey).digest('hex').slice(0, 32)
    .replace(/[0-9a-f]/g, digit => String.fromCodePoint('a'.codePointAt(0) + Number.parseInt(digit, 16)));
}

try {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const requests = [];
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    context.on('request', request => requests.push(request.url()));
    await page.goto(origin + prefix);
    await page.getByRole('heading', { name: 'Protect sensitive data before you share it with AI.' }).waitFor();
    const [original, protectedDraft] = await page.locator('.example dd').allTextContents();
    assert.equal(original, supportPrompt);
    assert.equal(protectedDraft, supportPrompt.replace(marker, '[Customer ID]').replace(sampleEmail, '[Email]'));
    const examples = page.locator('#protect-images img');
    assert.equal(await examples.count(), 3);
    await examples.last().scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.querySelectorAll('#protect-images img')]
      .every(image => image.naturalWidth === 960 && image.naturalHeight === 520));
    await page.setViewportSize({ width: 390, height: 800 });
    const figures = page.locator('.image-comparison figure');
    assert.ok((await figures.first().boundingBox()).y < (await figures.last().boundingBox()).y);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole('link', { name: 'Image protection guide' }).click();
    assert.equal(new URL(page.url()).pathname, prefix + 'docs/images/');
    await page.getByRole('heading', { name: 'Try it with a sample' }).waitFor();
    const sample = page.getByRole('link', { name: 'Download the fictional support screenshot' });
    const sampleURL = new URL(await sample.getAttribute('href'), page.url());
    assert.equal((await context.request.get(sampleURL.href)).headers()['content-type'], 'image/png');
    const screenshots = page.locator('img.guide-screenshot');
    assert.equal(await screenshots.count(), 5);
    for (const screenshot of await screenshots.all()) await screenshot.scrollIntoViewIfNeeded();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('img.guide-screenshot')].every(image => image.naturalWidth >= 960)
    );
    for (const name of ['Download the fictional support ticket', 'Download the fictional ID specimen']) {
      const path = await page.getByRole('link', { name }).getAttribute('href');
      assert.equal((await context.request.get(new URL(path, page.url()).href)).headers()['content-type'], 'image/png');
    }
    await page.goto(origin + prefix);
    await page.getByRole('link', { name: 'Privacy policy', exact: true }).click();
    assert.equal(new URL(page.url()).pathname, prefix + 'privacy/');
    await page.getByRole('heading', { name: 'PromptVeil Chrome extension privacy policy' }).waitFor();
    await page.getByRole('link', { name: 'PromptVeil home' }).click();
    await page.getByRole('link', { name: 'Docs', exact: true }).click();
    await page.getByRole('heading', { name: 'PromptVeil documentation' }).waitFor();
    const quickStart = page.getByRole('link', { name: 'Run PromptVeil locally and scan your first prompt', exact: true });
    assert.equal(await quickStart.locator('..').textContent(), 'Run PromptVeil locally and scan your first prompt.');
    await page.getByText('Search docs', { exact: true }).click();
    await page.getByRole('searchbox').fill('install the cli package');
    await page.getByRole('link', { name: 'Command-line reference / Install the CLI package' }).click();
    assert.equal(new URL(page.url()).pathname, prefix + 'docs/cli/');
    await page.getByRole('heading', { name: 'Install the CLI package' }).waitFor();
    await page.setViewportSize({ width: 390, height: 800 });
    await page.getByText('Browse documentation', { exact: true }).click();
    await page.getByRole('link', { name: 'Quick start', exact: true }).click();
    await page.getByRole('heading', { name: 'Scan your first prompt' }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole('link', { name: 'Open composer', exact: true }).click();
    await page.getByText('Ready to scan offline.').waitFor();
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => {
      if (navigator.serviceWorker.controller) return;
      return new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    }));
    const output = await scan(page);
    await verifyEditorTransfer(context, output);
    await page.bringToFront();
    await page.getByRole('button', { name: 'Copy protected text' }).focus();
    await page.keyboard.press('Enter');
    await page.getByText('Protected text copied.').waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), output);
    await page.getByText('Restore a response locally').click();
    await page.getByLabel('AI response').fill(output);
    await page.getByRole('button', { name: 'Restore placeholders' }).click();
    await page.waitForFunction(value => document.querySelector('#restore').value.includes(value), marker);
    const manifest = await page.evaluate(async () => (await fetch('./manifest.webmanifest')).json());
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.short_name, 'PromptVeil');
    const icon = manifest.icons.find(entry => entry.purpose === 'maskable');
    assert.equal(icon.sizes, '512x512');
    assert.equal(await page.evaluate(async src => {
      const bitmap = await createImageBitmap(await (await fetch(src)).blob());
      try { return bitmap.width === 512 && bitmap.height === 512; }
      finally { bitmap.close(); }
    }, icon.src), true);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: ({ files }) => files?.length === 1 });
      Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ files: [file] }) => {
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        bitmap.close();
        const pixels = context.getImageData(0, 0, 1, 1).data;
        globalThis.sharedImage = { name: file.name, type: file.type, opaqueMask: pixels.join(',') === '0,0,0,255' };
      } });
    });
    const fixture = await imageFixture(page);
    await verifyImageCli(page, fixture);
    await context.setOffline(true);
    await page.reload();
    await scan(page);
    await page.getByLabel('Mask all config values, including unknown fields').check();
    await page.getByLabel('Prompt', { exact: true }).fill('deployment:\n  custom_setting: fixture-value\n  password: "synthetic phrase"');
    await page.getByRole('button', { name: 'Scan prompt' }).click();
    await page.getByText('Protected text is ready.').waitFor();
    assert.equal(await page.getByLabel('Protected text').inputValue(), 'deployment:\n  custom_setting: [PV_REDACTED]\n  password: [PV_REDACTED]');
    await verifyImageMask(page, fixture, 'image/png');
    await verifyImageFailures(page);
    assert.equal(errors.length, 0, errors.join('\n'));
    assert.equal(requests.some(url => url.includes(marker)), false);
    assert.equal(requests.every(url => url.startsWith(origin + prefix) || url === 'https://provider.fixture.invalid/chat'), true);
  } finally {
    await browser.close();
  }

  const extension = join(temp, 'extension');
  await cp('dist/extension', extension, { recursive: true });
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'der' } });
  const manifestPath = join(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.key = publicKey.toString('base64');
  await writeFile(manifestPath, JSON.stringify(manifest));
  const extensionContext = await chromium.launchPersistentContext(join(temp, 'profile'), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const popup = await extensionContext.newPage();
    const errors = [];
    popup.on('pageerror', error => errors.push(error.message));
    const extensionOrigin = `chrome-extension://${extensionID(publicKey)}`;
    await popup.goto(extensionOrigin + '/panel.html');
    await scan(popup);
    await verifyImageMask(popup, await imageFixture(popup, 'image/jpeg', true), 'image/jpeg');
    assert.equal(errors.length, 0, errors.join('\n'));
    if (await popup.getByRole('button', { name: 'Insert into tab' }).isVisible()) {
      await popup.getByRole('button', { name: 'Insert into tab' }).click();
      await popup.getByText('Insertion unavailable. Use Copy protected text.').waitFor();
    }
    await verifyProtectedPaste(extensionContext, popup);
    const worker = extensionContext.serviceWorkers()[0] ?? await extensionContext.waitForEvent('serviceworker');
    assert.equal(await worker.evaluate(async () => (await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick), true);
    await verifyNativeAttachments(extensionContext, extensionOrigin);
  } finally {
    await extensionContext.close();
  }
  console.log('Packaged PWA and extension composer smoke checks passed.');
} finally {
  server.closeAllConnections();
  server.close();
  await rm(temp, { recursive: true, force: true });
}
