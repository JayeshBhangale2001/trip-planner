import { dirname, normalizePath } from './lib/paths';

export interface VaultFile {
  path: string;
  kind: 'file' | 'folder';
  size: number;
}

export interface VaultDriver {
  readonly kind: 'filesystem' | 'memory' | 'server';
  readonly name: string;
  readonly writable: boolean;
  list(): Promise<VaultFile[]>;
  read(path: string): Promise<Uint8Array>;
  write(path: string, data: Uint8Array): Promise<void>;
  create?(path:string,data:Uint8Array):Promise<void>;
  remove(path: string): Promise<void>;
  move(from: string, to: string): Promise<void>;
  mkdir(path: string): Promise<void>;
}

const SKIP = new Set(['.git', 'node_modules']);

export class MemoryDriver implements VaultDriver {
  readonly kind = 'memory' as const;
  private readonly folders = new Set<string>();

  constructor(
    readonly name: string,
    private readonly files: Map<string, Uint8Array>,
    readonly writable: boolean
  ) {
    for (const path of files.keys()) this.trackFolders(dirname(path));
  }

  async list(): Promise<VaultFile[]> {
    const entries: VaultFile[] = [...this.folders].map((path) => ({ path, kind: 'folder' as const, size: 0 }));
    for (const [path, bytes] of this.files) entries.push({ path, kind: 'file', size: bytes.byteLength });
    return entries;
  }

  async read(path: string): Promise<Uint8Array> {
    const data = this.files.get(path);
    if (!data) throw new Error(`Missing file: ${path}`);
    return data;
  }

  async create(path: string, data: Uint8Array): Promise<void> {
    this.assertWritable();
    const normal = normalizePath(path);
    if (this.files.has(normal) || this.folders.has(normal))
      throw Error('Destination already exists. Choose a new path.');
    await this.write(normal, data);
  }

  async write(path: string, data: Uint8Array): Promise<void> {
    this.assertWritable();
    this.files.set(normalizePath(path), data);
    this.trackFolders(dirname(path));
  }

  async remove(path: string): Promise<void> {
    this.assertWritable();
    const target = normalizePath(path);
    this.files.delete(target);
    for (const key of [...this.files.keys()]) {
      if (key.startsWith(`${target}/`)) this.files.delete(key);
    }
    for (const folder of [...this.folders]) {
      if (folder === target || folder.startsWith(`${target}/`)) this.folders.delete(folder);
    }
  }

  async move(from: string, to: string): Promise<void> {
    this.assertWritable();
    const source = normalizePath(from);
    const dest = normalizePath(to);
    if (this.files.has(source)) {
      const data = this.files.get(source)!;
      this.files.delete(source);
      await this.write(dest, data);
      return;
    }
    const prefix = `${source}/`;
    for (const [path, data] of [...this.files.entries()]) {
      if (!path.startsWith(prefix)) continue;
      this.files.delete(path);
      await this.write(dest + path.slice(source.length), data);
    }
    this.folders.delete(source);
    for (const folder of [...this.folders]) {
      if (folder.startsWith(prefix)) {
        this.folders.delete(folder);
        this.folders.add(dest + folder.slice(source.length));
      }
    }
  }

  async mkdir(path: string): Promise<void> {
    this.assertWritable();
    this.trackFolders(normalizePath(path));
  }

  private trackFolders(path: string): void {
    let current = normalizePath(path);
    while (current) {
      this.folders.add(current);
      current = dirname(current);
    }
  }

  private assertWritable(): void {
    if (!this.writable) throw new Error('This vault is read-only.');
  }
}

export class FileSystemDriver implements VaultDriver {
  readonly kind = 'filesystem' as const;
  readonly writable = true;

  constructor(readonly handle: FileSystemDirectoryHandle) {}

  get name(): string {
    return this.handle.name;
  }

  async list(): Promise<VaultFile[]> {
    const entries: VaultFile[] = [];
    await walk(this.handle, '', entries);
    return entries;
  }

  async read(path: string): Promise<Uint8Array> {
    const file = await (await this.fileHandle(path, false)).getFile();
    return new Uint8Array(await file.arrayBuffer());
  }

