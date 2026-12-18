import { isComponentFilePath } from './lib/component-library';
import {MarkdownPromotionComponent} from './markdown-promotion.component';
import { isDocumentPath } from './lib/connected-document';
import { Component, input, output } from '@angular/core';
import { isMarkdownPath, isCanvasPath, isDrawingPath, isMapPath } from './lib/paths';
import { isDatabasePath } from './lib/database';
export type FileMode = 'read' | 'live' | 'source';
export function editableFile(path: string): boolean {
  return (
    isComponentFilePath(path) || isDocumentPath(path) ||
    isMarkdownPath(path) ||
    isCanvasPath(path) ||
    isDatabasePath(path) ||
    isDrawingPath(path) ||
    isMapPath(path)
  );
}
@Component({
  selector: 'app-file-mode',
  imports:[MarkdownPromotionComponent],
  template: `<div class="file-mode" role="group" aria-label="File mode">
    <button
      type="button"
      [attr.aria-pressed]="mode() === 'read'"
      [class.active]="mode() === 'read'"
      (click)="change.emit('read')"
      title="Reading view (Ctrl+E)"
    >
      Read
    </button>
    @if (editableFile(path())) {
      <button
        type="button"
        data-testid="file-mode-edit"
        [disabled]="!writable()"
        [attr.aria-pressed]="mode() === 'live'"
        [class.active]="mode() === 'live'"
        (click)="change.emit('live')"
      >
        {{ markdown(path()) ? 'Visual' : 'Edit' }}
      </button>
      @if (markdown(path())) {
        <button
          type="button"
          [attr.aria-pressed]="mode() === 'source'"
          [class.active]="mode() === 'source'"
          (click)="change.emit('source')"
        >
          Source
        </button>
      }
    }
    @if(markdown(path()) && writable()){<app-markdown-promotion [path]="path()" (opened)="open.emit($event)" />}
  </div>`,
  styles: `
    :host {
      display: block;
      flex: none;
      min-width: 0;
    }
    :host-context(.note-head) {
      margin-left: auto;
    }
    :host-context(.note-head) .file-mode {
      border: 0;
      background: transparent;
      padding: 0;
    }
    :host-context(.note-head) button {
      min-height: 28px;
      padding: 2px 8px;
    }
    .file-mode {
      display: flex;
      flex-wrap:wrap;
      gap: 4px;
      padding: 6px 16px;
      border-bottom: 1px solid var(--line);
      background: var(--stage);
    }
    button {
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--muted);
      padding: 7px 12px;
      min-height: 36px;
      font: inherit;
      cursor: pointer;
    }
    button.active {
      background: var(--accent-soft);
      color: var(--ink);
    }
    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
    button:focus-visible {
      outline: 2px solid var(--accent);
    }
    @media (max-width: 767px) {
      button {
        min-height: 44px;
      }
      .file-mode {
        padding: 4px 12px;
      }
    }
  `,
})
export class FileModeComponent {
  readonly path = input.required<string>();
  readonly mode = input<FileMode>('read');
  readonly writable = input(true);
  readonly change = output<FileMode>();
  readonly open=output<string>();
  protected readonly markdown = isMarkdownPath;
  protected readonly editableFile = editableFile;
}
