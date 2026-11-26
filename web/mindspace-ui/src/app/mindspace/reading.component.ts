import { mountComponentFile } from './component-mount';
import { readTableLayouts } from './lib/document-table-layout';
import { splitFrontmatter } from './lib/frontmatter';
import { mountDatabase } from './database-mount';
import { isDatabasePath } from './lib/database';
import {
  ApplicationRef,
  EnvironmentInjector,
  DestroyRef,
  Component,
  ElementRef,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { isImagePath } from './lib/paths';
import { linkedPaths, renderMarkdown, slugify, toggleTask } from './lib/markdown';
import { VaultService } from './vault.service';

@Component({
  selector: 'app-reading',
  template: `
    <article
      class="markdown-rendered reading"
      data-testid="note-view"
      [innerHTML]="html()"
      (click)="onClick($event)"
    ></article>
  `,
})
export class ReadingComponent {
  readonly path = input.required<string>();
  readonly content = input<string | null>(null);
  readonly readonly = input(false);
  readonly heading = input<string | undefined>(undefined);
  readonly openLink = output<{
    target: string;
    path?: string;
    heading?: string;
    newTab?: boolean;
  }>();

  private readonly vault = inject(VaultService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  protected readonly html = signal<SafeHtml>('');
  private generation = 0;
  private mounted: (() => void)[] = [];
  private signature = '';
  private readonly appRef = inject(ApplicationRef);
  private readonly environment = inject(EnvironmentInjector);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.mounted.forEach((destroy) => destroy()));
    effect(() => {
      const path = this.path();
      const text = this.content() ?? this.vault.text(path);
      const files = this.vault.filePaths();
      const focus = this.heading();
      const signature = JSON.stringify([
        path,
        text,
        focus,
        files,
        linkedPaths(text, files)
          .filter((p) => !isDatabasePath(p))
          .map((p) => this.vault.text(p)),
      ]);
      if (this.signature === signature) return;
      this.signature = signature;
      const generation = ++this.generation;
      void this.paint(path, text, files, focus, generation);
    });
  }

  protected onClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const box = target.closest('input.task-box');
    if (box instanceof HTMLInputElement) {
      if (this.readonly()) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      const index = Number(box.dataset['task'] ?? '-1');
      if (index < 0) return;
      const next = toggleTask(this.vault.text(this.path()), index);
      void this.vault.writeText(this.path(), next, 'reading');
      return;
    }
    const link = target.closest('a.internal-link');
    if (link instanceof HTMLElement) {
      event.preventDefault();
      if (link.dataset['linkError']) {
        this.vault.error.set(link.dataset['linkError']);
        return;
      }
      if (!link.dataset['href'] && link.dataset['heading']) {
        const heading = link.dataset['heading'];
        const id = heading.startsWith('^') ? `block-${heading.slice(1)}` : slugify(heading);
        this.host.nativeElement
          .querySelector(`#${CSS.escape(id)}`)
          ?.scrollIntoView({ block: 'center' });
        return;
      }
      this.openLink.emit({
        target: link.dataset['href'] ?? '',
        path: link.dataset['path'],
        heading: link.dataset['heading'],
        newTab: event.metaKey || event.ctrlKey,
      });
      return;
    }
    const title = target.closest('.callout-title');
    const callout = title?.closest('.callout');
    if (callout) callout.classList.toggle('is-collapsed');
  }

  private async paint(
    path: string,
    text: string,
    files: string[],
    focus: string | undefined,
    generation: number,
  ): Promise<void> {
    const images = linkedPaths(text, files).filter((item) => isImagePath(item));
    await Promise.all(images.map((item) => this.vault.ensureUrl(item)));
    if (generation !== this.generation) return;
    const html = renderMarkdown(text, {
      files,
      sourcePath: path,
      vaultName: this.vault.kind() === 'server' ? this.vault.name() : undefined,
      lookup: (item) => ({ url: this.vault.urls()[item], text: this.vault.texts().get(item) }),
    });
    this.mounted.forEach((destroy) => destroy());
    this.mounted = [];
    this.html.set(this.sanitizer.bypassSecurityTrustHtml(html));
    setTimeout(() => {
      if (generation !== this.generation) return;
      for (const host of this.host.nativeElement.querySelectorAll<HTMLElement>(
        '[data-ms-database]',
      )) {
        const path = host.dataset['msDatabase'];
        if (path && this.vault.filePaths().includes(path))
          this.mounted.push(
            mountDatabase(
              host,
              path,
              this.environment,
              this.appRef,
              (link) => this.openLink.emit(link),
              host.dataset['msDatabaseView'],
              this.readonly(),
            ),
          );
      }
      for(const host of this.host.nativeElement.querySelectorAll<HTMLElement>('[data-ms-component]')) {
        const component=host.dataset['msComponent'];
        if(component&&this.vault.filePaths().includes(component))this.mounted.push(mountComponentFile(host,component,this.environment,this.appRef,link=>this.openLink.emit(link)));
      }
      const layouts=readTableLayouts(splitFrontmatter(text).body).layouts;
      this.host.nativeElement.querySelectorAll<HTMLTableElement>('.reading > table, .reading > .table-scroll > table').forEach((table,index)=>{const l=layouts[index];if(!l)return;table.style.tableLayout='fixed';table.style.width='max-content';table.style.maxWidth='none';table.style.whiteSpace=l.wrap?'normal':'nowrap';let rowIndex=0;table.querySelectorAll('tr').forEach(row=>{const r=rowIndex++;if(l.heights[r])row.style.height=l.heights[r]+'px';row.querySelectorAll<HTMLElement>('td,th').forEach((cell,c)=>{const width=l.widths[r]?.[c]?.[0];if(width){cell.style.width=width+'px';cell.style.minWidth=width+'px';}cell.style.overflowWrap='anywhere';});});});
      void renderMermaid(this.host.nativeElement as HTMLElement);
    }, 0);
    if (!focus) return;
    const id = focus.startsWith('^') ? `block-${focus.slice(1)}` : slugify(focus);
    queueMicrotask(() => {
      const root = this.host.nativeElement as HTMLElement;
      const node = root.querySelector(`#${CSS.escape(id)}`);
      if (node instanceof HTMLElement) node.scrollIntoView({ block: 'start' });
    });
  }
}

async function renderMermaid(root: HTMLElement): Promise<void> {
  const blocks = [...root.querySelectorAll('.mermaid-block')];
  if (!blocks.length) return;
  const { default: mermaid } = await import('mermaid');
  const dark = document.documentElement.dataset['theme'] !== 'light';
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: dark ? 'dark' : 'neutral',
    fontFamily: 'inherit',
  });
  for (const block of blocks) {
    const source = block.querySelector('.mermaid-src')?.textContent ?? '';
    if (!source.trim()) continue;
    try {
      const id = `mmd-${crypto.randomUUID().replace(/-/g, '')}`;
      const drawn = await mermaid.render(id, source);
      block.innerHTML = drawn.svg;
    } catch {
      /* keep the source visible when the diagram does not parse */
    }
  }
}
