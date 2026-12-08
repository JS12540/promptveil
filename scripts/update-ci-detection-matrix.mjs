import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { measureAgentOutputMatrix, outputMatrixAgents, outputMatrixSamples } from '../tests/agent-output-matrix.ts';

const readmeMarkers = ['<!-- PROMPTVEIL_CI_MATRIX:START -->', '<!-- PROMPTVEIL_CI_MATRIX:END -->'];
const websiteMarkers = ['<!-- PROMPTVEIL_CI_MATRIX:START -->', '<!-- PROMPTVEIL_CI_MATRIX:END -->'];

function getRunMetadata() {
  const runId = process.env.GITHUB_RUN_ID;
  const runNumber = process.env.GITHUB_RUN_NUMBER;
  const sha = process.env.GITHUB_SHA;
  const repository = process.env.GITHUB_REPOSITORY;
  const server = process.env.GITHUB_SERVER_URL ?? 'https://github.com';
  const startedAt = process.env.CI_MATRIX_RUN_STARTED_AT;
  if (!runId || !runNumber || !/^[a-f0-9]{40}$/i.test(sha ?? '') || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository ?? '') || !startedAt) {
    return { runUrl: undefined, runNumber: undefined, sha: undefined, startedAt: undefined };
  }
  return {
    runUrl: `${server}/${repository}/actions/runs/${runId}`,
    runNumber,
    sha,
    startedAt: new Date(startedAt).toISOString(),
  };
}

function formatDate(iso) {
  return iso ? `${new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(iso))} UTC` : 'Waiting for the next successful main CI run';
}

function escapeHtml(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function runLink(metadata) {
  if (!metadata.runUrl) return 'Waiting for the first successful main-branch CI run.';
  return `[Verify run #${metadata.runNumber}](${metadata.runUrl}) · commit [\`${metadata.sha.slice(0, 7)}\`](https://github.com/${process.env.GITHUB_REPOSITORY}/commit/${metadata.sha}) · ${formatDate(metadata.startedAt)}`;
}

function renderReadme(counts, metadata) {
  const examples = outputMatrixSamples.length * outputMatrixAgents.length;
  return [
    `Latest successful full CI run scored ${examples} synthetic cases across ${outputMatrixAgents.length} tool-output integrations.`,
    '',
    '| Outcome | Cases |',
    '| --- | ---: |',
    `| True positives | ${counts.truePositive} |`,
    `| True negatives | ${counts.trueNegative} |`,
    `| False positives | ${counts.falsePositive} |`,
    `| False negatives | ${counts.falseNegative} |`,
    '',
    `**${runLink(metadata)}**`,
    '',
    '> These are counts for fixed synthetic regression fixtures, not real-world accuracy, recall, or a guarantee that every sensitive value will be detected.',
  ].join('\n');
}

function renderWebsite(counts, metadata) {
  const examples = outputMatrixSamples.length * outputMatrixAgents.length;
  const status = metadata.runUrl
    ? `<a class="matrix-run" href="${escapeHtml(metadata.runUrl)}">Latest successful main CI run #${escapeHtml(metadata.runNumber)}</a><span>${escapeHtml(formatDate(metadata.startedAt))} · <a href="https://github.com/JS12540/promptveil/commit/${escapeHtml(metadata.sha)}">${escapeHtml(metadata.sha.slice(0, 7))}</a></span>`
    : '<span class="matrix-run-pending">Waiting for the first successful main CI run.</span>';
  const metric = (label, value, kind) => `<div class="matrix-stat" data-kind="${kind}"><strong>${value}</strong><span>${label}</span></div>`;
  return [
    '<section class="detection-matrix" aria-labelledby="detection-matrix-title">',
    '  <div class="matrix-copy">',
    '    <p class="eyebrow">Measured in CI</p>',
    '    <h2 id="detection-matrix-title">Regression checks, shown clearly.</h2>',
    `    <p class="section-copy">Every successful main-branch verification scores ${examples} synthetic text examples through the Codex, Claude Code, and Gemini CLI output hooks.</p>`,
    `    <div class="matrix-run-info">${status}</div>`,
    '  </div>',
    '  <div class="matrix-grid" role="group" aria-label="Synthetic detection regression matrix">',
    `    ${metric('True positives', counts.truePositive, 'positive')}`,
    `    ${metric('True negatives', counts.trueNegative, 'positive')}`,
    `    ${metric('False positives', counts.falsePositive, counts.falsePositive ? 'alert' : 'clear')}`,
    `    ${metric('False negatives', counts.falseNegative, counts.falseNegative ? 'alert' : 'clear')}`,
    '  </div>',
    '  <p class="matrix-disclaimer">Synthetic regression counts only. They are not real-world accuracy or a promise to detect every sensitive value.</p>',
    '</section>',
  ].join('\n');
}

function replaceMarkedRegion(source, [start, end], body, filename) {
  const startCount = source.split(start).length - 1;
  const endCount = source.split(end).length - 1;
  if (startCount !== 1 || endCount !== 1) throw new Error(`Expected one generated matrix region in ${filename}.`);
  const startAt = source.indexOf(start);
  const endAt = source.indexOf(end);
  if (endAt < startAt) throw new Error(`Generated matrix markers are out of order in ${filename}.`);
  return `${source.slice(0, startAt + start.length)}\n${body}\n${source.slice(endAt)}`;
}

export async function updateDetectionMatrix({ dryRun = false } = {}) {
  const { counts, falsePositiveLabels, falseNegativeLabels, leakedValueLabels, missingReplacementLabels } = measureAgentOutputMatrix();
  if (counts.falsePositive || counts.falseNegative || leakedValueLabels.length || missingReplacementLabels.length) {
    throw new Error('Confusion-matrix fixtures failed; refusing to publish a failing result.');
  }
  const metadata = getRunMetadata();
  const [readme, website] = await Promise.all([
    readFile('README.md', 'utf8'),
    readFile('apps/web/index.html', 'utf8'),
  ]);
  const nextReadme = replaceMarkedRegion(readme, readmeMarkers, renderReadme(counts, metadata), 'README.md');
  const nextWebsite = replaceMarkedRegion(website, websiteMarkers, renderWebsite(counts, metadata), 'apps/web/index.html');
  if (!dryRun) {
    await Promise.all([
      writeFile('README.md', nextReadme),
      writeFile('apps/web/index.html', nextWebsite),
    ]);
  }
  return { counts, examples: outputMatrixSamples.length * outputMatrixAgents.length, runUrl: metadata.runUrl, dryRun };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result = await updateDetectionMatrix({ dryRun: process.argv.includes('--dry-run') });
    console.log(`Validated ${result.examples} synthetic cases: TP=${result.counts.truePositive}, TN=${result.counts.trueNegative}, FP=${result.counts.falsePositive}, FN=${result.counts.falseNegative}; run=${result.runUrl ?? 'not-linked'}${result.dryRun ? ' (dry run; files unchanged)' : ''}.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Could not update the CI detection matrix.');
    process.exitCode = 1;
  }
}
