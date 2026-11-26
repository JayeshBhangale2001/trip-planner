import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import {
  AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical,
  Heart, Bold, Bookmark, BookOpen, Calendar, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown,
  Clipboard, Code, Columns2, Command, Copy, Diamond, Download, File, FilePlus, FileText, Focus, Folder, FolderOpen, FolderPlus, Home, Menu, Star,
  Grid3x3, Hash, Heading, Image, Info, Italic, LayoutGrid, Library, Link2, List, ListChecks, ListTree, Lock, Unlock,
  Map, Maximize2, Minimize2, Moon, MoreHorizontal, Network, Pencil, Pill, Presentation, Quote, Redo2, RefreshCw, Scan, Search, Settings,
  Square, SquareSplitHorizontal, Squircle, Sun, Trash2, Type, Undo2, Upload, Waypoints, Workflow, X, ZoomIn, ZoomOut,
  Table2, Database, Filter, ArrowDownAZ, GripVertical, Underline, Strikethrough, Highlighter, Palette, Plus, Minus, ListOrdered, SlidersHorizontal, Circle, Clock, SquareFunction, Printer, ChartColumn, GanttChart, ArrowUpRight, Mail, Phone, PanelLeft, CircleUserRound, LogOut,
  type IconNode
} from 'lucide';

const ICONS: Record<string, IconNode> = {
  'folder-open': FolderOpen,
  home: Home,
  heart: Heart,
  menu: Menu,
  star: Star,
  search: Search,
  network: Network,
  workflow: Workflow,
  command: Command,
  calendar: Calendar,
  settings: Settings,
  profile: CircleUserRound,
  logout: LogOut,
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
  present: Presentation,
  vault: Library,
  chevrons: ChevronsUpDown,
  'folder-plus': FolderPlus,
  upload: Upload,
  refresh: RefreshCw,
  collapse: ChevronsDownUp,
  more: MoreHorizontal,
  trash: Trash2,
  copy: Copy,
  clipboard: Clipboard,
  columns: Columns2,
  split: SquareSplitHorizontal,
  x: X,
  bold: Bold,
  italic: Italic,
  heading: Heading,
  task: ListChecks,
  quote: Quote,
  image: Image,
  type: Type,
  group: LayoutGrid,
  'zoom-in': ZoomIn,
  'zoom-out': ZoomOut,
  scan: Scan,
  focus: Focus,
  undo: Undo2,
  redo: Redo2,
  grid: Grid3x3,
  map: Map,
  lock: Lock,
  unlock: Unlock,
  file: File,
  folder: Folder,
  info: Info,
  maximize: Maximize2,
  minimize: Minimize2,
  square: Square,
  squircle: Squircle,
  pill: Pill,
  diamond: Diamond,
  'align-left': AlignStartVertical,
  'align-right': AlignEndVertical,
  'align-top': AlignStartHorizontal,
  'align-bottom': AlignEndHorizontal,
  'file-text': FileText,
  waypoints: Waypoints,
  table:Table2, database:Database, filter:Filter, sort:ArrowDownAZ, grip:GripVertical, underline:Underline, strike:Strikethrough, highlight:Highlighter, palette:Palette, add:Plus, minus:Minus, 'ordered-list':ListOrdered, sliders:SlidersHorizontal, circle:Circle, clock:Clock, formula:SquareFunction, printer:Printer, chart:ChartColumn, timeline:GanttChart, 'arrow-up-right':ArrowUpRight, mail:Mail, phone:Phone, 'panel-left':PanelLeft,
  download: Download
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
