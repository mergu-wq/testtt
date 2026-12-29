import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = process.cwd();
const upstream = path.join(root, '.vercel-upstream');
const ref = process.env.NOBODY_REF || 'main';
if (!/^[A-Za-z0-9._/-]+$/.test(ref)) throw new Error('Invalid NOBODY_REF.');

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(command + ' failed with exit code ' + result.status);
}

await rm(upstream, { recursive: true, force: true });
await mkdir(upstream, { recursive: true });

const temp = await mkdtemp(path.join(tmpdir(), 'cincon-nobody-'));
const archive = path.join(temp, 'nobody.tar.gz');
try {
  const url = 'https://codeload.github.com/EddizEge/nobody/tar.gz/refs/heads/' + ref;
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error('Could not download Nobody source: HTTP ' + response.status);
  await BunlessWrite(archive, Buffer.from(await response.arrayBuffer()));
  run('tar', ['-xzf', archive, '--strip-components=1', '-C', upstream]);

  // Re-use the exact, tested overlay patcher against the fresh original source.
  const patcher = path.join(root, 'ci/apply-addon.mjs');
  const patch = spawnSync(process.execPath, [patcher], { cwd: root, stdio: 'inherit', env: { ...process.env, CINCON_UPSTREAM_DIR: upstream } });
  if (patch.error) throw patch.error;
  if (patch.status !== 0) throw new Error('Could not apply Cincon addon.');

  run('npm', ['ci'], upstream);
  run('npm', ['run', 'typecheck'], upstream);
  run('npm', ['run', 'build'], upstream);

  const output = path.join(root, 'dist');
  await rm(output, { recursive: true, force: true });
  await cp(path.join(upstream, 'dist'), output, { recursive: true });
  console.log('Cincon site prepared in dist/.');
} finally {
  await rm(temp, { recursive: true, force: true });
}

async function BunlessWrite(file, data) {
  const fs = await import('node:fs/promises');
  await fs.writeFile(file, data);
}
