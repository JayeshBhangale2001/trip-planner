import { mimeType } from './lib/paths';
import { type VaultDriver, type VaultFile } from './drivers';
import { VaultApi, VaultConflict, type Snapshot, type SnapshotFile } from './vault-api';

export class ServerDriver implements VaultDriver {
  readonly kind = 'server' as const;
  readonly writable: boolean;
  readonly name: string;
  readonly vaultId?: string;
  vaultName: string;
  vaultRevision = 0;
  force = false;
  private readonly cache = new Map<string, Uint8Array>();
  private readonly revisions = new Map<string, number>();
  private listed: VaultFile[] = [];

  constructor(
    private readonly api: VaultApi,
    vaultName: string,
    snapshot?: Snapshot
  ) {
    this.vaultId = snapshot?.id;
    this.vaultName = snapshot?.name || vaultName;
    this.writable = snapshot?.role !== 'viewer';
    this.name = snapshot?.name || vaultName;
    if (snapshot) this.applySnapshot(snapshot);
  }

  async list(): Promise<VaultFile[]> {
    return this.listed;
  }

  async read(path: string): Promise<Uint8Array> {
    const cached = this.cache.get(path);
    if (cached) return cached;
    const file = await this.api.file(this.vaultName, path);
    this.cache.set(path, file.bytes);
    this.revisions.set(path, file.revision);
    return file.bytes;
  }

  async write(path: string, data: Uint8Array): Promise<void> {
    const expected = this.revisions.get(path);
    const saved = await this.api.put(this.vaultName, path, data, mimeType(path), expected, this.force);
    this.force = false;
    this.cache.set(path, data);
    this.revisions.set(path, saved.revision);
    if (!this.listed.some((file) => file.path === path)) {
      this.listed = [...this.listed, { path, kind: 'file', size: data.byteLength }];
    }
  }

  async remove(path: string): Promise<void> {
    await this.api.remove(this.vaultName, path);
    for (const key of [...this.cache.keys()]) {
      if (key === path || key.startsWith(`${path}/`)) this.cache.delete(key);
    }
    this.listed = this.listed.filter((file) => file.path !== path && !file.path.startsWith(`${path}/`));
  }

  async move(from: string, to: string): Promise<void> {
    await this.api.move(this.vaultName, from, to);
  }

  async mkdir(path: string): Promise<void> {
    await this.api.mkdir(this.vaultName, path);
    if (!this.listed.some((file) => file.path === path)) this.listed = [...this.listed, { path, kind: 'folder', size: 0 }];
  }

  listedFiles(): VaultFile[] {
    return this.listed;
  }

  applySnapshot(snapshot: Snapshot): void {
    this.vaultRevision = snapshot.revision;
    this.listed = snapshot.files.filter((file) => !file.deleted).map(toVaultFile);
    this.cache.clear();
    this.revisions.clear();
    for (const file of snapshot.files) this.remember(file);
  }

  applyDelta(files: SnapshotFile[], revision: number): void {
    this.vaultRevision = revision;
    let listed = this.listed.slice();
    for (const file of files) {
      if (file.deleted) {
        listed = listed.filter((item) => item.path !== file.path && !item.path.startsWith(`${file.path}/`));
        this.cache.delete(file.path);
        this.revisions.delete(file.path);
        continue;
      }
      this.remember(file);
      listed = listed.filter((item) => item.path !== file.path);
      listed.push(toVaultFile(file));
    }
    this.listed = listed;
  }

  revision(path: string): number {
    return this.revisions.get(path) ?? 0;
  }

  accept(path: string, revision: number, text: string): void {
    this.revisions.set(path, revision);
    const data=new TextEncoder().encode(text);
    this.cache.set(path,data);
    this.listed=this.listed.some(file=>file.path===path)?this.listed.map(file=>file.path===path?{...file,size:data.byteLength}:file):[...this.listed,{path,kind:'file',size:data.byteLength}];
  }

  private remember(file: SnapshotFile): void {
    if (file.deleted) return;
    this.revisions.set(file.path, file.revision);
    if (file.text != null) this.cache.set(file.path, new TextEncoder().encode(file.text));
    else if (file.base64) this.cache.set(file.path, decodeBase64(file.base64));
  }
}

function toVaultFile(file: SnapshotFile): VaultFile {
  return { path: file.path, kind: file.kind === 'folder' ? 'folder' : 'file', size: file.size ?? 0 };
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export { VaultConflict };
