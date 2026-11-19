import { compileGraphQuery } from './lib/graph-query';
import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, OnInit, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { IconComponent } from './icon.component';
import { GraphSettingsService } from './graph-settings.service';
import { buildGraph, graphDistances, graphHighlight, labelAlpha, nodeColor, projectGraph, type DisplayModel, type DisplayNode, type GraphLink, type GraphThemeColors } from './lib/graph';
import { GraphSimulation, type ForceTuning } from './lib/graph-simulation';
import type { GraphSections, GraphSettings } from './lib/graph-settings';
import { PointerSession, applyPinch, pointerDistance, pointerMidpoint } from './lib/pinch';
import { PlatformService } from './platform.service';
import { VaultService } from './vault.service';

export interface GraphOpenRequest {
  path: string;
  newTab: boolean;
}

const LEVEL_COLORS = ['#5274e8', '#008d82', '#b06817', '#9b58b9', '#ca5369', '#647628', '#297caf', '#a35439'];

type CheckKey = 'showTags' | 'showAttachments' | 'existingFilesOnly' | 'showOrphans' | 'arrows' | 'incoming' | 'outgoing' | 'neighborLinks';
type RangeKey = 'textFade' | 'nodeSize' | 'linkThickness' | 'centerForce' | 'repelForce' | 'linkForce' | 'linkDistance' | 'depth';

