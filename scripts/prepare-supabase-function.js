import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const shared = join(root, 'supabase', 'functions', '_shared');
await mkdir(shared, { recursive: true });
for (const name of ['core.js', 'postgres.js']) {
  await copyFile(join(root, 'management', name), join(shared, name));
}
