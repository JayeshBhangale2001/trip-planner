import { Injectable, signal } from '@angular/core';

export interface MindFocus {
  path: string;
  line: number;
  nonce: number;
}

/** Shared cursor between the editor and the mind map of the same note. */
@Injectable({ providedIn: 'root' })
export class MindMapBridge {
  private nonce = 0;
  private readonly focusState = signal<MindFocus | null>(null);
  private readonly cursorState = signal<{ path: string; line: number } | null>(null);
  readonly focusRequest = this.focusState.asReadonly();
  readonly cursor = this.cursorState.asReadonly();

  focusLine(path: string, line: number): void {
    this.focusState.set({ path, line: Math.max(1, line), nonce: ++this.nonce });
  }

  reportCursor(path: string, line: number): void {
    const current = this.cursorState();
    if (current?.path === path && current.line === line) return;
    this.cursorState.set({ path, line });
  }
}