@Component({
  selector: 'app-graph-view',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="graph-view" data-testid="graph-view" (keydown.escape)="clearSelection()">
      <div class="graph-stage" #stage>
        <canvas #surface data-testid="graph-canvas" (pointerdown)="down($event)" (pointermove)="move($event)" (pointerup)="up($event)" (pointercancel)="up($event)" aria-label="Note connection graph" tabindex="0" (pointerleave)="leave()"></canvas>
        @if (notice()) {
          <p class="graph-empty">{{ notice() }}</p>
        }
        @if (playing()) {
          <div class="graph-timelapse" data-testid="graph-timelapse">
            <span>{{ timelapseLabel() }}</span>
            <div class="graph-timelapse-bar"><span [style.width.%]="timelapseProgress()"></span></div>
          </div>
        }
        @if (model().nodes.length) {
          <div class="graph-explorer">
            <div class="graph-explorer-row">
              <button type="button" class="view-control" [attr.aria-expanded]="pickerOpen()" (click)="togglePicker()">Find note</button>
              <label class="graph-color-mode">Color
                <select aria-label="Graph color mode" [value]="colorMode()" (change)="setColorMode($event)">
                  <option value="levels">Levels</option>
                  <option value="groups">Groups</option>
                </select>
              </label>
            </div>
            @if (pickerOpen()) {
              <div class="graph-note-picker" data-testid="graph-note-picker">
                <input #noteFinder type="search" aria-label="Find a graph note" placeholder="Note name or path"
                  [value]="pickerQuery()" (input)="pickerQuery.set(noteFinder.value)" (keydown.enter)="openFirstMatch($event)" />
                <div class="graph-note-results" aria-label="Matching notes">
                  @for (note of pickerResults(); track note.id) {
                    <button type="button" (click)="activate(note, $event.ctrlKey || $event.metaKey)">{{ note.path }}</button>
                  } @empty { <p class="quiet">No matching notes.</p> }
                </div>
              </div>
            }
            @if (colorMode() === 'levels' && (legend().length || disconnected())) {
              <div class="graph-level-legend" aria-label="Link distance from focus">
                @for (level of legend(); track level) {
                  <span><i [style.background]="levelColor(level)"></i>{{ level === 0 ? '0 · Focus' : 'Level ' + level }}</span>
                }
                @if (disconnected()) { <span><i class="graph-disconnected"></i>Unconnected</span> }
              </div>
            }
            @if (selectedNote(); as note) {
              <section class="graph-selection-card" aria-label="Selected graph note" data-testid="graph-selection">
                <strong>{{ note.label }}</strong>
                <small>{{ levelLabel(note.id) }} · {{ connectionCount(note.id) }} connections</small>
                <div class="graph-explorer-row">
                  @if (note.kind === 'note') {
                    <button type="button" class="view-control" (click)="focusHere(note.id)">Focus here</button>
                  }
                  <button type="button" class="view-control" (click)="centerSelected(note.id)">Center</button>
                </div>
                @if (distances().levels.has(note.id)) {
                  <div class="graph-highlight-options">
                    <label><input #peers type="checkbox" [checked]="sameLevel()" (change)="sameLevel.set(peers.checked)" /> Same level</label>
                    <label><input #children type="checkbox" [checked]="nextLevel()" (change)="nextLevel.set(children.checked)" /> Next level</label>
                    <label><input #trace type="checkbox" [checked]="traceFocus()" (change)="traceFocus.set(trace.checked)" /> Trace to focus</label>
                  </div>
                }
              </section>
            }
          </div>
        }
        @if (!panelOpen()) {
          <button type="button" class="graph-launcher" title="Graph settings" data-testid="graph-settings-open" (click)="panelOpen.set(true)"><app-icon name="settings" /></button>
        } @else {
          <aside class="graph-panel" data-testid="graph-settings">
            <header class="graph-panel-head">
              <strong>{{ scope() === 'local' ? 'Local graph' : 'Graph settings' }}</strong>
              <button type="button" (click)="panelOpen.set(false)" aria-label="Collapse graph settings">×</button>
            </header>
            <p class="graph-count">{{ summary() }}</p>
            @if (scope() === 'local') {
              <section>
                <button type="button" class="graph-section" (click)="toggleSection('local')" [attr.aria-expanded]="settings.state().sections.local">{{ settings.state().sections.local ? '▾' : '▸' }} Depth</button>
                @if (settings.state().sections.local) {
                  <label class="graph-slider"><span>Depth <small>{{ settings.state().depth }}</small></span><input type="range" min="1" max="5" step="1" [value]="settings.state().depth" (input)="onRange('depth', $event)" /></label>
                  <label class="graph-check"><span>Incoming links</span><input type="checkbox" role="switch" [checked]="settings.state().incoming" (change)="onCheck('incoming', $event)" /></label>
                  <label class="graph-check"><span>Outgoing links</span><input type="checkbox" role="switch" [checked]="settings.state().outgoing" (change)="onCheck('outgoing', $event)" /></label>
                  <label class="graph-check"><span>Neighbor links</span><input type="checkbox" role="switch" [checked]="settings.state().neighborLinks" (change)="onCheck('neighborLinks', $event)" /></label>
                }
              </section>
            }
            <section>
              <button type="button" class="graph-section" (click)="toggleSection('filters')" [attr.aria-expanded]="settings.state().sections.filters">{{ settings.state().sections.filters ? '▾' : '▸' }} Filters</button>
              @if (settings.state().sections.filters) {
                <label class="graph-search"><input data-testid="graph-search" type="search" aria-label="Graph filter query" [attr.aria-invalid]="!!queryError(settings.state().query)" placeholder="Words, tag:, path:, content:" [value]="settings.state().query" (input)="onQuery($event)" /></label>
                <button type="button" class="graph-query-help" (click)="queryHelp.set(!queryHelp())" [attr.aria-expanded]="queryHelp()" [attr.aria-controls]="'graph-query-help-' + scope()">Search syntax ?</button>
                @if (queryHelp()) {
                  <div [id]="'graph-query-help-' + scope()" class="graph-query-help-text" role="note">
                    Spaces mean AND. OR (any case) matches either side. AND binds before OR; use (parentheses) to group. - excludes a term or group. Use "exact words" for phrases.
                    <br />tag:#travel includes travel/himachal. path:Projects/ or path:"My Folder" searches paths. file:name searches filenames. line: or content: searches body text. Bare words search filename or body. Matching ignores case.
                    <br />Example: (tag:#trip OR tag:#work) path:Notes -draft
                  </div>
                }
                @if (queryError(settings.state().query); as error) {
                  <p class="graph-query-error" role="status">{{ error }}</p>
                }
                <label class="graph-check"><span>Tags</span><input type="checkbox" role="switch" [checked]="settings.state().showTags" (change)="onCheck('showTags', $event)" /></label>
                <label class="graph-check"><span>Attachments</span><input type="checkbox" role="switch" [checked]="settings.state().showAttachments" (change)="onCheck('showAttachments', $event)" /></label>
                <label class="graph-check"><span>Existing files only</span><input type="checkbox" role="switch" [checked]="settings.state().existingFilesOnly" (change)="onCheck('existingFilesOnly', $event)" /></label>
                <label class="graph-check"><span>Orphans</span><input type="checkbox" role="switch" [checked]="settings.state().showOrphans" (change)="onCheck('showOrphans', $event)" /></label>
              }
            </section>
            <section>
              <button type="button" class="graph-section" (click)="toggleSection('groups')" [attr.aria-expanded]="settings.state().sections.groups">{{ settings.state().sections.groups ? '▾' : '▸' }} Groups</button>
              @if (settings.state().sections.groups) {
                @for (group of settings.state().groups; track group.id) {
                  <div class="graph-group">
                    <input type="color" aria-label="Group color" [value]="group.color" (input)="onGroupColor(group.id, $event)" />
                    <input type="text" aria-label="Group query" [attr.aria-invalid]="!!queryError(group.query)" placeholder="tag:#topic OR path:folder" [value]="group.query" (input)="onGroupQuery(group.id, $event)" />
                    <button type="button" (click)="removeGroup(group.id)" aria-label="Remove group">×</button>
                  </div>
                  @if (queryError(group.query); as error) {
                    <p class="graph-query-error" role="status">{{ error }}</p>
                  }
                }
                <p class="quiet">First matching group sets the color.</p>
                <button type="button" class="graph-add" (click)="addGroup()">New group</button>
              }
            </section>
            <section>
              <button type="button" class="graph-section" (click)="toggleSection('display')" [attr.aria-expanded]="settings.state().sections.display">{{ settings.state().sections.display ? '▾' : '▸' }} Display</button>
              @if (settings.state().sections.display) {
                <label class="graph-check"><span>Arrows</span><input type="checkbox" role="switch" [checked]="settings.state().arrows" (change)="onCheck('arrows', $event)" /></label>
                <label class="graph-slider"><span>Text fade threshold <small>{{ fixed(settings.state().textFade) }}</small></span><input type="range" min="0" max="1" step="0.01" [value]="settings.state().textFade" (input)="onRange('textFade', $event)" /></label>
                <label class="graph-slider"><span>Node size <small>{{ fixed(settings.state().nodeSize) }}</small></span><input type="range" min="0.4" max="2.8" step="0.05" [value]="settings.state().nodeSize" (input)="onRange('nodeSize', $event)" /></label>
                <label class="graph-slider"><span>Link thickness <small>{{ fixed(settings.state().linkThickness) }}</small></span><input type="range" min="0.2" max="5" step="0.05" [value]="settings.state().linkThickness" (input)="onRange('linkThickness', $event)" /></label>
                <button type="button" class="graph-animate" data-testid="graph-animate" (click)="toggleAnimate()">{{ playing() ? 'Stop' : 'Animate' }}</button>
              }
            </section>
            <section>
              <button type="button" class="graph-section" (click)="toggleSection('forces')" [attr.aria-expanded]="settings.state().sections.forces">{{ settings.state().sections.forces ? '▾' : '▸' }} Forces</button>
              @if (settings.state().sections.forces) {
                <label class="graph-slider"><span>Center force <small>{{ fixed(settings.state().centerForce) }}</small></span><input type="range" min="0" max="1" step="0.01" [value]="settings.state().centerForce" (input)="onRange('centerForce', $event)" /></label>
                <label class="graph-slider"><span>Repel force <small>{{ fixed(settings.state().repelForce) }}</small></span><input type="range" min="0" max="1" step="0.01" [value]="settings.state().repelForce" (input)="onRange('repelForce', $event)" /></label>
                <label class="graph-slider"><span>Link force <small>{{ fixed(settings.state().linkForce) }}</small></span><input type="range" min="0" max="1" step="0.01" [value]="settings.state().linkForce" (input)="onRange('linkForce', $event)" /></label>
                <label class="graph-slider"><span>Link distance <small>{{ settings.state().linkDistance }}</small></span><input type="range" min="30" max="320" step="1" [value]="settings.state().linkDistance" (input)="onRange('linkDistance', $event)" /></label>
              }
            </section>
            <button type="button" class="graph-restore" (click)="settings.restore()">Restore defaults</button>
          </aside>
        }
      </div>
    </div>
  `
})
export class GraphViewComponent implements OnInit, AfterViewInit, OnDestroy {
  readonly scope = input<'vault' | 'local'>('vault');
  readonly focusPath = input<string | null>(null);
  readonly openPath = output<GraphOpenRequest>();

  private readonly surface = viewChild<ElementRef<HTMLCanvasElement>>('surface');
  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly noteFinder = viewChild<ElementRef<HTMLInputElement>>('noteFinder');
  private readonly vault = inject(VaultService);
  private readonly zone = inject(NgZone);
  private readonly platform = inject(PlatformService);
  private readonly pointers = new PointerSession();
  private tapTarget: DisplayNode | null = null;
  protected readonly settings = inject(GraphSettingsService);
  private readonly base = computed(() => buildGraph(this.vault.texts(), this.vault.filePaths()));
  private readonly sim = new GraphSimulation();
  protected readonly queryHelp = signal(false);
  private readonly requestedRoot = signal<string | null>(null);
  private readonly selectedId = signal<string | null>(null);
  protected readonly sameLevel = signal(true);
  protected readonly nextLevel = signal(true);
  protected readonly traceFocus = signal(false);
  protected readonly colorMode = signal<'levels' | 'groups'>('levels');
  protected readonly pickerOpen = signal(false);
  protected readonly pickerQuery = signal('');
  private readonly rootRequest = computed(() => this.requestedRoot() ?? this.focusPath());
  protected readonly model = computed(() => projectGraph(this.base(), this.settings.state(), this.scope(), this.rootRequest()));
  private readonly noteOptions = computed(() => this.model().nodes.filter((node) => node.kind === 'note' && node.path)
    .sort((a, b) => a.path!.localeCompare(b.path!)));
  private readonly rootId = computed(() => {
    const focus = this.rootRequest();
    const notes = this.noteOptions();
    return notes.find((node) => node.path === focus)?.id ?? (this.scope() === 'vault' ? notes[0]?.id ?? null : null);
  });
  protected readonly distances = computed(() => {
    const local = this.scope() === 'local';
    const settings = this.settings.state();
    return graphDistances(this.model(), this.rootId(), local ? settings : { incoming: true, outgoing: true }, local ? settings.depth : Infinity);
  });
  protected readonly legend = computed(() => [...new Set(this.distances().levels.values())].sort((a, b) => a - b));
  protected readonly disconnected = computed(() => this.noteOptions().length > this.distances().levels.size);
  protected readonly selectedNote = computed(() => this.model().nodes.find((node) => node.id === this.selectedId()));
  private readonly selectionHighlight = computed(() => {
    const selected = this.selectedNote();
    return selected ? graphHighlight(this.model(), this.distances(), selected.id, {
      sameLevel: this.sameLevel(),
      nextLevel: this.nextLevel(),
      trace: this.traceFocus()
    }) : null;
  });
  protected readonly pickerResults = computed(() => {
    const query = this.pickerQuery().trim().toLowerCase();
    return this.noteOptions().filter((note) => note.path!.toLowerCase().includes(query));
  });
  protected queryError(query: string): string | null { return compileGraphQuery(query).error; }
  protected readonly panelOpen = signal(true);
  protected readonly notice = signal('');
  protected readonly summary = signal('');
  protected readonly playing = signal(false);
  protected readonly timelapseLabel = signal('');
  protected readonly timelapseProgress = signal(0);
  private full: DisplayModel | null = null;
  private visuals = new Map<string, DisplayNode>();
  private neighbors = new Map<string, Set<string>>();
  private modelKey = '';
  private forceKey = '';
  private scopeChanged = false;
  private seenScope: 'vault' | 'local' | null = null;
  private seenFocus: string | null = null;
  private hoverId: string | null = null;
  private drag: { kind: 'pan' | 'node'; id?: string; x: number; y: number; originX: number; originY: number; moved: boolean; grabbed: boolean } | null = null;
  private panX = 0;
  private panY = 0;
  private scale = 1;
  private userMoved = false;
  private fitted = false;
  private animating = false;
  private animStart = 0;
  private progress = 1;
  private captionAt = -1;
  private alive = true;
  private running = false;
  private frame = 0;
  private observer: ResizeObserver | null = null;
  private themeObserver: MutationObserver | null = null;
  private font = 'ui-sans-serif, system-ui, sans-serif';
  private viewportSize = { width: 0, height: 0 };

  constructor() {
    effect(() => {
      const model = this.model();
      const options = this.settings.state();
      const scope = this.scope();
      const focus = this.rootRequest();
      if (scope !== this.seenScope || focus !== this.seenFocus) {
        this.seenScope = scope;
        this.seenFocus = focus;
        this.userMoved = false;
        this.fitted = false;
        this.scopeChanged = true;
      }
      this.full = model;
      this.visuals = new Map(model.nodes.map((node) => [node.id, node]));
      if (this.hoverId && !this.visuals.has(this.hoverId)) this.hoverId = null;
      if (untracked(this.selectedId) && !untracked(this.selectedNote)) this.selectedId.set(null);
      this.publishNotice();
      this.publishSummary();
      untracked(() => this.apply(model, forcesOf(options)));
    });
    effect(() => {
      this.selectionHighlight();
      this.colorMode();
      untracked(() => this.draw());
    });
  }

  protected levelColor(level: number): string {
    return LEVEL_COLORS[level % LEVEL_COLORS.length]!;
  }

  protected levelLabel(id: string): string {
    const level = this.distances().levels.get(id);
    return level === undefined ? 'Unconnected' : `Level ${level}`;
  }

  protected connectionCount(id: string): number {
    return this.neighbors.get(id)?.size ?? 0;
  }

  protected setColorMode(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.colorMode.set(select.value === 'groups' ? 'groups' : 'levels');
  }

  protected togglePicker(): void {
    this.pickerOpen.update((open) => !open);
    if (!this.pickerOpen()) return;
    this.pickerQuery.set('');
    requestAnimationFrame(() => this.noteFinder()?.nativeElement.focus());
  }

  protected openFirstMatch(event: Event): void {
    event.preventDefault();
    const note = this.pickerResults()[0];
    if (note) this.activate(note, false);
  }

  protected activate(node: DisplayNode, newTab: boolean): void {
    this.selectedId.set(node.id);
    if (this.pickerOpen()) this.surface()?.nativeElement.focus({ preventScroll: true });
    this.pickerOpen.set(false);
    this.userMoved = true;
    if (this.animating && !this.shown(node)) this.toggleAnimate();
    if (node.path && !node.unresolved && node.kind !== 'tag') {
      this.openPath.emit({ path: node.path, newTab });
    }
  }

  protected clearSelection(): void {
    this.selectedId.set(null);
    this.pickerOpen.set(false);
    this.hoverId = null;
    this.draw();
  }

  protected focusHere(id: string): void {
    const node = this.visuals.get(id);
    if (node?.kind === 'note' && node.path) this.requestedRoot.set(node.path);
  }

  protected centerSelected(id: string): void {
    const stage = this.stage()?.nativeElement;
    const node = this.sim.nodes().find((item) => item.id === id);
    if (!stage || node?.x == null || node.y == null) return;
    this.userMoved = true;
    this.panX = stage.clientWidth / 2 - node.x * this.scale;
    this.panY = stage.clientHeight / 2 - node.y * this.scale;
    this.draw();
  }

  ngOnInit(): void {
    if (this.scope() === 'local' || this.platform.mobile()) this.panelOpen.set(false);
  }

  ngAfterViewInit(): void {
    const stage = this.stage()?.nativeElement;
    const canvas = this.surface()?.nativeElement;
    if (stage) {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(stage);
    }
    canvas?.addEventListener('wheel', this.onWheel, { passive: false });
    this.themeObserver = new MutationObserver(() => this.draw());
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    this.resize();
    this.kick();
  }

  ngOnDestroy(): void {
    this.alive = false;
    this.running = false;
    cancelAnimationFrame(this.frame);
    this.sim.stop();
    this.observer?.disconnect();
    this.themeObserver?.disconnect();
    this.surface()?.nativeElement.removeEventListener('wheel', this.onWheel);
  }

  protected fixed(value: number): string {
    return value.toFixed(2);
  }

  protected toggleSection(name: keyof GraphSections): void {
    const sections = this.settings.state().sections;
    this.settings.update({ sections: { ...sections, [name]: !sections[name] } });
  }

  protected onCheck(key: CheckKey, event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) this.settings.update({ [key]: input.checked });
  }

  protected onRange(key: RangeKey, event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) this.settings.update({ [key]: Number(input.value) });
  }

  protected onQuery(event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) this.settings.update({ query: input.value });
  }

  protected onGroupQuery(id: string, event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    this.settings.update({ groups: this.settings.state().groups.map((group) => group.id === id ? { ...group, query: input.value } : group) });
  }

  protected onGroupColor(id: string, event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    this.settings.update({ groups: this.settings.state().groups.map((group) => group.id === id ? { ...group, color: input.value } : group) });
  }

  protected addGroup(): void {
    const palette = ['#e07a9a', '#6cb6ff', '#4db6ac', '#c3e88d', '#f0c674', '#c792ea', '#82aaff', '#e39b6a'];
    const groups = this.settings.state().groups;
    const color = palette[groups.length % palette.length] ?? '#a78bfa';
    this.settings.update({ groups: [...groups, { id: `g${Date.now().toString(36)}${groups.length}`, query: '', color }] });
  }

  protected removeGroup(id: string): void {
    this.settings.update({ groups: this.settings.state().groups.filter((group) => group.id !== id) });
  }

  protected toggleAnimate(): void {
    if (this.animating) {
      this.animating = false;
      this.playing.set(false);
      this.progress = 1;
      this.timelapseLabel.set('');
      this.publishSummary();
      this.draw();
      return;
    }
    this.progress = 0;
    this.animating = true;
    this.playing.set(true);
    this.animStart = performance.now();
    this.captionAt = -1;
    this.timelapseProgress.set(0);
    this.timelapseLabel.set(this.caption());
    this.publishSummary();
    this.kick();
  }

  protected down(event: PointerEvent): void {
    this.pointers.down(event.pointerId, event.clientX, event.clientY);
    if (event.currentTarget instanceof HTMLElement) event.currentTarget.setPointerCapture(event.pointerId);
    if (this.pointers.pinching) {
      this.drag = null;
      this.tapTarget = null;
      const pair = this.pointers.pair();
      if (!pair) return;
      const center = pointerMidpoint(pair[0], pair[1]);
      this.pointers.pinch = { distance: Math.max(1, pointerDistance(pair[0], pair[1])), zoom: this.scale, panX: this.panX, panY: this.panY, cx: center.x, cy: center.y };
      return;
    }
    if (event.button !== 0) return;
    if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus({ preventScroll: true });
    const hit = this.hit(event);
    this.tapTarget = hit;
    const dragNode = this.platform.mobile() ? null : hit;
    this.drag = { kind: dragNode ? 'node' : 'pan', id: dragNode?.id, x: event.clientX, y: event.clientY, originX: event.clientX, originY: event.clientY, moved: false, grabbed: false };
  }

  protected move(event: PointerEvent): void {
    this.pointers.move(event.pointerId, event.clientX, event.clientY);
    if (this.pointers.pinch && this.pointers.pinching) {
      const pair = this.pointers.pair();
      if (!pair) return;
      const next = applyPinch(this.pointers.pinch, pointerDistance(pair[0], pair[1]), pointerMidpoint(pair[0], pair[1]), 0.08, 8);
      this.scale = next.zoom;
      this.panX = next.panX;
      this.panY = next.panY;
      this.userMoved = true;
      this.draw();
      return;
    }
    if (!this.drag) {
      this.hover(event);
      return;
    }
    const dx = event.clientX - this.drag.x;
    const dy = event.clientY - this.drag.y;
    if (!this.drag.moved && Math.hypot(event.clientX - this.drag.originX, event.clientY - this.drag.originY) > 8) this.drag.moved = true;
    this.drag.x = event.clientX;
    this.drag.y = event.clientY;
    if (this.drag.kind === 'pan') {
      if (!this.drag.moved) return;
      this.panX += dx;
      this.panY += dy;
      this.userMoved = true;
      this.draw();
      return;
    }
    if (this.drag.id && this.drag.moved) {
      const world = this.toWorld(event);
      this.sim.drag(this.drag.id, world.x, world.y);
      this.drag.grabbed = true;
      this.fitted = true;
      this.kick();
    }
  }

  protected up(event: PointerEvent): void {
    const pinching = this.pointers.pinching;
    this.pointers.up(event.pointerId);
    if (pinching) {
      this.drag = null;
      return;
    }
    const drag = this.drag;
    this.drag = null;
    if (drag?.grabbed && drag.id) this.sim.release(drag.id);
    if (event.currentTarget instanceof HTMLElement && event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const tapped = drag && !drag.moved ? (drag.kind === 'node' && drag.id ? this.visuals.get(drag.id) : this.platform.mobile() ? this.tapTarget : null) : null;
    this.tapTarget = null;
    if (event.type === 'pointercancel') return;
    if (tapped) this.activate(tapped, event.metaKey || event.ctrlKey);
    else if (drag && !drag.moved) this.clearSelection();
    this.hover(event);
  }

  protected leave(): void {
    if (this.drag) return;
    if (this.hoverId) {
      this.hoverId = null;
      this.draw();
    }
    const canvas = this.surface()?.nativeElement;
    if (canvas) canvas.style.cursor = 'grab';
  }

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const canvas = this.surface()?.nativeElement;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = event.clientX - rect.left;
    const sy = event.clientY - rect.top;
    const worldX = (sx - this.panX) / this.scale;
    const worldY = (sy - this.panY) / this.scale;
    const next = Math.min(8, Math.max(0.08, this.scale * (event.deltaY > 0 ? 0.9 : 1.11)));
    this.scale = next;
    this.panX = sx - worldX * next;
    this.panY = sy - worldY * next;
    this.userMoved = true;
    this.draw();
  };

  private apply(model: DisplayModel, forces: ForceTuning): void {
    const key = `${model.nodes.map((node) => node.id).join('\n')}\n${model.links.map((link) => `${link.source}>${link.target}`).join('\n')}`;
    const forceKey = `${forces.center}|${forces.repel}|${forces.link}|${forces.linkDistance}`;
    if (key === this.modelKey) {
      if (forceKey !== this.forceKey) {
        this.sim.applyForces(forces);
        this.sim.reheat(0.16);
        this.forceKey = forceKey;
        this.kick();
      } else {
        this.draw();
      }
      return;
    }
    const first = this.modelKey === '';
    const changed = this.scopeChanged;
    this.scopeChanged = false;
    this.modelKey = key;
    this.forceKey = forceKey;
    this.sim.setModel(model.nodes.map((node) => node.id), model.links, forces, first ? 1 : changed ? 0.75 : 0.38);
    this.neighbors = adjacency(model.links);
    this.kick();
  }

  private kick(): void {
    if (this.running || !this.alive) return;
    this.running = true;
    this.frame = requestAnimationFrame(this.frameLoop);
  }

  private readonly frameLoop = (): void => {
    if (!this.alive || !this.running) return;
    const moving = this.sim.tick();
    this.advance();
    if (!this.userMoved && !this.fitted && this.sim.alpha() < 0.45) {
      this.fit();
      this.fitted = true;
    }
    this.draw();
    if (moving || this.animating || this.drag) this.frame = requestAnimationFrame(this.frameLoop);
    else this.running = false;
  };

  private advance(): void {
    if (!this.animating) return;
    const count = Math.max(1, this.full?.nodes.length ?? 1);
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = reduced ? 800 : Math.min(16000, Math.max(4200, count * 32));
    const next = Math.min(1, (performance.now() - this.animStart) / duration);
    this.progress = next;
    const finished = next >= 1;
    if (finished) {
      this.animating = false;
      this.progress = 1;
    }
    if (finished || next - this.captionAt > 0.015) {
      this.captionAt = next;
      const label = finished ? '' : this.caption();
      this.zone.run(() => {
        this.timelapseProgress.set(next * 100);
        this.timelapseLabel.set(label);
        if (finished) this.playing.set(false);
        this.publishSummary();
      });
    }
  }

  private caption(): string {
    const model = this.full;
    if (!model) return '';
    const shown = model.nodes.filter((node) => node.reveal <= this.progress + 1e-9 && (node.kind === 'note' || node.kind === 'unresolved'));
    if (!shown.length) return 'Start';
    const latest = shown.reduce((best, node) => node.reveal > best.reveal || (node.reveal === best.reveal && node.created > best.created) ? node : best);
    if (latest.dated) return new Date(latest.created).toISOString().slice(0, 10);
    return latest.label;
  }

  private publishNotice(): void {
    const model = this.full;
    if (this.scope() === 'local' && !this.rootRequest()) {
      this.notice.set('Open a note to see its local graph.');
      return;
    }
    if (!model?.nodes.length) {
      this.notice.set(this.scope() === 'local' ? 'No notes to show at this depth.' : 'No notes match these filters.');
      return;
    }
    this.notice.set('');
  }

  private publishSummary(): void {
    const model = this.full;
    if (!model) {
      this.summary.set('');
      return;
    }
    const ids = new Set(model.nodes.map((node) => node.id));
    const links = model.links.filter((link) => ids.has(link.source) && ids.has(link.target)).length;
    this.summary.set(`${ids.size} matching nodes · ${links} links`);
  }

  private shown(node: DisplayNode): boolean {
    return !this.animating || node.reveal <= this.progress + 1e-9;
  }

  private resize(): void {
    const canvas = this.surface()?.nativeElement;
    const stage = this.stage()?.nativeElement;
    if (!canvas || !stage) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, stage.clientWidth);
    const height = Math.max(1, stage.clientHeight);
    canvas.width = Math.floor(width * ratio);
    canvas.height = Math.floor(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    this.font = getComputedStyle(canvas).fontFamily || this.font;
    if (!this.userMoved && this.fitted) this.fit();
    else if (this.userMoved && this.viewportSize.width && this.viewportSize.height) {
      this.panX += (width - this.viewportSize.width) / 2;
      this.panY += (height - this.viewportSize.height) / 2;
    } else if (this.panX === 0 && this.panY === 0) {
      this.panX = width / 2;
      this.panY = height / 2;
    }
    this.viewportSize = { width, height };
    this.draw();
  }

  private fit(): void {
    const canvas = this.surface()?.nativeElement;
    if (!canvas) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width < 2 || height < 2) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let count = 0;
    for (const node of this.sim.nodes()) {
      const visual = this.visuals.get(node.id);
      if (!visual || !this.shown(visual) || node.x == null || node.y == null) continue;
      minX = Math.min(minX, node.x - visual.radius);
      maxX = Math.max(maxX, node.x + visual.radius);
      minY = Math.min(minY, node.y - visual.radius);
      maxY = Math.max(maxY, node.y + visual.radius);
      count += 1;
    }
    if (!count) {
      this.panX = width / 2;
      this.panY = height / 2;
      this.scale = 1;
      return;
    }
    const pad = 64;
    const scale = Math.min((width - pad * 2) / Math.max(1, maxX - minX), (height - pad * 2) / Math.max(1, maxY - minY), 1.7);
    this.scale = Math.max(0.08, scale);
    this.panX = width / 2 - ((minX + maxX) / 2) * this.scale;
    this.panY = height / 2 - ((minY + maxY) / 2) * this.scale;
  }

  private hover(event: PointerEvent): void {
    const hit = this.hit(event);
    const canvas = this.surface()?.nativeElement;
    if (canvas) canvas.style.cursor = hit?.path && !hit.unresolved && hit.kind !== 'tag' ? 'pointer' : 'grab';
    const id = hit?.id ?? null;
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.draw();
  }

  private hit(event: { clientX: number; clientY: number }): DisplayNode | null {
    const point = this.toWorld(event);
    let best: DisplayNode | null = null;
    let bestDist = Infinity;
    for (const node of this.sim.nodes()) {
      const visual = this.visuals.get(node.id);
      if (!visual || !this.shown(visual) || node.x == null || node.y == null) continue;
      const dist = Math.hypot(node.x - point.x, node.y - point.y);
      const reach = visual.radius + (this.platform.mobile() ? 22 : 8) / this.scale;
      if ((dist <= reach || this.labelHit(visual, node.x, node.y, point)) && dist < bestDist) {
        best = visual;
        bestDist = dist;
      }
    }
    return best;
  }

  private labelHit(visual: DisplayNode, x: number, y: number, point: { x: number; y: number }): boolean {
    const size = Math.max(11, Math.min(15, 13 / Math.max(this.scale, 0.35))) / this.scale;
    const left = x + visual.radius + 2 / this.scale;
    const width = Math.max(size, visual.label.length * size * 0.62);
    return point.x >= left && point.x <= left + width && Math.abs(point.y - y) <= size * 0.8;
  }

  private toWorld(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = this.surface()?.nativeElement.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: (event.clientX - rect.left - this.panX) / this.scale, y: (event.clientY - rect.top - this.panY) / this.scale };
  }

  private draw(): void {
    const canvas = this.surface()?.nativeElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const theme = themeOf(canvas);
    const settings = this.settings.state();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    ctx.globalAlpha = 1;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, width, height);
    ctx.setTransform(ratio * this.scale, 0, 0, ratio * this.scale, this.panX * ratio, this.panY * ratio);
    const left = -this.panX / this.scale;
    const top = -this.panY / this.scale;
    const right = left + width / this.scale;
    const bottom = top + height / this.scale;
    const selected = this.selectionHighlight();
    const highlight = selected?.nodes ?? this.highlight();
    const focus = this.rootId();
    const placed = new Map(this.sim.nodes().map((node) => [node.id, node]));
    const visible = (id: string): { x: number; y: number; visual: DisplayNode } | null => {
      const visual = this.visuals.get(id);
      const node = placed.get(id);
      if (!visual || !node || !this.shown(visual) || node.x == null || node.y == null) return null;
      return { x: node.x, y: node.y, visual };
    };
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.35, settings.linkThickness) / this.scale;
    const highlightedLink = (link: GraphLink) => selected ? selected.links.has(link) :
      Boolean(highlight?.has(link.source) && highlight.has(link.target));
    this.strokeLinks(ctx, theme, highlightedLink, Boolean(highlight), visible, left, top, right, bottom, false);
    if (highlight) this.strokeLinks(ctx, theme, highlightedLink, true, visible, left, top, right, bottom, true);
    if (selected?.trace.size) {
      ctx.lineWidth = 2.5 / this.scale;
      ctx.setLineDash([5 / this.scale, 3 / this.scale]);
      this.strokeLinks(ctx, theme, (link) => selected.trace.has(link), true, visible, left, top, right, bottom, true, theme.focus);
      ctx.setLineDash([]);
    }
    if (settings.arrows) this.drawArrows(ctx, theme, highlightedLink, Boolean(highlight), visible, left, top, right, bottom);
    this.drawNodes(ctx, theme, settings, highlight, focus, false, left, top, right, bottom);
    this.drawNodes(ctx, theme, settings, highlight, focus, true, left, top, right, bottom);
    const fade = labelAlpha(this.scale, settings.textFade);
    if (fade > 0.04 || highlight) this.drawLabels(ctx, theme, highlight, fade, left, top, right, bottom);
    ctx.globalAlpha = 1;
  }

  private strokeLinks(
    ctx: CanvasRenderingContext2D,
    theme: GraphThemeColors,
    highlightedLink: (link: GraphLink) => boolean,
    hasHighlight: boolean,
    visible: (id: string) => { x: number; y: number; visual: DisplayNode } | null,
    left: number,
    top: number,
    right: number,
    bottom: number,
    hot: boolean,
    color = hot ? theme.label : theme.link
  ): void {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.globalAlpha = hot ? 0.95 : hasHighlight ? 0.16 : 1;
    for (const link of this.full?.links ?? []) {
      const a = visible(link.source);
      const b = visible(link.target);
      if (!a || !b) continue;
      if (hot !== highlightedLink(link)) continue;
      if (!intersects(a.x, a.y, b.x, b.y, left, top, right, bottom)) continue;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
  }

  private drawArrows(
    ctx: CanvasRenderingContext2D,
    theme: GraphThemeColors,
    highlightedLink: (link: GraphLink) => boolean,
    hasHighlight: boolean,
    visible: (id: string) => { x: number; y: number; visual: DisplayNode } | null,
    left: number,
    top: number,
    right: number,
    bottom: number
  ): void {
    const size = 7 / this.scale;
    for (const link of this.full?.links ?? []) {
      const a = visible(link.source);
      const b = visible(link.target);
      if (!a || !b || !intersects(a.x, a.y, b.x, b.y, left, top, right, bottom)) continue;
      const linked = highlightedLink(link);
      ctx.globalAlpha = hasHighlight ? (linked ? 0.95 : 0.16) : 0.8;
      ctx.fillStyle = linked ? theme.label : theme.link;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy) || 1;
      const ux = dx / length;
      const uy = dy / length;
      const endX = b.x - ux * (b.visual.radius + 1.5 / this.scale);
      const endY = b.y - uy * (b.visual.radius + 1.5 / this.scale);
      ctx.beginPath();
      ctx.moveTo(endX, endY);
      ctx.lineTo(endX - ux * size - uy * size * 0.42, endY - uy * size + ux * size * 0.42);
      ctx.lineTo(endX - ux * size + uy * size * 0.42, endY - uy * size - ux * size * 0.42);
      ctx.closePath();
      ctx.fill();
    }
  }

  private drawNodes(
    ctx: CanvasRenderingContext2D,
    theme: GraphThemeColors,
    settings: GraphSettings,
    highlight: Set<string> | null,
    focus: string | null,
    hot: boolean,
    left: number,
    top: number,
    right: number,
    bottom: number
  ): void {
    for (const node of this.sim.nodes()) {
      const visual = this.visuals.get(node.id);
      if (!visual || !this.shown(visual) || node.x == null || node.y == null) continue;
      const isHot = !highlight || highlight.has(node.id);
      if (hot !== isHot) continue;
      if (node.x < left - 40 || node.x > right + 40 || node.y < top - 40 || node.y > bottom + 40) continue;
      ctx.globalAlpha = (isHot ? 1 : 0.22) * (visual.unresolved ? 0.45 : 1);
      const level = this.distances().levels.get(node.id);
      ctx.fillStyle = this.colorMode() === 'groups' ? nodeColor(visual, settings.groups, theme) :
        level === undefined ? nodeColor(visual, [], theme) : this.levelColor(level);
      ctx.beginPath();
      ctx.arc(node.x, node.y, visual.radius, 0, Math.PI * 2);
      ctx.fill();
      if (isHot) {
        ctx.lineWidth = 1 / this.scale;
        ctx.strokeStyle = theme.bg;
        ctx.stroke();
      }
      const selected = node.id === this.selectedId();
      if (node.id === focus || selected || (isHot && highlight && node.id === this.hoverId)) {
        ctx.globalAlpha = isHot ? 1 : 0.5;
        ctx.beginPath();
        ctx.arc(node.x, node.y, visual.radius + 3.2 / this.scale, 0, Math.PI * 2);
        ctx.strokeStyle = selected || node.id === this.hoverId ? theme.label : theme.focus;
        ctx.lineWidth = (selected ? 2.4 : 1.6) / this.scale;
        ctx.stroke();
      }
    }
  }

  private drawLabels(
    ctx: CanvasRenderingContext2D,
    theme: GraphThemeColors,
    highlight: Set<string> | null,
    fade: number,
    left: number,
    top: number,
    right: number,
    bottom: number
  ): void {
    ctx.fillStyle = theme.label;
    const label = this.platform.mobile() ? 17 : 13;
    const labelMin = this.platform.mobile() ? 16 : 11;
    const labelMax = this.platform.mobile() ? 22 : 15;
    ctx.font = `${Math.max(labelMin, Math.min(labelMax, label / Math.max(this.scale, 0.35))) / this.scale}px ${this.font}`;
    ctx.textBaseline = 'middle';
    for (const node of this.sim.nodes()) {
      const visual = this.visuals.get(node.id);
      if (!visual || !this.shown(visual) || node.x == null || node.y == null) continue;
      if (node.x < left - 80 || node.x > right + 20 || node.y < top - 20 || node.y > bottom + 20) continue;
      const forced = Boolean(highlight?.has(node.id));
      if (!forced && fade <= 0.04) continue;
      if (highlight && !forced) continue;
      ctx.globalAlpha = forced ? 1 : fade * (visual.unresolved ? 0.55 : 0.92);
      ctx.fillText(visual.label, node.x + visual.radius + 4 / this.scale, node.y);
    }
  }

  private highlight(): Set<string> | null {
    if (!this.hoverId) return null;
    return new Set([this.hoverId, ...(this.neighbors.get(this.hoverId) ?? [])]);
  }

}

function forcesOf(settings: GraphSettings): ForceTuning {
  return {
    center: settings.centerForce,
    repel: settings.repelForce,
    link: settings.linkForce,
    linkDistance: settings.linkDistance
  };
}

function adjacency(links: readonly GraphLink[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const link of links) {
    const from = map.get(link.source) ?? new Set<string>();
    from.add(link.target);
    map.set(link.source, from);
    const to = map.get(link.target) ?? new Set<string>();
    to.add(link.source);
    map.set(link.target, to);
  }
  return map;
}

function intersects(x1: number, y1: number, x2: number, y2: number, left: number, top: number, right: number, bottom: number): boolean {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  return maxX >= left && minX <= right && maxY >= top && minY <= bottom;
}

function themeOf(canvas: HTMLCanvasElement): GraphThemeColors {
  const style = getComputedStyle(canvas);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    bg: read('--graph-bg', '#1e1e1e'),
    node: read('--graph-node', '#b7bcc3'),
    link: read('--graph-link', 'rgba(200, 200, 200, 0.28)'),
    tag: read('--graph-tag', '#c084fc'),
    attachment: read('--graph-attachment', '#e0a060'),
    unresolved: read('--graph-unresolved', '#8d939b'),
    label: read('--graph-label', '#e6e6e6'),
    focus: read('--graph-focus', '#a78bfa')
  };
}
