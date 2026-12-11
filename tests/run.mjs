import { build } from 'esbuild';
import { readdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const directory = await mkdtemp(join(tmpdir(), 'character-base-tests-'));
let failed = false;
try {
  for (const file of (await readdir('tests')).filter((f) => f.endsWith('.test.ts')).sort()) {
    const outfile = join(directory, file.replace(/\.ts$/, '.cjs'));
    await build({ entryPoints: [join('tests', file)], outfile, bundle: true, platform: 'node', format: 'cjs',
      define: { __APP_VERSION__: '"1.2.0"', 'import.meta.env.DEV': 'true' }, logLevel: 'error' });
    const result = spawnSync(process.execPath, [outfile], { stdio: 'inherit' });
    if (result.status !== 0) failed = true;
  }
} finally { await rm(directory, { recursive: true, force: true }); }
process.exitCode = failed ? 1 : 0;
