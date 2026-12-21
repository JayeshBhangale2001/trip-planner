import type { ReminderInput, ReminderView } from './lib/reminders';
import type { AutomationInput, AutomationRun, AutomationView } from './lib/automations';
import { AuthService } from './auth.service';
import { resolveApiUrl } from './lib/server-config';

export class VaultRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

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
  displayName?: string;
  role?: VaultRole;
}

export interface Delta {
  revision: number;
  reset: boolean;
  files: SnapshotFile[];
}

export type VaultRole = 'owner' | 'editor' | 'viewer';

export interface VaultShares {
  members: { subject: string; email: string; role: VaultRole }[];
  invitations: { id: string; email: string; role: VaultRole; expiresAt: string }[];
}

export interface VaultSummary {
  id: string;
  name: string;
  revision: number;
  files: number;
  createdAt: string;
  displayName?: string;
  role?: VaultRole;
}

export interface UploadFilePayload {
  expectedRevision?: number;
  path: string;
  text?: string;
  base64?: string;
}

export interface UploadResult {
  imported: number;
  skipped: number;
  renamed: number;
  failed: number;
  files: { path: string; status: string; note?: string | null }[];
}

export const DEFAULT_VAULT = 'Mindspace';

export class VaultApi {
  constructor(private readonly auth: AuthService) {}

  snapshot(vault = DEFAULT_VAULT): Promise<Snapshot> {
    return this.json(`/api/vault/snapshot?vault=${encodeURIComponent(vault)}`);
  }

