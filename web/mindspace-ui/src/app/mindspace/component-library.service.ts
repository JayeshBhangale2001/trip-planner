import { computed, effect, inject, Injectable } from '@angular/core';
import { VaultService } from './vault.service';
import { VaultApi } from './vault-api';
import { AuthService } from './auth.service';
import {
  componentRegistry,
  createLibraryComponent,
  isComponentDefinitionPath,
  newComponentInstance,
  parseComponentFile,
  publishLibraryComponent,
  type LibraryComponent,
  type ComponentInstance,
  type ComponentDraft,
} from './lib/component-library';
@Injectable({ providedIn: 'root' })
export class ComponentLibraryService {
  private readonly vault = inject(VaultService);
  private readonly auth = inject(AuthService);
  private readonly api = new VaultApi(this.auth);
  readonly drafts = new Map<string, ComponentDraft>();
  draftKey(path: string): string {
    return this.auth.contextId() + ':' + this.vault.contextId() + ':' + path;
  }
  constructor() {
    effect(() => {
      this.auth.contextId();
      this.vault.contextId();
      this.drafts.clear();
    });
  }
  readonly registry = computed(() =>
    componentRegistry(
      Object.fromEntries(
        this.vault
          .filePaths()
          .filter(isComponentDefinitionPath)
          .map((path) => [path, this.vault.text(path)]),
      ),
    ),
  );
  async save(
    path: string,
    file: LibraryComponent | ComponentInstance,
    revision?: number,
  ): Promise<void> {
    if (!this.vault.writable()) throw Error('This vault is read-only.');
    const context = this.vault.contextId(),
      account = this.auth.contextId();
    const source = JSON.stringify(parseComponentFile(JSON.stringify(file)), null, 2);
    if (this.vault.kind() === 'server') {
      const result = await this.api.content<{ path: string; revision: number; source: string }>(
        'components/write',
        { path, source, expectedRevision: revision, vault: this.vault.name() },
      );
      if (context !== this.vault.contextId() || account !== this.auth.contextId())
        throw Error('The active account or vault changed.');
      this.vault.discardDraft(path);
      this.vault.acceptCreatedText(result.path, result.source, result.revision, context);
    } else if (revision === undefined) await this.vault.createOnlyFile(path, source);
    else {
      const current = parseComponentFile(this.vault.text(path));
      if (file.id !== current.id || file.kind !== current.kind)
        throw Error('Component identity changed.');
      if (
        current.kind === 'mindspace-component' &&
        file.kind === 'mindspace-component' &&
        current.version !== file.version
      )
        throw Error('Component changed. Reload before publishing.');
      const next =
        current.kind === 'mindspace-component' && file.kind === 'mindspace-component'
          ? publishLibraryComponent(current, file)
          : file;
      await this.vault.writeText(path, JSON.stringify(next, null, 2), 'component-library');
      if (this.vault.text(path) !== JSON.stringify(next, null, 2))
        throw Error('Could not save. Your draft is retained.');
      this.vault.discardDraft(path);
    }
  }
  async create(starter = 'metric'): Promise<string> {
    const id = crypto.randomUUID(),
      path = `Components/Component ${id.slice(0, 8)}.component.json`;
    await this.save(
      path,
      createLibraryComponent(id, starter === 'action' ? 'Action card' : 'Metric card', starter),
    );
    return path;
  }
  async createInstance(definition: LibraryComponent): Promise<string> {
    const id = crypto.randomUUID(),
      path = `Components/Instance ${id.slice(0, 8)}.component-instance.json`;
    await this.save(path, newComponentInstance(id, definition.id));
    return path;
  }
}
