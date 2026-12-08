import { guardToolOutput } from '../apps/cli/agents.ts';

export const outputMatrixAgents = [
  { label: 'Codex', name: 'codex', event: 'PostToolUse' },
  { label: 'Claude Code', name: 'claude-code', event: 'PostToolUse' },
  { label: 'Gemini CLI', name: 'gemini', event: 'AfterTool' },
] as const;

export const outputMatrixSamples = [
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
] as const;

export function measureAgentOutputMatrix() {
  const counts = { truePositive: 0, trueNegative: 0, falsePositive: 0, falseNegative: 0 };
  const falsePositiveLabels: string[] = [];
  const falseNegativeLabels: string[] = [];
  const leakedValueLabels: string[] = [];
  const missingReplacementLabels: string[] = [];

  for (const agent of outputMatrixAgents) {
    for (const sample of outputMatrixSamples) {
      const response = guardToolOutput(agent.name, JSON.stringify({
        hook_event_name: agent.event,
        tool_response: { content: [{ type: 'text', text: sample.text }] },
      }));
      const output = JSON.stringify(response);
      const detected = Object.keys(response).length > 0;
      if (sample.sensitive && detected) {
        counts.truePositive++;
        if (output.includes(sample.value)) leakedValueLabels.push(`${agent.label}: ${sample.label}`);
        if (!output.includes('[PV_REDACTED]')) missingReplacementLabels.push(`${agent.label}: ${sample.label}`);
      } else if (!sample.sensitive && !detected) counts.trueNegative++;
      else if (sample.sensitive) {
        counts.falseNegative++;
        falseNegativeLabels.push(`${agent.label}: ${sample.label}`);
      } else {
        counts.falsePositive++;
        falsePositiveLabels.push(`${agent.label}: ${sample.label}`);
      }
    }
  }

  return { counts, falsePositiveLabels, falseNegativeLabels, leakedValueLabels, missingReplacementLabels };
}
