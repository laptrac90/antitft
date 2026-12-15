import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const available = spawnSync('javac', ['-version']).status === 0 && spawnSync('java', ['-version']).status === 0;
test('Android selects the Haven session among multiple Set-Cookie headers', { skip: !available && 'JDK is unavailable' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'haven-cookie-'));
  try {
    const compile = spawnSync('javac', ['-d', dir, 'clients/android/app/src/main/java/com/haven/agent/SessionCookie.java', 'test/SessionCookieTest.java'], { cwd: root, encoding: 'utf8' });
    assert.equal(compile.status, 0, compile.stderr);
    const run = spawnSync('java', ['-cp', dir, 'com.haven.agent.SessionCookieTest'], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
