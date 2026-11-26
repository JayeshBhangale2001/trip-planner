import { ComponentFileComponent } from './component-file.component';
import { isComponentFilePath } from './lib/component-library';
import { ConnectedDocumentComponent } from './connected-document.component';
import { isDocumentPath } from './lib/connected-document';
import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { VaultService } from './vault.service';
import { basename, isDrawingPath, isHtmlPath, isMapPath, isTextPath } from './lib/paths';
import { sandboxedHtml } from './lib/html-document';
import { DrawingViewComponent } from './drawing-view.component';
import { MindMapComponent } from './mind-map.component';
@Component({
  selector: 'app-file-view',
  imports: [ComponentFileComponent, ConnectedDocumentComponent, DrawingViewComponent, MindMapComponent],
  template: `@if (isComponentFilePath(path())) {<app-component-file [path]="path()" [readonly]="readonly()" (openLink)="openLink.emit($event)" />} @else if (isDocumentPath(path())) {
      <app-connected-document [path]="path()" [readonly]="readonly()" (openLink)="openLink.emit($event)" />
    } @else if (isDrawingPath(path())) {
      <app-drawing-view [readonly]="readonly()" [path]="path()" />
    } @else if (isMapPath(path())) {
      <app-mind-map
        [readonly]="readonly()"
        [path]="path()"
        (activate)="
          openLink.emit({
            target: $event.target || $event.path,
            heading: $event.heading,
            newTab: $event.split,
          })
        "
      />
    } @else if (error()) {
      <p role="alert">{{ error() }}</p>
      <button (click)="load()">Retry</button>
    } @else if (html()) {
      <iframe
        title="Interactive HTML preview"
        data-testid="html-preview"
        sandbox="allow-scripts"
        referrerpolicy="no-referrer"
        [srcdoc]="html()"
      ></iframe>
    } @else if (text() !== null) {
      <pre>{{ text() }}</pre>
    } @else if (url()) {
      <p>{{ name() }} is an attachment.</p>
      <a [href]="url()" [download]="name()">Download file</a>
    } @else {
      <p role="status">Loading file…</p>
    }`,
  styles: `
    :host {
      display: block;
      min-width: 0;
      height: 100%;
    }
    iframe {
      width: 100%;
      height: 75dvh;
      border: 0;
      background: white;
    }
    pre {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    app-mind-map {
      display: block;
      height: 75dvh;
    }
    app-drawing-view {
      height: 75dvh;
    }
  `,
})
export class FileViewComponent {
  readonly path = input.required<string>();
  readonly readonly = input(false);
  readonly openLink = output<{ target: string; heading?: string; newTab?: boolean }>();
  private readonly vault = inject(VaultService);
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly isComponentFilePath = isComponentFilePath;
  protected readonly isDocumentPath = isDocumentPath;
  protected readonly isDrawingPath = isDrawingPath;
  protected readonly isMapPath = isMapPath;
  protected readonly html = signal<SafeHtml | null>(null);
  protected readonly text = signal<string | null>(null);
  protected readonly url = signal<string | null>(null);
  protected readonly error = signal('');
  protected readonly name = () => basename(this.path());
  private generation = 0;
  constructor() {
    effect(() => {
      this.path();
      untracked(() => void this.load());
    });
  }
  protected async load() {
    const path = this.path(),
      gen = ++this.generation;
    this.error.set('');
    this.html.set(null);
    this.text.set(null);
    this.url.set(null);
    if (isComponentFilePath(path) || isDocumentPath(path) || isDrawingPath(path) || isMapPath(path)) return;
    try {
      if (isTextPath(path)) {
        const text = await this.vault.ensureText(path);
        if (gen !== this.generation) return;
        if (isHtmlPath(path))
          this.html.set(this.sanitizer.bypassSecurityTrustHtml(sandboxedHtml(text)));
        else this.text.set(text);
      } else {
        const url = await this.vault.ensureUrl(path);
        if (gen !== this.generation) return;
        if (!url) throw Error('File could not be loaded.');
        this.url.set(url);
      }
    } catch (e) {
      if (gen === this.generation) this.error.set((e as Error).message);
    }
  }
}