  async create(path: string, data: Uint8Array): Promise<void> {
    if (!navigator.locks)
      throw Error('Safe create-only promotion requires browser file locks. Use a server vault.');
    await navigator.locks.request('mindspace-create:' + this.name + ':' + path, async () => {
      try {
        await this.read(path);
        throw Error('Destination already exists. Choose a new path.');
      } catch (e) {
        if (!(e instanceof DOMException) || e.name !== 'NotFoundError') throw e;
      }
      await this.write(path, data);
    });
  }

  async write(path: string, data: Uint8Array): Promise<void> {
    const handle = await this.fileHandle(path, true);
    const writable = await handle.createWritable();
    await writable.write(new Uint8Array(data));
    await writable.close();
  }

  async remove(path: string): Promise<void> {
    const { dir, name } = await this.parent(path, false);
    await dir.removeEntry(name, { recursive: true });
  }

  async move(from: string, to: string): Promise<void> {
    const source = await this.entryHandle(from);
    const dest = await this.parent(to, true);
    const movable = source as FileSystemHandle & {
      move?: (dir: FileSystemDirectoryHandle, name?: string) => Promise<void>;
    };
    if (typeof movable.move === 'function') {
      await movable.move(dest.dir, dest.name);
      return;
    }
    if (source.kind === 'file') {
      const data = await this.read(from);
      await this.write(to, data);
      await this.remove(from);
      return;
    }
    await this.copyDirectory(source as FileSystemDirectoryHandle, from, to);
    await this.remove(from);
  }

  async mkdir(path: string): Promise<void> {
    await this.directory(normalizePath(path), true);
  }

  private async fileHandle(path: string, create: boolean): Promise<FileSystemFileHandle> {
    const { dir, name } = await this.parent(path, create);
    return dir.getFileHandle(name, { create });
  }

  private async parent(path: string, create: boolean): Promise<{ dir: FileSystemDirectoryHandle; name: string }> {
    const parts = normalizePath(path).split('/');
    const name = parts.pop();
    if (!name) throw new Error('Choose a file inside the vault.');
    return { dir: await this.directory(parts.join('/'), create), name };
  }

  private async directory(path: string, create: boolean): Promise<FileSystemDirectoryHandle> {
    let dir = this.handle;
    if (!path) return dir;
    for (const part of path.split('/')) {
      dir = await dir.getDirectoryHandle(part, { create });
    }
    return dir;
  }

  private async entryHandle(path: string): Promise<FileSystemHandle> {
    const { dir, name } = await this.parent(path, false);
    try {
      return await dir.getFileHandle(name);
    } catch {
      return await dir.getDirectoryHandle(name);
    }
  }

  private async copyDirectory(source: FileSystemDirectoryHandle, from: string, to: string): Promise<void> {
    await this.mkdir(to);
    for await (const [name, handle] of source.entries()) {
      const nextFrom = `${from}/${name}`;
      const nextTo = `${to}/${name}`;
      if (handle.kind === 'file') await this.write(nextTo, await this.read(nextFrom));
      else await this.copyDirectory(handle as FileSystemDirectoryHandle, nextFrom, nextTo);
    }
  }
}

async function walk(dir: FileSystemDirectoryHandle, prefix: string, into: VaultFile[]): Promise<void> {
  for await (const [name, handle] of dir.entries()) {
    if (SKIP.has(name)) continue;
    const path = prefix ? `${prefix}/${name}` : name;
    if (handle.kind === 'directory') {
      into.push({ path, kind: 'folder', size: 0 });
      await walk(handle as FileSystemDirectoryHandle, path, into);
    } else {
      const file = await (handle as FileSystemFileHandle).getFile();
      into.push({ path, kind: 'file', size: file.size });
    }
  }
}

export function commonRoot(paths: string[]): string {
  if (!paths.length) return '';
  const split = paths.map((path) => normalizePath(path).split('/'));
  const first = split[0] ?? [];
  if (first.length < 2) return '';
  const root = first[0] ?? '';
  if (!root || !split.every((parts) => parts[0] === root && parts.length > 1)) return '';
  return `${root}/`;
}
