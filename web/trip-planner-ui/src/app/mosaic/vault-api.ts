import { AuthService } from './auth.service';

export class VaultConflict extends Error {
  constructor(
    readonly path: string,
    readonly revision: number,
    readonly text: string
  ) {
    super('This file changed on the server.');
  }
}

export interface SnapshotFile {
  path: string;
  kind: 'file' | 'folder';
  revision: number;
  updatedAt: string;
  size: number;
  contentType?: string | null;
  text?: string | null;
  base64?: string | null;
  deleted?: boolean;
}

export interface Snapshot {
  id: string;
  name: string;
  revision: number;
  files: SnapshotFile[];
}

export interface Delta {
  revision: number;
  reset: boolean;
  files: SnapshotFile[];
}

export class VaultApi {
  constructor(private readonly auth: AuthService) {}

  snapshot(vault = 'Mosaic'): Promise<Snapshot> {
    return this.json(`/api/vault/snapshot?vault=${encodeURIComponent(vault)}`);
  }

  changes(since: number, vault = 'Mosaic'): Promise<Delta> {
    return this.json(`/api/vault/changes?vault=${encodeURIComponent(vault)}&since=${since}`);
  }

  async file(vault: string, path: string): Promise<{ revision: number; bytes: Uint8Array; type: string }> {
    const response = await this.send(`/api/vault/file?vault=${encodeURIComponent(vault)}&path=${encodeURIComponent(path)}`);
    const revision = Number(response.headers.get('X-Revision') ?? '0');
    return { revision, bytes: new Uint8Array(await response.arrayBuffer()), type: response.headers.get('content-type') ?? '' };
  }

  async put(vault: string, path: string, bytes: Uint8Array, type: string, expected?: number, force = false): Promise<{ revision: number }> {
    const headers: Record<string, string> = { 'Content-Type': type || 'application/octet-stream' };
    if (force) headers['X-Force'] = 'true';
    else if (expected) headers['If-Match'] = `"${expected}"`;
    const response = await this.send(`/api/vault/file?vault=${encodeURIComponent(vault)}&path=${encodeURIComponent(path)}`, {
      method: 'PUT',
      headers,
      body: bytes as unknown as BodyInit
    });
    if (response.status === 409) {
      const body = (await response.json()) as { revision?: number; text?: string };
      throw new VaultConflict(path, body.revision ?? 0, body.text ?? '');
    }
    return response.json() as Promise<{ revision: number }>;
  }

  async remove(vault: string, path: string): Promise<void> {
    await this.send(`/api/vault/file?vault=${encodeURIComponent(vault)}&path=${encodeURIComponent(path)}`, { method: 'DELETE' });
  }

  async move(vault: string, from: string, to: string): Promise<void> {
    await this.send(`/api/vault/move?vault=${encodeURIComponent(vault)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to })
    });
  }

  async mkdir(vault: string, path: string): Promise<void> {
    await this.send(`/api/vault/folder?vault=${encodeURIComponent(vault)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path })
    });
  }

  async exportZip(vault: string): Promise<Blob> {
    const response = await this.send(`/api/vault/export?vault=${encodeURIComponent(vault)}`);
    return response.blob();
  }

  async importZip(vault: string, bytes: Uint8Array): Promise<number> {
    const response = await this.send(`/api/vault/import?vault=${encodeURIComponent(vault)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/zip' },
      body: bytes as unknown as BodyInit
    });
    const body = (await response.json()) as { imported?: number };
    return body.imported ?? 0;
  }

  async session(): Promise<{ name: string; isAdmin: boolean }> {
    return this.json('/api/session');
  }

  private async json<T>(url: string): Promise<T> {
    const response = await this.send(url);
    return response.json() as Promise<T>;
  }

  private async send(url: string, init: RequestInit = {}): Promise<Response> {
    const token = this.auth.token();
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(url, { ...init, headers });
    if (response.status === 401) throw new Error('That token was not accepted. Use ADMIN_TOKEN or a personal access token.');
    if (response.status === 409) return response;
    if (!response.ok) {
      let title = `Request failed (${response.status}).`;
      try {
        const body = (await response.json()) as { title?: string };
        if (body.title) title = body.title;
      } catch {
        /* ignore */
      }
      throw new Error(title);
    }
    return response;
  }
}
