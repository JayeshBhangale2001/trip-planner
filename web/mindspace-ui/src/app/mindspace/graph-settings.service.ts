import { Injectable, effect, inject, signal } from '@angular/core';
import { VaultService } from './vault.service';
import { defaultGraphSettings, graphStorageKey, normalizeGraphSettings, parseGraphSettings, type GraphSettings } from './lib/graph-settings';

@Injectable({ providedIn: 'root' })
export class GraphSettingsService {
  private readonly vault = inject(VaultService);
  readonly state = signal<GraphSettings>(defaultGraphSettings());
  private loadedName = '\0';

  constructor() {
    effect(() => {
      const name = this.vault.name();
      if (name === this.loadedName) return;
      this.loadedName = name;
      this.state.set(name ? readSettings(name) : defaultGraphSettings());
    });
  }

  update(patch: Partial<GraphSettings>): void {
    const next = normalizeGraphSettings({ ...this.state(), ...patch });
    this.state.set(next);
    this.persist(next);
  }

  restore(): void {
    const next = defaultGraphSettings();
    this.state.set(next);
    this.persist(next);
  }

  private persist(settings: GraphSettings): void {
    const name = this.loadedName;
    if (!name || name === '\0') return;
    try {
      localStorage.setItem(graphStorageKey(name), JSON.stringify(settings));
    } catch {
      /* private mode and full storage still keep the in-memory settings */
    }
  }
}

function readSettings(name: string): GraphSettings {
  try {
    return parseGraphSettings(localStorage.getItem(graphStorageKey(name)));
  } catch {
    return defaultGraphSettings();
  }
}
