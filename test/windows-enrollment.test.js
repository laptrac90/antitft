import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const shell = process.platform === 'win32' ? 'powershell.exe' : 'pwsh';
const available = spawnSync(shell, ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.ToString()']).status === 0;
const harness = fileURLToPath(new URL('./windows-enrollment-harness.ps1', import.meta.url));
const agent = fileURLToPath(new URL('../clients/windows/HavenAgent.ps1', import.meta.url));

for (const [scenario, warning] of [
  ['retry', /Invalid enrollment key/],
  ['supabase-ref', /Accepted expected key/],
  ['supabase-url', /Accepted expected key/],
  ['supabase', /Supabase project URL/],
  ['invalid-saved', /Invalid enrollment key/],
  ['unreadable-saved', /saved enrollment key could not be read/],
  ['valid-saved', /Accepted expected key/],
]) {
  test(`Windows enrollment: ${scenario}`, { skip: !available && 'PowerShell is unavailable' }, () => {
    const localAppData = mkdtempSync(join(tmpdir(), 'haven-enrollment-'));
    try {
      const result = spawnSync(shell, ['-NoProfile', '-File', harness, scenario, agent], {
        encoding: 'utf8', env: { ...process.env, LOCALAPPDATA: localAppData, HAVEN_TEST_TOKEN: randomBytes(32).toString('base64url') },
      });
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, warning);
      assert.match(result.stdout, /Accepted expected key/);
    } finally { rmSync(localAppData, { recursive: true, force: true }); }
  });
}