  changes(since: number, vault = DEFAULT_VAULT): Promise<Delta> {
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

  indexStatus(vault: string): Promise<{ state?: string; files?: number; stale?: boolean; issues?: string[] }> {
    return this.json(`/api/vault/index?vault=${encodeURIComponent(vault)}`);
  }

  previewCalculation(vault: string, body: { source: string; inputsJson: string; inputNames: string; clock: string; seed: number }, signal?: AbortSignal): Promise<{ ok: boolean; kind: string; value?: string | null; detail?: string | null; fingerprint: string; runtime: string }> {
    return this.send(`/api/vault/calculations/preview?vault=${encodeURIComponent(vault)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal
    }).then((response) => response.json());
  }

  jsPrototype(vault: string): Promise<{ authorSource: boolean; contained: boolean; fixtures: { name: string; ok: boolean; kind: string; value?: string | null }[] }> {
    return this.json(`/api/vault/js-prototype?vault=${encodeURIComponent(vault)}`);
  }

  commands(vault: string): Promise<{ key: string; replayed?: boolean; files?: { path: string; revision: number }[] }[]> {
    return this.json(`/api/vault/commands?vault=${encodeURIComponent(vault)}`);
  }

  trash(vault: string): Promise<{ path: string; originalPath: string; revision: number; publicId?: string }[]> {
    return this.json(`/api/vault/trash?vault=${encodeURIComponent(vault)}`);
  }

  submitCommand(vault: string, key: string, operations: { kind: string; path: string; text?: string; expectedRevision?: number }[]): Promise<unknown> {
    return this.content(`vault/commands?vault=${encodeURIComponent(vault)}`, { key, operations });
  }

  indexAction(vault: string, action: 'rebuild' | 'recover'): Promise<{ state?: string; files?: number; stale?: boolean; issues?: string[] }> {
    return this.send(`/api/vault/index/${action}?vault=${encodeURIComponent(vault)}`, { method: 'POST' }).then((response) => response.json());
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

  async session(): Promise<{ name: string; isAdmin: boolean; account?: boolean; accountId?: string | null }> {
    return this.json('/api/session');
  }

  listVaults(): Promise<VaultSummary[]> {
    return this.json('/api/vaults');
  }

  createVault(name: string, template: 'empty' | 'welcome'): Promise<VaultSummary> {
    return this.sendJson('/api/vaults', { name, template });
  }

  renameVault(from: string, to: string): Promise<VaultSummary> {
    return this.sendJson('/api/vaults/rename', { from, to });
  }

  async deleteVault(name: string): Promise<void> {
    await this.send(`/api/vaults?name=${encodeURIComponent(name)}&confirm=true`, { method: 'DELETE' });
  }

  importFiles(vault: string, body: { folder?: string; conflict: string; includeHidden: boolean; files: UploadFilePayload[] }): Promise<UploadResult> {
    return this.sendJson('/api/vault/files', { vault, ...body });
  }

  shares(vault: string): Promise<VaultShares> {
    return this.json(`/api/vault/sharing?vault=${encodeURIComponent(vault)}`);
  }

  invite(vault: string, email: string, role: 'viewer' | 'editor'): Promise<{ code: string; expiresAt: string }> {
    return this.sendJson('/api/vault/sharing/invites', { vault, email, role });
  }

  acceptInvite(code: string): Promise<{ name: string; displayName?: string }> {
    return this.sendJson('/api/vault/sharing/accept', { code });
  }

  async revokeShare(vault: string, kind: 'invites' | 'members', id: string): Promise<void> {
    await this.send(`/api/vault/sharing/${kind}/${encodeURIComponent(id)}?vault=${encodeURIComponent(vault)}`, { method: 'DELETE' });
  }

  connectors(): Promise<{
    connector: string; label: string; configured: boolean; delivery: string;
    version?: number;
    capabilities?: { id: string; kind: string; effect: string; requiresAuthorization: boolean }[];
    triggers?: { id: string; kind: string; effect: string; requiresAuthorization: boolean }[];
    grantedActions?: string[]; rateLimitPerMinute?: number;
  }[]> {
    return this.json('/api/connectors');
  }
  saveConnector(secret: string): Promise<{ configured: boolean }> {
    return this.sendJson('/api/connectors/mock', { secret });
  }
  async disconnectConnector(): Promise<void> {
    await this.send('/api/connectors/mock', { method: 'DELETE' });
  }
  invokeConnector(action?: string): Promise<{ ok: boolean; secretLength: number; detail: string; action?: string; effect?: string; errorCode?: string }> {
    return this.sendJson('/api/connectors/mock/invoke', action ? { action } : {});
  }
  grantConnector(action: string): Promise<{ granted: boolean }> {
    return this.sendJson('/api/connectors/mock/grants', { action });
  }
  async revokeConnector(action: string): Promise<void> {
    await this.send(`/api/connectors/mock/grants/${encodeURIComponent(action)}`, { method: 'DELETE' });
  }
  invokeConnectorFor(connector: string, action: string, payload: Record<string, unknown> = {}): Promise<{ ok: boolean; detail: string; action?: string; effect?: string; errorCode?: string; data?: unknown }> {
    return this.sendJson(`/api/connectors/${encodeURIComponent(connector)}/invoke`, { action, payload });
  }
  saveConnectorFor(connector: string, secret: string): Promise<{ configured: boolean }> {
    return this.sendJson(`/api/connectors/${encodeURIComponent(connector)}`, { secret });
  }
  async disconnectConnectorFor(connector: string): Promise<void> {
    await this.send(`/api/connectors/${encodeURIComponent(connector)}`, { method: 'DELETE' });
  }
  grantConnectorFor(connector: string, action: string): Promise<{ granted: boolean }> {
    return this.sendJson(`/api/connectors/${encodeURIComponent(connector)}/grants`, { action });
  }
  async revokeConnectorFor(connector: string, action: string): Promise<void> {
    await this.send(`/api/connectors/${encodeURIComponent(connector)}/grants/${encodeURIComponent(action)}`, { method: 'DELETE' });
  }
  reminders(vault: string): Promise<Omit<ReminderView, 'vault'>[]> {
    return this.json(`/api/reminders?vault=${encodeURIComponent(vault)}`);
  }
  saveReminder(vault: string, input: ReminderInput, id?: string, revision?: number): Promise<unknown> {
    return this.sendJson(`/api/reminders?vault=${encodeURIComponent(vault)}`, { input, id, revision });
  }
  setReminderEnabled(vault: string, id: string, enabled: boolean, revision: number): Promise<unknown> {
    return this.sendJson(`/api/reminders/${id}/enabled?vault=${encodeURIComponent(vault)}`, { enabled, revision });
  }
  reminderRuns(vault: string): Promise<{ occurrence: string; outcome: string; createdAt: string }[]> {
    return this.json(`/api/reminders/runs?vault=${encodeURIComponent(vault)}`);
  }
  async dismissReminder(vault: string, id: string, through: string): Promise<void> {
    await this.send(`/api/reminders/${id}/dismiss?vault=${encodeURIComponent(vault)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ through }) });
  }
  async deleteReminder(vault: string, id: string): Promise<void> {
    await this.send(`/api/reminders/${id}?vault=${encodeURIComponent(vault)}`, { method: 'DELETE' });
  }
  automations(vault: string): Promise<AutomationView[]> {
    return this.json(`/api/automations?vault=${encodeURIComponent(vault)}`);
  }
  saveAutomation(vault: string, input: AutomationInput, id?: string, revision?: number): Promise<unknown> {
    return this.sendJson(`/api/automations?vault=${encodeURIComponent(vault)}`, { input, id, revision });
  }
  setAutomationEnabled(vault: string, id: string, enabled: boolean, revision: number): Promise<unknown> {
    return this.sendJson(`/api/automations/${id}/enabled?vault=${encodeURIComponent(vault)}`, { enabled, revision });
  }
  runDueAutomations(vault: string): Promise<AutomationRun[]> {
    return this.sendJson(`/api/automations/run-due?vault=${encodeURIComponent(vault)}`, {});
  }
  automationRuns(vault: string): Promise<AutomationRun[]> {
    return this.json(`/api/automations/runs?vault=${encodeURIComponent(vault)}`);
  }
  retryAutomationRun(vault: string, runId: string): Promise<unknown> {
    return this.sendJson(`/api/automations/runs/${runId}/retry?vault=${encodeURIComponent(vault)}`, {});
  }
  cancelAutomationRun(vault: string, runId: string): Promise<unknown> {
    return this.sendJson(`/api/automations/runs/${runId}/cancel?vault=${encodeURIComponent(vault)}`, {});
  }
  async deleteAutomation(vault: string, id: string): Promise<void> {
    await this.send(`/api/automations/${id}?vault=${encodeURIComponent(vault)}`, { method: 'DELETE' });
  }

  lookupBarcode(code: string): Promise<{
    found: boolean;
    barcode: string;
    attribution?: string;
    product?: {
      name: string;
      brand?: string;
      source: 'off';
      sourceId: string;
      incomplete?: boolean;
      missingNutrients?: string[];
      basis: 'per_100_g' | 'per_100_ml';
      calories: number;
      protein: number;
      carbs: number;
      fat: number;
      servingLabel?: string | null;
      servingGrams?: number | null;
    };
  }> {
    return this.json(`/api/fitness/barcode/${encodeURIComponent(code)}`);
  }

  searchUsda(query: string): Promise<{
    available: boolean;
    results: {
      name: string;
      brand?: string;
      source: 'usda';
      sourceId: string;
      basis: 'per_100_g' | 'per_100_ml';
      calories: number;
      protein: number;
      carbs: number;
      fat: number;
    }[];
  }> {
    return this.json(`/api/fitness/usda/search?query=${encodeURIComponent(query)}`);
  }

  async content<T>(route:string, body?:unknown, method='POST'):Promise<T> {
    const response=await this.send('/api/'+route,body===undefined?{}:{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!response.ok){let detail='The source or map changed. Preview again before saving.';try{const problem=await response.json() as {title?:string};if(problem.title)detail=problem.title;}catch{}throw new VaultRequestError(response.status,detail);}
    return response.json() as Promise<T>;
  }

  private sendJson<T>(url: string, body: unknown): Promise<T> {
    return this.send(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then((response) => response.json() as Promise<T>);
  }

  private async json<T>(url: string): Promise<T> {
    const response = await this.send(url);
    return response.json() as Promise<T>;
  }

  private async send(url: string, init: RequestInit = {}): Promise<Response> {
    const endpoint = resolveApiUrl(url);
    const token = await this.auth.getToken();
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    let response = await fetch(endpoint, { ...init, headers });
    if (response.status === 401 && await this.auth.renew(token)) {
      headers.set('Authorization', `Bearer ${this.auth.token()}`);
      response = await fetch(endpoint, { ...init, headers });
    }
    if (response.status === 401) throw new VaultRequestError(401, 'Sign in again or use an active server token.');
    if (response.status === 409) return response;
    if (!response.ok) {
      let title = `Request failed (${response.status}).`;
      try {
        const body = (await response.json()) as { title?: string };
        if (body.title) title = body.title;
      } catch {
        /* ignore */
      }
      throw new VaultRequestError(response.status, title);
    }
    return response;
  }
}
