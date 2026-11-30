import { Component, DestroyRef, ElementRef, computed, effect, inject, input, signal } from '@angular/core';
import { AppCommandService } from './app-command.service';
import { VaultService } from './vault.service';
import {
  STYLE_PATH,
  builtinStyles,
  normalizeVaultStyles,
  parseVaultStyles,
  resolvePageStyle,
  type Scheme,
  type VaultStyles,
} from './lib/app-styles';
import { previewPath, previewSnapshot } from './lib/app-preview';

@Component({
  selector: 'app-style-editor',
  template: `
    <form class="style-editor" aria-label="Vault and page styles" (submit)="save($event)">
      <h2>{{ path() ? 'Page styles' : 'Vault styles' }}</h2>
      <p class="quiet">
        Ordinary fields edit design tokens. JSON is an advanced replacement. A missing style file leaves the current appearance unchanged.
      </p>
      @if (path()) {
        <label class="check"
          ><input name="page" type="checkbox" [checked]="pageOverride()" [disabled]="locked()" (change)="pageOverride.set($any($event.target).checked)" />
          Style this page separately</label
        >
      }
      <label
        >Color scheme
        <select name="scheme" [disabled]="locked()" aria-label="Style color scheme" [value]="scheme()">
          @if (path()) { <option value="inherit" [selected]="scheme() === 'inherit'">Follow the vault</option> }
          <option value="system" [selected]="scheme() === 'system'">Follow light or dark</option>
          <option value="light" [selected]="scheme() === 'light'">Light</option>
          <option value="dark" [selected]="scheme() === 'dark'">Dark</option>
        </select>
      </label>
      <label
        >Font scale
        <select name="font" [disabled]="locked()" aria-label="Font scale" [value]="styles().fontScale">
          <option value="small" [selected]="styles().fontScale === 'small'">Small</option>
          <option value="body" [selected]="styles().fontScale === 'body'">Body</option>
          <option value="large" [selected]="styles().fontScale === 'large'">Large</option>
        </select>
      </label>
      <label>Corner radius<input name="radius" type="number" min="0" max="24" [disabled]="locked()" aria-label="Corner radius" [value]="styles().radius" /></label>
      <label>Spacing<input name="space" type="number" min="4" max="24" [disabled]="locked()" aria-label="Spacing" [value]="styles().space" /></label>
      <fieldset>
        <legend>Light and dark tokens</legend>
        <label>Light text<input name="lightInk" [disabled]="locked()" aria-label="Light text color" [value]="styles().light.ink" /></label>
        <label>Light background<input name="lightBackground" [disabled]="locked()" aria-label="Light background color" [value]="styles().light.background" /></label>
        <label>Light accent<input name="lightAccent" [disabled]="locked()" aria-label="Light accent color" [value]="styles().light.accent" /></label>
        <label>Dark text<input name="darkInk" [disabled]="locked()" aria-label="Dark text color" [value]="styles().dark.ink" /></label>
        <label>Dark background<input name="darkBackground" [disabled]="locked()" aria-label="Dark background color" [value]="styles().dark.background" /></label>
        <label>Dark accent<input name="darkAccent" [disabled]="locked()" aria-label="Dark accent color" [value]="styles().dark.accent" /></label>
      </fieldset>
      <details>
        <summary>Style JSON</summary>
        <label>Advanced style JSON<textarea name="json" aria-label="Style JSON" [disabled]="locked()" rows="8" placeholder="Paste a full mindspace-styles document"></textarea></label>
      </details>
      @if (message()) { <p role="alert">{{ message() }}</p> }
      @if (path()) {
        <section aria-label="Published page preview" class="page-preview">
          <p>This page preview is read-only and is not shared.</p>
          <div data-page-preview="desktop">Desktop frame</div>
          <div data-page-preview="phone">Phone frame</div>
          <button type="button" [disabled]="locked()" (click)="sharePage()">Create page share snapshot</button>
        </section>
      }
      <div class="style-actions">
        <button type="submit" class="primary" [disabled]="locked()">Save styles</button>
        <button type="button" [disabled]="locked() || commands.undoKey() !== savedKey()" (click)="undo()">Undo style save</button>
      </div>
    </form>
  `,
  styles: `
    .style-editor { display: grid; gap: 10px; min-width: 0; }
    .style-editor h2 { margin: 0; font-size: 1.05rem; }
    .style-editor label, .style-editor fieldset { display: grid; gap: 4px; min-width: 0; }
    .style-editor input, .style-editor select, .style-editor textarea { min-height: 44px; width: 100%; max-width: 100%; }
    .style-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .check { display: flex !important; align-items: center; gap: 8px; }
    .check input { width: auto; }
    .page-preview { display: grid; gap: 8px; }
    .page-preview [data-page-preview='desktop'] { min-height: 80px; border: 4px solid var(--ink, #152c32); padding: 8px; }
    .page-preview [data-page-preview='phone'] { width: min(360px, 100%); height: 160px; overflow: auto; border: 4px solid var(--ink, #152c32); padding: 8px; box-sizing: border-box; }
  `,
})
export class StyleEditorComponent {
  readonly path = input<string | null>(null);
  protected readonly vault = inject(VaultService);
  protected readonly commands = inject(AppCommandService);
  protected readonly pageOverride = signal(false);
  private readonly localMessage = signal('');
  protected readonly savedKey = signal('');
  protected readonly styles = computed(() => {
    this.vault.texts();
    const text = this.vault.text(STYLE_PATH);
    if (!text.trim()) return builtinStyles();
    try {
      return parseVaultStyles(text);
    } catch {
      return builtinStyles();
    }
  });
  protected readonly scheme = computed(() => {
    const path = this.path();
    const page = path ? this.styles().pages?.[path]?.colorScheme : undefined;
    return page ?? (path ? 'inherit' : this.styles().colorScheme);
  });
  constructor() {
    effect(() => {
      const path = this.path();
      this.pageOverride.set(!!path && !!this.styles().pages?.[path]);
    });
  }
  protected message() {
    return this.localMessage() || this.commands.error();
  }
  protected locked() {
    return !this.vault.writable() || this.vault.kind() !== 'server' || this.commands.busy() || !!this.commands.pending();
  }
  protected async save(event: Event) {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const json = String(data.get('json') ?? '').trim();
    this.localMessage.set('');
    try {
      const base = json ? parseVaultStyles(json) : this.fromFields(data);
      const path = this.path();
      if (path) {
        base.pages ??= {};
        if (data.get('page') === 'on') {
          const scheme = String(data.get('scheme') || 'inherit');
          base.pages[path] = {
            colorScheme: scheme === 'system' ? 'inherit' : (scheme as 'inherit' | Scheme),
            light: {
              ink: String(data.get('lightInk') || base.light.ink),
              background: String(data.get('lightBackground') || base.light.background),
              accent: String(data.get('lightAccent') || base.light.accent),
            },
            dark: {
              ink: String(data.get('darkInk') || base.dark.ink),
              background: String(data.get('darkBackground') || base.dark.background),
              accent: String(data.get('darkAccent') || base.dark.accent),
            },
          };
        } else delete base.pages[path];
        if (!Object.keys(base.pages).length) delete base.pages;
      }
      const text = normalizeVaultStyles(JSON.stringify(base));
      const existing = this.vault.text(STYLE_PATH);
      await this.commands.run([
        existing
          ? { kind: 'update', path: STYLE_PATH, text, expectedRevision: this.vault.revision(STYLE_PATH) }
          : { kind: 'create', path: STYLE_PATH, text },
      ]);
      this.savedKey.set(this.commands.undoKey());
    } catch (e) {
      this.localMessage.set((e as Error).message);
    }
  }
  protected undo() {
    void this.commands.undo();
  }
  protected async sharePage() {
    const path = this.path();
    if (!path) return;
    this.localMessage.set('');
    try {
      const id = 'page-' + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
      const text = previewSnapshot({
        id,
        now: new Date().toISOString(),
        share: true,
        target: 'page',
        path,
        source: this.vault.text(path),
        styles: this.vault.text(STYLE_PATH),
        hostScheme: document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light',
      });
      await this.commands.run([{ kind: 'create', path: previewPath(id), text }]);
      this.savedKey.set(this.commands.undoKey());
    } catch (e) {
      this.localMessage.set((e as Error).message);
    }
  }
  private fromFields(data: FormData): VaultStyles {
    const styles = structuredClone(this.styles());
    if (!this.path()) {
      const scheme = String(data.get('scheme') || styles.colorScheme);
      styles.colorScheme = (scheme === 'inherit' ? 'system' : scheme) as VaultStyles['colorScheme'];
      styles.fontScale = String(data.get('font') || styles.fontScale) as VaultStyles['fontScale'];
      styles.radius = Number(data.get('radius') || styles.radius);
      styles.space = Number(data.get('space') || styles.space);
      styles.light = { ...styles.light, ink: String(data.get('lightInk') || styles.light.ink), background: String(data.get('lightBackground') || styles.light.background), accent: String(data.get('lightAccent') || styles.light.accent) };
      styles.dark = { ...styles.dark, ink: String(data.get('darkInk') || styles.dark.ink), background: String(data.get('darkBackground') || styles.dark.background), accent: String(data.get('darkAccent') || styles.dark.accent) };
    }
    return styles;
  }
}

