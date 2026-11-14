import { cpSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const samples = resolve(root, '../../samples');
cpSync(resolve(samples, 'demo-vault'), resolve(root, 'public/demo-vault'), { recursive: true });
cpSync(resolve(samples, 'demo-vault-manifest.json'), resolve(root, 'public/demo-vault-manifest.json'));
