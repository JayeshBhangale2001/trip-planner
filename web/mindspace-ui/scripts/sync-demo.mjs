import { cpSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const samples = resolve(root, '../../samples');
const publicDir = resolve(root, 'public');
mkdirSync(publicDir, { recursive: true });

const src = resolve(samples, 'welcome-vault');
const dest = resolve(publicDir, 'welcome-vault');
cpSync(src, dest, { recursive: true });
const files = walk(src).map((file) => relative(src, file).replaceAll('\\', '/')).filter((file) => !file.endsWith('/'));
writeFileSync(resolve(publicDir, 'welcome-vault-manifest.json'), JSON.stringify({ name: 'Welcome', files }, null, 2));

function walk(dir) {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) found.push(...walk(path));
    else found.push(path);
  }
  return found;
}