@Component({
  selector: 'app-page-style',
  template: '<ng-content />',
  styles: `
    :host { display: block; min-width: 0; }
    :host([data-page-style]) { background: var(--page-bg); color: var(--page-ink); font-size: calc(16px * var(--page-font-scale, 1)); }
    :host([data-page-style]) :focus-visible { outline-color: var(--page-focus); }
  `,
})
export class PageStyleComponent {
  readonly path = input.required<string>();
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly vault = inject(VaultService);
  private applied: string[] = [];
  constructor() {
    const theme = new MutationObserver(() => this.paint());
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    inject(DestroyRef).onDestroy(() => theme.disconnect());
    effect(() => {
      this.vault.texts();
      this.path();
      this.paint();
    });
  }
  private paint() {
    const el = this.host.nativeElement;
    const path = this.path();
    if (!/\.(?:md|mindpage\.json)$/i.test(path)) return this.clear(el);
    try {
      const host = (document.documentElement.dataset['theme'] === 'light' ? 'light' : 'dark') as Scheme;
      const resolved = resolvePageStyle(this.vault.text(STYLE_PATH), path, host);
      if (!resolved) return this.clear(el);
      this.clear(el);
      el.dataset['pageStyle'] = resolved.scheme;
      this.applied = Object.keys(resolved.vars);
      for (const [key, value] of Object.entries(resolved.vars)) el.style.setProperty(key, value);
    } catch {
      this.clear(el);
    }
  }
  private clear(el: HTMLElement) {
    delete el.dataset['pageStyle'];
    for (const key of this.applied) el.style.removeProperty(key);
    this.applied = [];
  }
}
