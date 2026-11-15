import { cpSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const samples = resolve(root, '../../samples');
const publicDir = resolve(root, 'public');
mkdirSync(publicDir, { recursive: true });

publish('welcome-vault', 'welcome-vault-manifest.json', 'Welcome');
publish('demo-vault', 'demo-vault-manifest.json', 'Himachal sample');

function publish(dirName, manifestName, displayName) {
  const src = resolve(samples, dirName);
  const dest = resolve(publicDir, dirName);
  cpSync(src, dest, { recursive: true });
  const files = walk(src).map((file) => relative(src, file).replaceAll('\\', '/')).filter((file) => !file.endsWith('/'));
  writeFileSync(resolve(publicDir, manifestName), JSON.stringify({ name: displayName, files }, null, 2));
}

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) files.push(...walk(path));
    else files.push(path);
  }
  return files;
}
