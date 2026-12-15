import { copyFile, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { webFiles } from '../web-assets.js';

const root = join(import.meta.dirname, '..');
const out = join(root, 'public');
await rm(out, { recursive: true, force: true });
for (const file of webFiles) {
  const target = join(out, file);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(join(root, file), target);
}
