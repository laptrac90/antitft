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
test('Windows retries a failed command claim without executing a successfully claimed command twice', { skip: !available && 'PowerShell is unavailable' }, () => {
  const localAppData = mkdtempSync(join(tmpdir(), 'haven-command-'));
  try {
    const result = spawnSync(shell, ['-NoProfile', '-File', fileURLToPath(new URL('./windows-command-retry-harness.ps1', import.meta.url)), fileURLToPath(new URL('../clients/windows/HavenAgent.ps1', import.meta.url))], {
      encoding: 'utf8', env: { ...process.env, LOCALAPPDATA: localAppData, HAVEN_TEST_TOKEN: randomBytes(32).toString('base64url') },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Retried failed claim and reported only once/);
  } finally { rmSync(localAppData, { recursive: true, force: true }); }
});
