import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import {
  Bookmark, Calendar, ChevronDown, ChevronRight, ChevronsUpDown, Code, Command, FilePlus, FolderOpen, Hash, Library, Link2, List, ListTree, Moon, Network, Pencil, BookOpen, Search, Settings, Sun, Workflow,
  type IconNode
} from 'lucide';

const ICONS: Record<string, IconNode> = {
  'folder-open': FolderOpen,
  search: Search,
  network: Network,
  workflow: Workflow,
  command: Command,
  calendar: Calendar,
  settings: Settings,
  bookmark: Bookmark,
  link: Link2,
  list: List,
  hash: Hash,
  'list-tree': ListTree,
  'chevron-right': ChevronRight,
  'chevron-down': ChevronDown,
  pencil: Pencil,
  book: BookOpen,
  code: Code,
  sun: Sun,
  moon: Moon,
  plus: FilePlus,
  vault: Library,
  chevrons: ChevronsUpDown
};

@Component({
  selector: 'app-icon',
  template: `<span class="ico" [innerHTML]="html()"></span>`
})
export class IconComponent {
  readonly name = input.required<string>();
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly html = computed(() => this.sanitizer.bypassSecurityTrustHtml(svgFor(this.name())));
}

export function svgFor(name: string, size = 18): string {
  const icon = ICONS[name];
  if (!icon) return '';
  const body = icon.map(([tag, attrs]) => {
    const attributes = Object.entries(attrs).map(([key, value]) => `${key}="${String(value).replace(/"/g, '&quot;')}"`).join(' ');
    return `<${tag} ${attributes}></${tag}>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export type SafeIcon = SafeHtml;
