import { ComponentFileComponent } from './component-file.component';
import { isComponentInstancePath } from './lib/component-library';
import { NgTemplateOutlet } from '@angular/common';
import { AfterViewInit, Component, ElementRef, HostListener, OnDestroy, computed, effect, inject, input, output, signal, untracked, viewChild, viewChildren } from '@angular/core';
import { DomSanitizer, type SafeHtml, type SafeResourceUrl } from '@angular/platform-browser';
import { EditorComponent } from './editor.component';
import { IconComponent } from './icon.component';
import {
  canvasColorHex,
  newCanvasId,
  parseCanvas,
  rgbChannels,
  serializeCanvas,
  type CanvasEdge,
  type CanvasEdgeStyle,
  type CanvasFile,
  type CanvasFileNode,
  type CanvasGroupNode,
  type CanvasNode,
  type CanvasShape,
  type CanvasSide,
  type CanvasTextNode
} from './lib/canvas';

import {
  alignNodes,
  applyDrag,
  arrangeNodes,
  boundsOf,
  childIds,
  cloneSelection,
  distributeNodes,
  edgePath,
  expandMoving,
  polylineMidpoint,
  presentationOrder,
  intersects,
  nearestSide,
  oppositeSide,
  sidePoint,
  snap,
  type AlignMode,
  type Rect
} from './lib/canvas-edit';
import { renderMarkdown, toggleTask } from './lib/markdown';
import { basename, isImagePath, isMarkdownPath } from './lib/paths';
import { PointerSession, applyPinch, pointerDistance, pointerMidpoint } from './lib/pinch';
import { canvasSyncPlan, gestureWrites, type GestureKind } from './lib/remote-sync';
import { parseWikiLinks, resolveLinkTarget } from './lib/wikilinks';
import { PlatformService } from './platform.service';
import { VaultService } from './vault.service';

interface Point {
  x: number;
  y: number;
}

type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

type Drag =
  | { kind: 'pan'; x: number; y: number; panX: number; panY: number }
  | { kind: 'move'; x: number; y: number; starts: Map<string, { x: number; y: number }> }
  | { kind: 'resize'; x: number; y: number; id: string; handle: ResizeHandle; box: Rect }
  | { kind: 'link'; id: string; side: CanvasSide; x: number; y: number }
  | { kind: 'marquee'; x: number; y: number; origin: Point; additive: boolean; base: string[] };

type EdgeArrowMode = 'none' | 'start' | 'end' | 'both';

@Component({
  selector: 'app-canvas-view',
  imports: [ComponentFileComponent,IconComponent, NgTemplateOutlet, EditorComponent],
  template: `
    <div class="canvas-view" data-testid="canvas-view" [class.is-locked]="readOnly()" [class.is-presenting]="presenting()" [class.is-space]="space" (contextmenu)="onContext($event)">
      @if (searchOpen()) {
        <form class="canvas-search" (submit)="nextHit($event)">
          <app-icon name="search" />
          <input #finder placeholder="Find on this canvas" [value]="query()" (input)="query.set($any($event.target).value)" />
          <span class="quiet">{{ hitCount() }}</span>
          <button type="button" class="icon-btn" title="Close" (click)="searchOpen.set(false)"><app-icon name="x" /></button>
        </form>
      }
      @if (problem()) {
        <p class="canvas-problem">{{ problem() }}</p>
      } @else {
        <div
          #viewport
          class="canvas-viewport"
          [class.is-panning]="panning()" [class.pan-anywhere]="space"
          (pointerdown)="pointerDown($event)"
          (pointermove)="pointerMove($event)"
          (pointerup)="pointerUp($event)"
          (pointercancel)="pointerUp($event)"
          (wheel)="wheel($event)"
          (dblclick)="doubleClick($event)"
          (click)="click($event)"
          (dragover)="onDragOver($event)"
          (drop)="onDrop($event)"
          (keydown)="onKey($event)"
          tabindex="0"
        >
          <div class="canvas-wrapper canvas-world" [style.width.px]="board().width" [style.height.px]="board().height" [style.transform]="transform()">
            <svg class="canvas-edges" [attr.width]="board().width" [attr.height]="board().height">
              <defs>
                @for (arrow of arrows(); track arrow.id) {
                  <marker [attr.id]="arrow.id" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
                    <path d="M0,0 L8,3 L0,6 Z" [attr.fill]="arrow.color" />
                  </marker>
                }
              </defs>
              @if (draft(); as line) {
                <path class="canvas-draft" [attr.d]="line" />
              }
              @if (marquee(); as box) {
                <rect class="canvas-marquee" [attr.x]="box.x" [attr.y]="box.y" [attr.width]="box.width" [attr.height]="box.height" />
              }
              @for (edge of drawnEdges(); track edge.id) {
                <path class="canvas-display-path" [attr.data-edge]="edge.id" [attr.d]="edge.d" [attr.stroke]="edge.color" [attr.marker-start]="edge.markerStart" [attr.marker-end]="edge.markerEnd" [class.is-selected]="edge.id === selectedEdge()" />
                <path class="canvas-edge-hit" [attr.d]="edge.d" [attr.stroke-width]="18 / zoom()" (pointerdown)="selectEdge(edge.id, $event)" (dblclick)="editEdge(edge.id, $event)" />
                @if (edge.label && edgeLabelEdit()?.id !== edge.id) {
                  <g class="canvas-path-label" (pointerdown)="selectEdge(edge.id, $event)" (dblclick)="editEdge(edge.id, $event)">
                    <rect [attr.x]="edge.labelX - labelWidth(edge.label) / 2" [attr.y]="edge.labelY - 14" [attr.width]="labelWidth(edge.label)" height="28" rx="14" [attr.fill]="edge.color" />
                    <text [attr.x]="edge.labelX" [attr.y]="edge.labelY + 4" text-anchor="middle">{{ edge.label }}</text>
                  </g>
                }
              }
            </svg>
            @for (node of groups(); track node.id) {
              <div
                class="canvas-node canvas-node-group"
                [class.is-selected]="isSelected(node.id)"
                [class.is-hit]="isHit(node)"
                [class.is-dim]="presenting() && !slideVisible(node)"
                [attr.data-node]="node.id"
                [style.transform]="'translate(' + node.x + 'px,' + node.y + 'px)'"
                [style.width.px]="node.width"
                [style.height.px]="node.height"
                [style.--canvas-color]="channels(node.color)"
              >
                @if (editing() === node.id) {
                  <input class="canvas-group-edit" [value]="node.label || ''" (blur)="commitLabel(node.id, $event)" (keydown.enter)="$any($event.target).blur()" />
                } @else {
                  <div class="canvas-group-label">{{ node.label || 'Group' }}</div>
                }
                <div class="canvas-node-container" [style.border-color]="hex(node.color) || 'var(--line)'" [style.background-image]="groupImage(node)" [style.background-size]="groupSize(node)"></div>
                @if (isPrimary(node.id)) {
                  <ng-container *ngTemplateOutlet="handles; context: { id: node.id }" />
                }
              </div>
            }
            @for (node of cards(); track node.id) {
              <div
                class="canvas-node"
                [class.canvas-node-text]="node.type === 'text'"
                [class.canvas-node-file]="node.type === 'file'"
                [class.canvas-node-link]="node.type === 'link'"
                [class]="'shape-' + (node.shape || 'rounded')"
                [class.is-selected]="isSelected(node.id)"
                [class.is-hit]="isHit(node)"
                [class.is-dim]="presenting() && !slideVisible(node)"
                [attr.data-node]="node.id"
                [style.transform]="'translate(' + node.x + 'px,' + node.y + 'px)'"
                [style.width.px]="node.width"
                [style.height.px]="node.height"
                [style.--canvas-color]="channels(node.color)"
              >
                <div class="canvas-node-container" [style.border-color]="hex(node.color) || 'transparent'" [style.background]="tint(node.color)">
                  @switch (node.type) {
                    @case ('text') {
                      @if (editing() === node.id) {
                        <textarea class="canvas-editor" [value]="node.text" (blur)="commitText(node.id, $event)"></textarea>
                      } @else if (showDetail(node)) {
                        <div class="canvas-node-content markdown-embed">
                          <div class="markdown-preview-view markdown-rendered" [innerHTML]="htmlFor(node)"></div>
                        </div>
                      } @else {
                        <div class="canvas-lod">{{ excerpt(node) }}</div>
                      }
                    }
                    @case ('file') {
                      <div class="canvas-node-content">
                        @if (editing() === node.id && markdownPath(node.file); as notePath) {
                          <div class="card-editor">
                            <app-editor [path]="notePath" mode="live" (openLink)="openLink.emit($event)" />
                          </div>
                        } @else if (componentPath(node.file); as componentFile) {
                          @if(showDetail(node)) {<app-component-file [path]="componentFile" [embedded]="true" [readonly]="true" (openLink)="openLink.emit($event)" (click)="$event.stopPropagation()" (dblclick)="$event.stopPropagation()" />} @else {<div class="canvas-lod">{{fileName(node.file)}}</div>}
                        } @else if (imageUrl(node.file); as src) {
                          <img [src]="src" [alt]="fileName(node.file)" />
                        } @else if (noteHtml(node.file); as note) {
                          <div class="markdown-preview-view markdown-rendered file-note" [innerHTML]="note"></div>
                        } @else {
                          <div class="media-missing"><span>{{ fileName(node.file) }}</span><small>Not in this vault</small></div>
                        }
                        <div class="card-actions">
                          @if (markdownPath(node.file) && !readOnly()) {
                            <button type="button" title="Edit in this card" (click)="editInCard(node, $event)">{{ editing() === node.id ? 'Done' : 'Edit' }}</button>
                          }
                          <button type="button" title="Open" (click)="openCard(node, false, $event)">Open</button>
                          <button type="button" title="Open in new tab" (click)="openCard(node, true, $event)">New tab</button>
                        </div>
                      </div>
                    }
                    @case ('link') {
                      <div class="canvas-node-content link-card">
                        @if (frameUrl(node.url); as src) {
                          <iframe [src]="src" [title]="node.url" sandbox="allow-scripts allow-popups allow-forms" referrerpolicy="no-referrer"></iframe>
                        } @else {
                          <a class="external-link" [href]="node.url" target="_blank" rel="noopener noreferrer">{{ node.url }}</a>
                        }
                      </div>
                    }
                  }
                </div>
                @if (isPrimary(node.id)) {
                  <ng-container *ngTemplateOutlet="handles; context: { id: node.id }" />
                  @for (side of sides; track side) {
                    <button type="button" class="port" [attr.data-port]="side" [class]="'port port-' + side" [attr.aria-label]="'Connect from ' + side"></button>
                  }
                }
              </div>
            }
          </div>
        </div>
      }
      <ng-template #connectorControls let-connector>
          <div class="dock-row edge-tools" data-testid="canvas-connector-tools">
            <label>Arrows
              <select aria-label="Connector arrows" [value]="arrowMode(connector)" [disabled]="readOnly()"
                (change)="setArrows(connector.id, $any($event.target).value)">
                <option value="none">None</option>
                <option value="start">Start</option>
                <option value="end">End</option>
                <option value="both">Both</option>
              </select>
            </label>
            <label>Path
              <select aria-label="Connector path" [value]="connector.style ?? 'curve'" [disabled]="readOnly()"
                (change)="setEdgeStyle(connector.id, $any($event.target).value)">
                <option value="curve">Curve</option>
                <option value="straight">Straight</option>
                <option value="step">Step</option>
                <option value="avoid">Around cards</option>
              </select>
            </label>
            <button type="button" class="view-control" [disabled]="readOnly()" (click)="beginEdgeLabel(connector.id)">Edit label</button>
          </div>
      </ng-template>
      @if (!presenting()) {
        @if (edgeLabelEdit(); as edit) {
          @if (connectorLabelPosition(); as position) {
            <input #connectorLabel class="canvas-connector-label" type="text" aria-label="Connector label"
              placeholder="Text or emoji" [value]="edit.label" [style.left.px]="position.x" [style.top.px]="position.y"
              (keydown)="onEdgeLabelKey($event, connectorLabel)" (blur)="finishEdgeLabel(connectorLabel.value)" />
          }
        } @else if (!useConnectorDock()) {
          @if (selectedConnector(); as connector) {
            @if (connectorToolbarPosition(); as position) {
              <div #connectorToolbar class="canvas-connector-toolbar" [style.left.px]="position.x" [style.top.px]="position.y">
                <ng-container *ngTemplateOutlet="connectorControls; context: { $implicit: connector }" />
              </div>
            }
          }
        }
      }
      <ng-template #handles let-id="id">
        @for (handle of handlesList; track handle) {
          <button type="button" class="resize-handle" [class]="'resize-handle handle-' + handle" [attr.data-resize]="handle" [attr.aria-label]="'Resize ' + handle"></button>
        }
      </ng-template>
      <div class="canvas-dock" (pointerdown)="$event.stopPropagation()">
        <div class="dock-row">
          <button type="button" class="icon-btn" title="Add card" [disabled]="readOnly()" (click)="addText()"><app-icon name="type" /></button>
          <button type="button" class="icon-btn" title="Add note from vault" [disabled]="readOnly()" (click)="togglePopover('notes')"><app-icon name="file" /></button>
          <button type="button" class="icon-btn" title="Add media" [disabled]="readOnly()" (click)="mediaPicker.click()"><app-icon name="image" /></button>
          <button type="button" class="icon-btn" title="Add web link" [disabled]="readOnly()" (click)="togglePopover('link')"><app-icon name="link" /></button>
          <button type="button" class="icon-btn" title="Add group" [disabled]="readOnly()" (click)="addGroup()"><app-icon name="group" /></button>
          <input #mediaPicker type="file" accept="image/*,video/*,audio/*" hidden (change)="onMedia($event)" />
        </div>
        @if (popover() === 'notes') {
          <div class="dock-pop">
            @for (path of notes(); track path) {
              <button type="button" (click)="addNote(path)">{{ path }}</button>
            } @empty { <p class="quiet">No notes in this vault.</p> }
          </div>
        }
        @if (popover() === 'link') {
          <form class="dock-pop link-draft" (submit)="commitLink($event)">
            <input name="url" type="url" placeholder="https://" required />
            <button type="submit">Add</button>
          </form>
        }
        <div class="dock-row">
          <button type="button" class="icon-btn" title="Zoom out" (click)="zoomBy(1 / 1.15)"><app-icon name="zoom-out" /></button>
          <button type="button" class="zoom-label" title="Reset zoom" (click)="resetZoom()">{{ zoomPercent() }}%</button>
          <button type="button" class="icon-btn" title="Zoom in" (click)="zoomBy(1.15)"><app-icon name="zoom-in" /></button>
          <button type="button" class="icon-btn" title="Zoom to fit" (click)="fit()"><app-icon name="scan" /></button>
          <button type="button" class="icon-btn" title="Zoom to selection" [disabled]="!selection().length" (click)="zoomSelection()"><app-icon name="focus" /></button>
        </div>
        <div class="dock-row">
          <button type="button" class="icon-btn" title="Undo (Ctrl+Z)" [disabled]="readOnly()" (click)="undo()"><app-icon name="undo" /></button>
          <button type="button" class="icon-btn" title="Redo (Ctrl+Shift+Z)" [disabled]="readOnly()" (click)="redo()"><app-icon name="redo" /></button>
          <button type="button" class="icon-btn" title="Snap to grid" [class.active]="snapOn()" (click)="snapOn.update((on) => !on)"><app-icon name="grid" /></button>
          <button type="button" class="icon-btn" title="Minimap" [class.active]="minimap()" (click)="minimap.update((on) => !on)"><app-icon name="map" /></button>
          <button type="button" class="icon-btn" title="Present" (click)="present()"><app-icon name="present" /></button>
          <button type="button" class="icon-btn" [title]="locked() ? 'Unlock canvas' : 'Lock canvas'" [class.active]="locked()" (click)="toggleLock()"><app-icon [name]="locked() ? 'lock' : 'unlock'" /></button>
        </div>
        @if (useConnectorDock() && !edgeLabelEdit()) {
          @if (selectedConnector(); as connector) {
            <ng-container *ngTemplateOutlet="connectorControls; context: { $implicit: connector }" />
          }
        }
        @if (selection().length) {
          <div class="dock-row">
            @for (swatch of swatches; track swatch) {
              <button type="button" class="swatch" [style.background]="hex(swatch)" [disabled]="readOnly()" (click)="paint(swatch)" [attr.aria-label]="'Color ' + swatch"></button>
            }
            <input type="color" title="Custom color" [disabled]="readOnly()" (input)="paint($any($event.target).value)" />
            <button type="button" class="icon-btn" title="Rectangle" (click)="setShape('rectangle')"><app-icon name="square" /></button>
            <button type="button" class="icon-btn" title="Rounded" (click)="setShape('rounded')"><app-icon name="squircle" /></button>
            <button type="button" class="icon-btn" title="Pill" (click)="setShape('pill')"><app-icon name="pill" /></button>
            <button type="button" class="icon-btn" title="Diamond" (click)="setShape('diamond')"><app-icon name="diamond" /></button>
            <button type="button" class="icon-btn" title="Delete" [disabled]="readOnly()" (click)="removeSelected()"><app-icon name="trash" /></button>
          </div>
        }
        @if (selection().length > 1) {
          <div class="dock-row">
            <button type="button" class="icon-btn" title="Align left" (click)="align('left')"><app-icon name="align-left" /></button>
            <button type="button" class="icon-btn" title="Align right" (click)="align('right')"><app-icon name="align-right" /></button>
            <button type="button" class="icon-btn" title="Align top" (click)="align('top')"><app-icon name="align-top" /></button>
            <button type="button" class="icon-btn" title="Align bottom" (click)="align('bottom')"><app-icon name="align-bottom" /></button>
            <button type="button" class="icon-btn" title="Distribute horizontally" (click)="distribute('x')">H</button>
            <button type="button" class="icon-btn" title="Distribute vertically" (click)="distribute('y')">V</button>
            <button type="button" class="icon-btn" title="Arrange" (click)="arrange()">Grid</button>
            <button type="button" class="icon-btn" title="Group selection" (click)="groupSelection()">Group</button>
          </div>
        }
      </div>
      @if (platform.mobile()) {
        <div class="mobile-canvas-tools" data-testid="mobile-canvas-tools" (pointerdown)="$event.stopPropagation()">
          @if (readonly() === undefined) { <button type="button" data-testid="canvas-edit-toggle" (click)="toggleMobileEdit()">{{ mobileEdit() ? 'Done' : 'Edit' }}</button> }
          <button type="button" data-testid="canvas-fit" (click)="fit()">Fit</button>
          <button type="button" data-testid="canvas-minimap" [class.active]="minimap()" (click)="minimap.update((on) => !on)">Map</button>
          @if (!readOnly()) {
            <button type="button" data-testid="canvas-add" (click)="addMode.set('menu'); addSheet.set(true)">+</button>
          }
        </div>
      }
      @if (platform.mobile() && sheetNode(); as node) {
        <div class="sheet-backdrop" data-testid="canvas-card-sheet" (click)="cardSheetId.set(null)" (pointerdown)="$event.stopPropagation()">
          <div class="sheet" (click)="$event.stopPropagation()">
            <header><strong>Card</strong></header>
            @if (node.type === 'text' || node.type === 'group') {
              <textarea [value]="sheetDraft()" (input)="sheetDraft.set($any($event.target).value)"></textarea>
              <button type="button" class="primary" (click)="saveSheet()">Save</button>
            } @else if (node.type === 'file') {
              <p>{{ node.file }}</p>
              <button type="button" class="primary" (click)="openCard(node, false); cardSheetId.set(null)">Open note</button>
            } @else if (node.type === 'link') {
              <input [value]="sheetDraft()" (input)="sheetDraft.set($any($event.target).value)" />
              <button type="button" class="primary" (click)="saveSheet()">Save</button>
            }
          </div>
        </div>
      }
      @if (platform.mobile() && addSheet()) {
        <div class="sheet-backdrop" data-testid="canvas-add-sheet" (click)="addSheet.set(false)" (pointerdown)="$event.stopPropagation()">
          <div class="sheet" (click)="$event.stopPropagation()">
            @if (addMode() === 'menu') {
              <button type="button" class="sheet-row" (click)="addText(); addSheet.set(false)">Text card</button>
              <button type="button" class="sheet-row" (click)="addMode.set('notes')">Note card</button>
              <button type="button" class="sheet-row" (click)="addMode.set('link')">Link card</button>
              <button type="button" class="sheet-row" (click)="mediaPicker.click()">Image card</button>
            } @else if (addMode() === 'notes') {
              @for (note of notes(); track note) {
                <button type="button" class="sheet-row" (click)="addNote(note); addSheet.set(false)">{{ note }}</button>
              }
            } @else {
              <form (submit)="commitLink($event); addSheet.set(false)">
                <input name="url" type="url" placeholder="https://" required />
                <button type="submit" class="primary">Add link</button>
              </form>
            }
          </div>
        </div>
      }
      @if (presenting()) {
        <div class="present-bar" (pointerdown)="$event.stopPropagation()">
          <button type="button" class="icon-btn" title="Previous (Left)" (click)="stepSlide(-1)">‹</button>
          <span>{{ slide() + 1 }} / {{ slides().length }}</span>
          <button type="button" class="icon-btn" title="Next (Right)" (click)="stepSlide(1)">›</button>
          <button type="button" class="icon-btn" title="Leave presentation (Escape)" (click)="exitPresent()"><app-icon name="x" /></button>
        </div>
      }
      @if (minimap()) {
        <svg class="minimap" [attr.viewBox]="minimapView()" (pointerdown)="minimapPan($event)">
          @for (node of doc().nodes; track node.id) {
            <rect [attr.x]="node.x" [attr.y]="node.y" [attr.width]="node.width" [attr.height]="node.height" />
          }
          <rect class="minimap-view" [attr.x]="camera().x" [attr.y]="camera().y" [attr.width]="camera().width" [attr.height]="camera().height" />
        </svg>
      }
      @if (menu(); as item) {
        <div class="menu canvas-menu" [style.left.px]="item.x" [style.top.px]="item.y" (pointerdown)="$event.stopPropagation()">
          @if (item.node; as node) {
            @if (node.type === 'text' || node.type === 'group') {
              <button type="button" (click)="editing.set(node.id); menu.set(null)">Edit</button>
            }
            @if (node.type === 'text') {
              <button type="button" (click)="convertToFile(node)">Convert card to note</button>
            }
            @if (node.type === 'file') {
              @if (markdownPath(node.file) && !readOnly()) {
                <button type="button" (click)="editInCard(node); menu.set(null)">Edit in card</button>
              }
              <button type="button" (click)="openCard(node, false); menu.set(null)">Open</button>
              <button type="button" (click)="openCard(node, true); menu.set(null)">Open in new tab</button>
            }
            @if (node.type === 'group') {
              <button type="button" (click)="setGroupBackground(node)">Set background</button>
              <button type="button" (click)="ungroup(node.id)">Ungroup</button>
            }
            <button type="button" (click)="zoomToNode(node.id)">Zoom to node</button>
            <button type="button" (click)="duplicateIds([node.id]); menu.set(null)">Duplicate</button>
            <button type="button" (click)="removeIds([node.id])">Remove</button>
          } @else {
            <button type="button" (click)="pasteClipboard()">Paste</button>
            <button type="button" (click)="selectAll(); menu.set(null)">Select all</button>
            <button type="button" (click)="fit(); menu.set(null)">Zoom to fit</button>
            <button type="button" (click)="present()">Present</button>
          }
        </div>
      }
    </div>
  `
})
export class CanvasViewComponent implements AfterViewInit, OnDestroy {
  protected componentPath(file:string):string|null {const path=this.resolveFile(file);return path&&isComponentInstancePath(path)?path:null;}
  readonly path = input.required<string>();
  readonly readonly = input<boolean | undefined>(undefined);
  private unregisterEditor?: () => void;
  protected editingEnabled(): boolean { return this.readonly() === undefined ? this.mobileEdit() : !this.readonly(); }
  readonly openLink = output<{ target: string; path?: string; heading?: string; newTab?: boolean }>();

  private readonly vault = inject(VaultService);
  protected readonly platform = inject(PlatformService);
  private readonly pointers = new PointerSession();
  private readonly sanitizer = inject(DomSanitizer);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly cardEditors = viewChildren(EditorComponent);
  private readonly viewport = viewChild<ElementRef<HTMLElement>>('viewport');
  private readonly finder = viewChild<ElementRef<HTMLInputElement>>('finder');
  private readonly connectorToolbar = viewChild<ElementRef<HTMLElement>>('connectorToolbar');
  private readonly connectorToolbarSize = signal({ w: 330, h: 96 });
  private readonly connectorLabel = viewChild<ElementRef<HTMLInputElement>>('connectorLabel');
  private readonly origin = `canvas:${crypto.randomUUID()}`;
  protected readonly doc = signal<CanvasFile>({ nodes: [], edges: [] });
  protected readonly problem = signal('');
  protected readonly selection = signal<string[]>([]);
  protected readonly selectedEdge = signal<string | null>(null);
  protected readonly edgeLabelEdit = signal<{ id: string; label: string } | null>(null);
  protected readonly selectedConnector = computed(() => this.doc().edges.find((edge) => edge.id === this.selectedEdge()));
  protected readonly editing = signal<string | null>(null);
  protected readonly popover = signal<'notes' | 'link' | null>(null);
  protected readonly searchOpen = signal(false);
  protected readonly query = signal('');
  protected readonly menu = signal<{ x: number; y: number; node: CanvasNode | null } | null>(null);
  protected readonly panX = signal(36);
  protected readonly panY = signal(28);
  protected readonly zoom = signal(1);
  protected readonly snapOn = signal(true);
  protected readonly minimap = signal(false);
  protected readonly locked = signal(false);
  protected readonly presenting = signal(false);
  protected readonly mobileEdit = signal(false);
  protected readonly cardSheetId = signal<string | null>(null);
  protected readonly sheetDraft = signal('');
  protected readonly addSheet = signal(false);
  protected readonly addMode = signal<'menu' | 'notes' | 'link'>('menu');
  private pressOrigin = { x: 0, y: 0 };
  private pressNodeId: string | null = null;
  protected readonly slide = signal(0);
  protected readonly marquee = signal<Rect | null>(null);
  protected readonly draft = signal<string | null>(null);
  protected readonly viewSize = signal({ w: 1400, h: 900 });
  protected readonly sides: CanvasSide[] = ['top', 'right', 'bottom', 'left'];
  protected readonly handlesList: ResizeHandle[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
  protected readonly swatches = ['1', '2', '3', '4', '5', '6'];
  protected space = false;
  protected readonly panning = signal(false);
  private suppressClickUntil = 0;
  private drag: Drag | null = null;
  private beforeDrag: CanvasFile | null = null;
  private history: CanvasFile[] = [];
  private future: CanvasFile[] = [];
  private resizeObserver: ResizeObserver | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingFrame = false;
  private loadedPath = '';
  private applied = '';
  private readonly htmlCache = new Map<string, SafeHtml>();

  protected readonly groups = computed(() => this.doc().nodes.filter((node): node is CanvasGroupNode => node.type === 'group'));
  protected readonly cards = computed(() => this.doc().nodes.filter((node) => node.type !== 'group'));
  protected readonly zoomPercent = computed(() => Math.round(this.zoom() * 100));
  protected readonly transform = computed(() => `translate(${this.panX()}px, ${this.panY()}px) scale(${this.zoom()})`);
  protected readonly notes = computed(() => this.vault.filePaths().filter((file) => isMarkdownPath(file)).sort());
  protected readonly slides = computed(() => presentationOrder(this.doc().nodes));
  protected readonly hitCount = computed(() => this.doc().nodes.filter((node) => this.isHit(node)).length);
  protected readonly board = computed(() => {
    let width = 1600;
    let height = 1000;
    for (const node of this.doc().nodes) {
      width = Math.max(width, node.x + node.width + 480);
      height = Math.max(height, node.y + node.height + 360);
    }
    return { width, height };
  });
  protected readonly camera = computed<Rect>(() => {
    const zoom = this.zoom() || 1;
    return {
      x: -this.panX() / zoom,
      y: -this.panY() / zoom,
      width: this.viewSize().w / zoom,
      height: this.viewSize().h / zoom
    };
  });
  protected readonly drawnEdges = computed(() => {
    const byId = new Map(this.doc().nodes.map((node) => [node.id, node]));
    return this.doc().edges.flatMap((edge) => {
      const from = byId.get(edge.fromNode);
      const to = byId.get(edge.toNode);
      if (!from || !to) return [];
      const fromSide = edge.fromSide ?? chooseSide(from, to);
      const toSide = edge.toSide ?? oppositeSide(fromSide);
      const start = sidePoint(from, fromSide);
      const end = sidePoint(to, toSide);
      const color = canvasColorHex(edge.color) ?? '#8a8175';
      const style = edge.style ?? 'curve';
      const obstacles = style === 'avoid'
        ? this.doc().nodes.filter((node) => node.id !== edge.fromNode && node.id !== edge.toNode && node.type !== 'group')
        : [];
      const d = edgePath(start, end, fromSide, toSide, style, obstacles);
      const mid = style === 'curve' ? cubicMid(start, end, fromSide, toSide) : polylineMidpoint(d);
      return [{
        id: edge.id,
        d,
        color,
        markerStart: edge.fromEnd === 'arrow' ? `url(#arrow-from-${edge.id})` : null,
        markerEnd: (edge.toEnd ?? 'arrow') === 'arrow' ? `url(#arrow-${edge.id})` : null,
        label: edge.label,
        labelX: mid.x,
        labelY: mid.y
      }];
    });
  });
  private readonly selectedEdgePoint = computed(() => {
    const edge = this.drawnEdges().find((item) => item.id === (this.edgeLabelEdit()?.id ?? this.selectedEdge()));
    if (!edge) return null;
    return {
      x: this.panX() + edge.labelX * this.zoom(),
      y: this.panY() + edge.labelY * this.zoom()
    };
  });
  protected readonly useConnectorDock = computed(() => this.platform.mobile() || this.viewSize().w < 480);
  protected readonly connectorToolbarPosition = computed(() => {
    const point = this.selectedEdgePoint();
    if (!point) return null;
    const { w, h } = this.viewSize();
    const { w: toolbarWidth, h: toolbarHeight } = this.connectorToolbarSize();
    return {
      x: Math.max(8, Math.min(point.x - toolbarWidth / 2, w - toolbarWidth - 8)),
      y: Math.max(8, Math.min(point.y > toolbarHeight + 16 ? point.y - toolbarHeight - 8 : point.y + 18, h - toolbarHeight - 8))
    };
  });
  protected readonly connectorLabelPosition = computed(() => {
    const point = this.selectedEdgePoint();
    if (!point) return null;
    const { w, h } = this.viewSize();
    const inset = Math.min(98, w / 2);
    return {
      x: Math.max(inset, Math.min(point.x, w - inset)),
      y: Math.max(20, Math.min(point.y, h - 20))
    };
  });
  protected readonly arrows = computed(() => this.drawnEdges().flatMap((edge) => {
    const marks: Array<{ id: string; color: string }> = [];
    if (edge.markerEnd) marks.push({ id: `arrow-${edge.id}`, color: edge.color });
    if (edge.markerStart) marks.push({ id: `arrow-from-${edge.id}`, color: edge.color });
    return marks;
  }));

  constructor() {
    effect(() => {
      if (!this.readonly()) return;
      this.editing.set(null); this.addSheet.set(false); this.cardSheetId.set(null);
      this.popover.set(null); this.edgeLabelEdit.set(null);
    });
    effect(() => {
      const path = this.path();
      this.unregisterEditor?.();
      this.unregisterEditor = this.vault.registerEditor(this.origin, () => path, () => this.flush());
    });
    effect(onCleanup => {
      const toolbar = this.connectorToolbar()?.nativeElement;
      if (!toolbar) return;
      const measure = () => this.connectorToolbarSize.set({ w: toolbar.offsetWidth, h: toolbar.offsetHeight });
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(toolbar);
      onCleanup(() => observer.disconnect());
    });
    effect(() => {
      const path = this.path();
      const text = this.vault.text(path);
      const write = this.vault.lastWrite();
      const plan = canvasSyncPlan({
        pathChanged: this.loadedPath !== path,
        incoming: text,
        applied: this.applied,
        ownWrite: Boolean(write && write.path === path && write.origin === this.origin && this.loadedPath === path)
      });
      if (plan === 'skip') {
        this.applied = text;
        this.loadedPath = path;
        return;
      }
      untracked(() => this.adopt(path, text, plan));
    });
    effect(() => {
      const path = this.path();
      this.locked.set(localStorage.getItem(lockKey(path)) === '1');
    });
    effect(() => {
      for (const file of this.fileRefs()) void this.vault.ensureUrl(file);
    });
  }

  ngAfterViewInit(): void {
    const element = this.viewport()?.nativeElement;
    if (!element) return;
    this.resizeObserver = new ResizeObserver(() => {
      this.viewSize.set({ w: element.clientWidth, h: element.clientHeight });
      if (this.pendingFrame && element.clientHeight > 40) {
        this.pendingFrame = false;
        this.fit();
      }
    });
    this.resizeObserver.observe(element);
    this.viewSize.set({ w: element.clientWidth, h: element.clientHeight });
  }

  ngOnDestroy(): void {
    this.unregisterEditor?.();
    this.resizeObserver?.disconnect();
    if (this.saveTimer) clearTimeout(this.saveTimer);
  }

  async flush(): Promise<void> {
    for (const editor of this.cardEditors()) await editor.flush();
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (this.readOnly() || !this.vault.dirty(this.path())) return;
    await this.vault.writeText(this.path(), serializeCanvas(this.doc()), this.origin);
  }

  protected readOnly(): boolean {
    if (this.readonly() !== undefined) return this.readonly()! || this.locked() || !this.vault.writable();
    if (this.platform.mobile() && !this.mobileEdit()) return true;
    return this.locked() || !this.vault.writable();
  }

  protected toggleMobileEdit(): void {
    if (this.locked() || !this.vault.writable()) return;
    this.mobileEdit.update((on) => !on);
    if (!this.mobileEdit()) {
      this.cardSheetId.set(null);
      this.addSheet.set(false);
    }
  }

  protected sheetNode(): CanvasNode | null {
    const id = this.cardSheetId();
    return id ? this.doc().nodes.find((node) => node.id === id) ?? null : null;
  }

  protected saveSheet(): void {
    const node = this.sheetNode();
    if (!node) {
      this.cardSheetId.set(null);
      return;
    }
    const value = this.sheetDraft();
    const nodes = this.doc().nodes.map((item) => {
      if (item.id !== node.id) return item;
      if (item.type === 'text') return { ...item, text: value };
      if (item.type === 'group') return { ...item, label: value };
      if (item.type === 'link') return { ...item, url: value };
      return item;
    });
    this.commit({ ...this.doc(), nodes });
    this.cardSheetId.set(null);
  }

  protected isSelected(id: string): boolean {
    return this.selection().includes(id);
  }

  protected isPrimary(id: string): boolean {
    return this.selection().at(-1) === id;
  }

  protected hex(color: string | undefined): string | null {
    return canvasColorHex(color);
  }

  protected channels(color: string | undefined): string {
    const hex = canvasColorHex(color);
    return hex ? rgbChannels(hex) : '110 106 134';
  }

  protected tint(color: string | undefined): string {
    const hex = canvasColorHex(color);
    return hex ? `color-mix(in srgb, ${hex} 10%, var(--card))` : 'var(--card)';
  }

  protected showDetail(node: CanvasNode): boolean {
    if (this.zoom() < 0.45) return false;
    return intersects(node, this.cameraPadded());
  }

  protected excerpt(node: CanvasTextNode): string {
    const line = node.text.split('\n').map((row) => row.trim()).find((row) => row && row !== '---');
    return (line ?? 'Card').replace(/^#{1,6}\s+/, '').replace(/[*_`[\]]/g, '').slice(0, 80);
  }

  protected fileName(path: string): string {
    return basename(path);
  }

  protected imageUrl(file: string): string | null {
    const resolved = this.resolveFile(file);
    if (!resolved || !isImagePath(resolved)) return null;
    return this.vault.urls()[resolved] ?? null;
  }

  protected markdownPath(file: string): string | null {
    const resolved = this.resolveFile(file);
    return resolved && isMarkdownPath(resolved) ? resolved : null;
  }

  protected editInCard(node: CanvasFileNode, event?: Event): void {
    event?.stopPropagation();
    event?.preventDefault();
    if (this.readOnly() || !this.markdownPath(node.file)) return;
    if (this.editing() === node.id) {
      this.finishCardEdit();
      return;
    }
    this.editing.set(node.id);
    this.selection.set([node.id]);
  }

  protected slideVisible(node: CanvasNode): boolean {
    const current = this.slides()[this.slide()];
    if (!current) return true;
    if (current.id === node.id) return true;
    if (current.type === 'group') return childIds(this.doc().nodes, current.id).includes(node.id);
    return node.type === 'group' && childIds(this.doc().nodes, node.id).includes(current.id);
  }

  protected present(): void {
    this.menu.set(null);
    if (!this.slides().length) return;
    this.finishCardEdit();
    this.presenting.set(true);
    const root = this.host.nativeElement.querySelector('.canvas-view');
    const frame = () => this.showSlide(0);
    if (root instanceof HTMLElement && root.requestFullscreen) void root.requestFullscreen().then(frame).catch(frame);
    else frame();
  }

  protected exitPresent(): void {
    this.presenting.set(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }

  protected stepSlide(delta: number): void {
    this.showSlide(this.slide() + delta);
  }

  protected noteHtml(file: string): SafeHtml | null {
    const resolved = this.resolveFile(file);
    if (!resolved || !isMarkdownPath(resolved)) return null;
    const text = this.vault.text(resolved);
    if (!text) return null;
    return this.cached(`${resolved}:${text}`, text);
  }

  protected htmlFor(node: CanvasTextNode): SafeHtml {
    return this.cached(`${node.id}:${node.text}`, node.text);
  }

  protected frameUrl(url: string): SafeResourceUrl | null {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return this.sanitizer.bypassSecurityTrustResourceUrl(parsed.toString());
    } catch {
      return null;
    }
  }

  protected groupImage(node: CanvasGroupNode): string | null {
    if (!node.background) return null;
    const resolved = this.resolveFile(node.background) ?? node.background;
    const url = this.vault.urls()[resolved];
    return url ? `url("${url}")` : null;
  }

  protected groupSize(node: CanvasGroupNode): string {
    if (node.backgroundStyle === 'repeat') return 'auto';
    if (node.backgroundStyle === 'ratio') return 'contain';
    return 'cover';
  }

  protected labelWidth(label: string): number {
    return Math.max(56, label.length * 8 + 28);
  }

  protected isHit(node: CanvasNode): boolean {
    const query = this.query().trim().toLowerCase();
    if (!query) return false;
    const blob = node.type === 'text' ? node.text : node.type === 'file' ? node.file : node.type === 'link' ? node.url : node.label ?? '';
    return blob.toLowerCase().includes(query);
  }

  protected arrowMode(edge: CanvasEdge): EdgeArrowMode {
    const start = edge.fromEnd === 'arrow';
    const end = (edge.toEnd ?? 'arrow') === 'arrow';
    return start ? (end ? 'both' : 'start') : (end ? 'end' : 'none');
  }

  protected minimapView(): string {
    const bounds = boundsOf(this.doc().nodes) ?? { x: 0, y: 0, width: 800, height: 600 };
    const pad = 80;
    return `${bounds.x - pad} ${bounds.y - pad} ${bounds.width + pad * 2} ${bounds.height + pad * 2}`;
  }

  protected togglePopover(which: 'notes' | 'link'): void {
    this.popover.update((current) => (current === which ? null : which));
  }

  protected toggleLock(): void {
    const next = !this.locked();
    this.locked.set(next);
    localStorage.setItem(lockKey(this.path()), next ? '1' : '0');
  }

  protected addText(at = this.viewCenter(), connectFrom?: { id: string; side: CanvasSide }): void {
    this.addNode({ id: newCanvasId(), type: 'text', x: at.x, y: at.y, width: 340, height: 180, text: '' }, connectFrom);
  }

  protected addGroup(): void {
    const at = this.viewCenter();
    this.addNode({ id: newCanvasId(), type: 'group', x: at.x - 40, y: at.y - 30, width: 480, height: 320, label: 'Group', color: '4' });
  }

  protected addNote(file: string): void {
    const at = this.viewCenter();
    this.addNode({ id: newCanvasId(), type: 'file', x: at.x, y: at.y, width: 380, height: 260, file });
    this.popover.set(null);
  }

  protected async onMedia(event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.files?.[0]) return;
    await this.addMediaFile(input.files[0], this.viewCenter());
    input.value = '';
  }

  protected commitLink(event: Event): void {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const url = String(new FormData(form).get('url') ?? '');
    const at = this.viewCenter();
    this.addNode({ id: newCanvasId(), type: 'link', x: at.x, y: at.y, width: 360, height: 220, url });
    this.popover.set(null);
  }

  protected paint(color: string | undefined): void {
    const edgeId = this.selectedEdge();
    if (edgeId) {
      this.commit({ ...this.doc(), edges: this.doc().edges.map((edge) => (edge.id === edgeId ? { ...edge, color } : edge)) });
      return;
    }
    const ids = new Set(this.selection());
    if (!ids.size) return;
    this.commit({ ...this.doc(), nodes: this.doc().nodes.map((node) => (ids.has(node.id) ? { ...node, color } : node)) });
  }

  protected setShape(shape: CanvasShape): void {
    const ids = new Set(this.selection());
    this.commit({ ...this.doc(), nodes: this.doc().nodes.map((node) => (ids.has(node.id) ? { ...node, shape } : node)) });
  }

  private setEdgeLabel(id: string, label: string): void {
    this.commit({ ...this.doc(), edges: this.doc().edges.map((edge) => (edge.id === id ? { ...edge, label: label || undefined } : edge)) });
  }

  protected setEdgeStyle(id: string, style: CanvasEdgeStyle): void {
    this.commit({ ...this.doc(), edges: this.doc().edges.map((edge) => (edge.id === id ? { ...edge, style } : edge)) });
  }

  protected setArrows(id: string, mode: EdgeArrowMode): void {
    const fromEnd = mode === 'start' || mode === 'both' ? 'arrow' : 'none';
    const toEnd = mode === 'end' || mode === 'both' ? 'arrow' : 'none';
    this.commit({ ...this.doc(), edges: this.doc().edges.map((edge) => (edge.id === id ? { ...edge, fromEnd, toEnd } : edge)) });
  }

  protected align(mode: AlignMode): void {
    this.commit(alignNodes(this.doc(), this.selection(), mode));
  }

  protected distribute(axis: 'x' | 'y'): void {
    this.commit(distributeNodes(this.doc(), this.selection(), axis));
  }

  protected arrange(): void {
    this.commit(arrangeNodes(this.doc(), this.selection()));
  }

  protected groupSelection(): void {
    const picked = this.doc().nodes.filter((node) => this.selection().includes(node.id) && node.type !== 'group');
    const bounds = boundsOf(picked);
    if (!bounds) return;
    const group: CanvasGroupNode = {
      id: newCanvasId(),
      type: 'group',
      x: bounds.x - 28,
      y: bounds.y - 36,
      width: bounds.width + 56,
      height: bounds.height + 64,
      label: 'Group',
      color: '6'
    };
    this.commit({ ...this.doc(), nodes: [group, ...this.doc().nodes] });
    this.selection.set([group.id]);
  }

  protected ungroup(id: string): void {
    this.commit({ ...this.doc(), nodes: this.doc().nodes.filter((node) => node.id !== id) });
    this.menu.set(null);
  }

  protected setGroupBackground(node: CanvasGroupNode): void {
    const images = this.vault.filePaths().filter((file) => isImagePath(file));
    const picked = images[0];
    const styles = ['cover', 'ratio', 'repeat'] as const;
    if (!picked) {
      this.menu.set(null);
      return;
    }
    const index = Math.max(0, styles.indexOf(node.backgroundStyle ?? 'cover'));
    const backgroundStyle = styles[(index + 1) % styles.length] ?? 'cover';
    const clear = node.background === picked && node.backgroundStyle === 'repeat';
    this.commit({
      ...this.doc(),
      nodes: this.doc().nodes.map((item) => (item.id === node.id && item.type === 'group'
        ? { ...item, background: clear ? undefined : picked, backgroundStyle: clear ? undefined : backgroundStyle }
        : item))
    });
    this.menu.set(null);
  }

  protected removeSelected(): void {
    if (this.selectedEdge()) {
      const id = this.selectedEdge();
      this.commit({ ...this.doc(), edges: this.doc().edges.filter((edge) => edge.id !== id) });
      this.selectedEdge.set(null);
      return;
    }
    this.removeIds(this.selection());
  }

  protected zoomBy(factor: number): void {
    this.zoom.set(clamp(this.zoom() * factor, 0.05, 2.8));
  }

  protected fit(): void {
    const bounds = boundsOf(this.doc().nodes);
    if (bounds) this.fitRect(bounds, 1.2);
  }

  protected zoomSelection(): void {
    const bounds = boundsOf(this.doc().nodes.filter((node) => this.selection().includes(node.id)));
    if (bounds) this.fitRect(bounds, 1.5);
  }

  protected resetZoom(): void {
    const viewport = this.viewport()?.nativeElement;
    if (!viewport) {
      this.zoom.set(1);
      return;
    }
    const center = this.worldFrom(viewport.getBoundingClientRect().left + viewport.clientWidth / 2, viewport.getBoundingClientRect().top + viewport.clientHeight / 2);
    this.zoom.set(1);
    this.panX.set(viewport.clientWidth / 2 - center.x);
    this.panY.set(viewport.clientHeight / 2 - center.y);
  }

  protected minimapPan(event: PointerEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const svg = event.currentTarget;
    if (!(svg instanceof SVGSVGElement)) return;
    const rect = svg.getBoundingClientRect();
    const box = svg.viewBox.baseVal;
    const x = box.x + ((event.clientX - rect.left) / rect.width) * box.width;
    const y = box.y + ((event.clientY - rect.top) / rect.height) * box.height;
    const viewport = this.viewport()?.nativeElement;
    if (!viewport) return;
    this.panX.set(viewport.clientWidth / 2 - x * this.zoom());
    this.panY.set(viewport.clientHeight / 2 - y * this.zoom());
  }

  protected openCard(node: CanvasFileNode, newTab: boolean, event?: Event): void {
    event?.stopPropagation();
    event?.preventDefault();
    const resolved = this.resolveFile(node.file);
    this.openLink.emit({ target: node.file, path: resolved ?? undefined, newTab });
    this.menu.set(null);
  }

  protected async convertToFile(node: CanvasTextNode): Promise<void> {
    const title = this.excerpt(node).slice(0, 48) || 'Card';
    let path = `Canvas/${title}.md`;
    let n = 2;
    while (this.vault.filePaths().includes(path)) {
      path = `Canvas/${title} ${n}.md`;
      n += 1;
    }
    await this.vault.createFile(path, node.text.startsWith('#') ? node.text : `# ${title}\n\n${node.text}`);
    this.commit({
      ...this.doc(),
      nodes: this.doc().nodes.map((item) => (item.id === node.id ? { id: node.id, type: 'file' as const, x: node.x, y: node.y, width: node.width, height: node.height, color: node.color, shape: node.shape, file: path } : item))
    });
    this.menu.set(null);
  }

  protected selectEdge(id: string, event: PointerEvent): void {
    if (this.space || event.button !== 0) return;
    event.stopPropagation();
    this.viewport()?.nativeElement.focus({ preventScroll: true });
    this.selectedEdge.set(id);
    this.selection.set([]);
  }

  protected editEdge(id: string, event: MouseEvent): void {
    event.stopPropagation();
    if (!this.space) this.beginEdgeLabel(id);
  }

  protected beginEdgeLabel(id: string): void {
    if (this.readOnly()) return;
    const edge = this.doc().edges.find((item) => item.id === id);
    if (!edge) return;
    this.selectedEdge.set(id);
    this.selection.set([]);
    this.edgeLabelEdit.set({ id, label: edge.label ?? '' });
    requestAnimationFrame(() => {
      const input = this.connectorLabel()?.nativeElement;
      input?.focus({ preventScroll: true });
      input?.select();
    });
  }

  protected onEdgeLabelKey(event: KeyboardEvent, input: HTMLInputElement): void {
    event.stopPropagation();
    if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
    event.preventDefault();
    if (event.key === 'Enter') this.finishEdgeLabel(input.value);
    else this.edgeLabelEdit.set(null);
    this.viewport()?.nativeElement.focus({ preventScroll: true });
  }

  protected finishEdgeLabel(value: string): void {
    const edit = this.edgeLabelEdit();
    if (!edit) return;
    this.edgeLabelEdit.set(null);
    const label = value.trim();
    if (label !== edit.label && this.doc().edges.some((edge) => edge.id === edit.id)) {
      this.setEdgeLabel(edit.id, label);
    }
  }

  private mobilePointerDown(event: PointerEvent): void {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const viewport = this.viewport()?.nativeElement;
    // A captured pointer retargets the eventual click to the viewport instead of the native control.
    if(event.target instanceof Element&&event.target.closest('app-component-file button, app-component-file input, app-component-file select, app-component-file textarea, app-component-file a')) {
      const bounds=viewport?.getBoundingClientRect();
      this.pointers.down(event.pointerId,event.clientX-(bounds?.left??0),event.clientY-(bounds?.top??0));
      if(!this.pointers.pinching)return;
    }
    viewport?.setPointerCapture?.(event.pointerId);
    const bounds = viewport?.getBoundingClientRect();
    this.pointers.down(event.pointerId, event.clientX - (bounds?.left ?? 0), event.clientY - (bounds?.top ?? 0));
    if (this.pointers.pinching) {
      if (this.beforeDrag) this.doc.set(this.beforeDrag);
      this.beforeDrag = null;
      this.drag = null;
      this.pressNodeId = null;
      this.panning.set(false);
      this.suppressClickUntil = Date.now() + 600;
      const pair = this.pointers.pair();
      if (!pair) return;
      const center = pointerMidpoint(pair[0], pair[1]);
      this.pointers.pinch = {
        distance: Math.max(1, pointerDistance(pair[0], pair[1])),
        zoom: this.zoom(),
        panX: this.panX(),
        panY: this.panY(),
        cx: center.x,
        cy: center.y
      };
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('.mobile-canvas-tools, .sheet, .sheet-backdrop, .canvas-search, textarea, input, .card-actions, .card-editor, .cm-host, app-component-file button, app-component-file select, app-component-file a')) return;
    viewport?.focus();
    const node = target.closest('[data-node]') as HTMLElement | null;
    const id = node?.dataset['node'] ?? null;
    const port = target.getAttribute('data-port') as CanvasSide | null;
    const handle = target.getAttribute('data-resize') as ResizeHandle | null;
    if (port && id && !this.readOnly()) {
      this.drag = { kind: 'link', id, side: port, x: event.clientX, y: event.clientY };
      event.preventDefault();
      return;
    }
    if (handle && id && !this.readOnly()) {
      const current = this.doc().nodes.find((item) => item.id === id);
      if (!current) return;
      this.beforeDrag = structuredClone(this.doc());
      this.drag = { kind: 'resize', id, handle, x: event.clientX, y: event.clientY, box: { ...current } };
      event.preventDefault();
      return;
    }
    this.pressOrigin = { x: event.clientX, y: event.clientY };
    this.pressNodeId = id;
    if (id && this.editingEnabled() && !this.readOnly()) {
      if (!this.selection().includes(id)) this.selection.set([id]);
      const moving = expandMoving(this.doc().nodes, this.selection());
      const starts = new Map(moving.map(item => {
        const current = this.doc().nodes.find(entry => entry.id === item)!;
        return [item, { x: current.x, y: current.y }] as const;
      }));
      this.beforeDrag = structuredClone(this.doc());
      this.drag = { kind: 'move', x: event.clientX, y: event.clientY, starts };
      event.preventDefault();
      return;
    }
    this.panning.set(true);
    this.drag = { kind: 'pan', x: event.clientX, y: event.clientY, panX: this.panX(), panY: this.panY() };
  }

  private finishMobileTap(id: string): void {
    const node = this.doc().nodes.find((item) => item.id === id);
    if (!node) return;
    this.selection.set([id]);
    if (!this.editingEnabled() || this.readOnly()) {
      if (node.type === 'file') this.openCard(node, false);
      return;
    }
    if (node.type === 'text') this.sheetDraft.set(node.text);
    else if (node.type === 'group') this.sheetDraft.set(node.label || '');
    else if (node.type === 'link') this.sheetDraft.set(node.url);
    this.cardSheetId.set(id);
  }

  protected pointerDown(event: PointerEvent): void {
    if (this.platform.mobile()) {
      this.mobilePointerDown(event);
      return;
    }
    if (event.button === 2) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('.canvas-dock, .canvas-menu, .canvas-search, .present-bar, .canvas-connector-toolbar, .canvas-connector-label')) return;
    if (!this.space && event.button !== 1 && target.closest('textarea, input, .card-actions, .card-editor, .cm-host, app-component-file button, app-component-file select, app-component-file a')) return;
    this.menu.set(null);
    this.viewport()?.nativeElement.focus();
    const node = target.closest('[data-node]') as HTMLElement | null;
    const id = node?.dataset['node'] ?? null;
    this.viewport()?.nativeElement.setPointerCapture?.(event.pointerId);
    if (this.space || event.button === 1 || (!id && !event.shiftKey && event.button === 0)) {
      this.panning.set(true);
      this.drag = { kind: 'pan', x: event.clientX, y: event.clientY, panX: this.panX(), panY: this.panY() };
      event.preventDefault();
      return;
    }
    if (event.button !== 0) return;
    const port = target.getAttribute('data-port') as CanvasSide | null;
    if (port && id && !this.readOnly()) {
      this.drag = { kind: 'link', id, side: port, x: event.clientX, y: event.clientY };
      event.preventDefault();
      return;
    }
    const handle = target.getAttribute('data-resize') as ResizeHandle | null;
    if (handle && id && !this.readOnly()) {
      const current = this.doc().nodes.find((item) => item.id === id);
      if (!current) return;
      this.beforeDrag = structuredClone(this.doc());
      this.drag = { kind: 'resize', id, handle, x: event.clientX, y: event.clientY, box: { ...current } };
      event.preventDefault();
      return;
    }
    if (id) {
      if (event.shiftKey) {
        this.selection.update((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]));
        this.selectedEdge.set(null);
        return;
      }
      if (!this.selection().includes(id)) this.selection.set([id]);
      this.selectedEdge.set(null);
      if (this.readOnly()) return;
      const moving = expandMoving(this.doc().nodes, this.selection());
      const starts = new Map(moving.map((item) => {
        const node = this.doc().nodes.find((entry) => entry.id === item)!;
        return [item, { x: node.x, y: node.y }] as const;
      }));
      this.beforeDrag = structuredClone(this.doc());
      this.drag = { kind: 'move', x: event.clientX, y: event.clientY, starts };
      return;
    }
    if (!event.shiftKey) {
      this.selection.set([]);
      this.selectedEdge.set(null);
    }
    const origin = this.worldFrom(event.clientX, event.clientY);
    this.drag = { kind: 'marquee', x: event.clientX, y: event.clientY, origin, additive: event.shiftKey, base: this.selection() };
  }

  protected pointerMove(event: PointerEvent): void {
    if (this.platform.mobile()) {
      const bounds = this.viewport()?.nativeElement.getBoundingClientRect();
      this.pointers.move(event.pointerId, event.clientX - (bounds?.left ?? 0), event.clientY - (bounds?.top ?? 0));
      if (this.pointers.pinch && this.pointers.pinching) {
        const pair = this.pointers.pair();
        if (!pair) return;
        const next = applyPinch(this.pointers.pinch, pointerDistance(pair[0], pair[1]), pointerMidpoint(pair[0], pair[1]), 0.05, 2.8);
        this.zoom.set(next.zoom);
        this.panX.set(next.panX);
        this.panY.set(next.panY);
        return;
      }
    }
    const drag = this.drag;
    if (!drag) return;
    const zoom = this.zoom();
    if (drag.kind === 'pan') {
      this.panX.set(drag.panX + event.clientX - drag.x);
      this.panY.set(drag.panY + event.clientY - drag.y);
      return;
    }
    if (drag.kind === 'marquee') {
      const current = this.worldFrom(event.clientX, event.clientY);
      const box = normalizeRect(drag.origin, current);
      this.marquee.set(box);
      const hit = this.doc().nodes.filter((node) => intersects(node, box)).map((node) => node.id);
      this.selection.set(drag.additive ? [...new Set([...drag.base, ...hit])] : hit);
      return;
    }
    if (drag.kind === 'link') {
      const start = this.doc().nodes.find((node) => node.id === drag.id);
      if (!start) return;
      const from = sidePoint(start, drag.side);
      const to = this.worldFrom(event.clientX, event.clientY);
      this.draft.set(edgePath(from, to, drag.side, nearestSide(start, to), 'curve'));
      return;
    }
    const dx = (event.clientX - drag.x) / zoom;
    const dy = (event.clientY - drag.y) / zoom;
    if (drag.kind === 'move') {
      this.doc.set(applyDrag(this.beforeDrag ?? this.doc(), drag.starts, dx, dy, this.snapOn() && !event.altKey));
      return;
    }
    const box = resized(drag.box, drag.handle, dx, dy, this.snapOn() && !event.altKey);
    this.doc.set({
      ...this.doc(),
      nodes: this.doc().nodes.map((node) => (node.id === drag.id ? { ...node, ...box } : node))
    });
  }

  protected pointerUp(event: PointerEvent): void {
    this.panning.set(false);
    if (event.type === 'pointercancel') {
      this.pointers.up(event.pointerId);
      if (this.beforeDrag) this.doc.set(this.beforeDrag);
      this.beforeDrag = null;
      this.drag = null;
      this.pressNodeId = null;
      this.marquee.set(null);
      this.draft.set(null);
      return;
    }
    if (this.platform.mobile()) {
      const pinching = this.pointers.pinching;
      this.pointers.up(event.pointerId);
      if (pinching) this.suppressClickUntil = Date.now() + 500;
      if (pinching || this.suppressClickUntil > Date.now() && !this.drag) {
        this.pressNodeId = null;
        this.drag = null;
        return;
      }
      if (this.pressNodeId && (!this.drag || this.drag.kind === 'pan' || this.drag.kind === 'move') && Math.hypot(event.clientX - this.pressOrigin.x, event.clientY - this.pressOrigin.y) < 12) {
        const id = this.pressNodeId;
        this.pressNodeId = null;
        this.drag = null;
        if (this.beforeDrag) this.doc.set(this.beforeDrag);
        this.beforeDrag = null;
        this.finishMobileTap(id);
        return;
      }
      this.pressNodeId = null;
    }
    const drag = this.drag;
    this.drag = null;
    this.marquee.set(null);
    this.draft.set(null);
    if (!drag) return;
    const distance = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
    if (drag.kind === 'pan' && distance >= 3) this.suppressClickUntil = Date.now() + 400;
    const kind: GestureKind = drag.kind === 'move' && distance < 3 ? 'select' : drag.kind;
    if (drag.kind === 'link') {
      if (!gestureWrites('link', distance) || this.readOnly()) return;
      const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-node]') as HTMLElement | null;
      const to = hit?.dataset['node'];
      if (to && to !== drag.id) {
        const edge: CanvasEdge = {
          id: newCanvasId(),
          fromNode: drag.id,
          fromSide: drag.side,
          toNode: to,
          toSide: oppositeSide(drag.side),
          toEnd: 'arrow'
        };
        this.commit({ ...this.doc(), edges: [...this.doc().edges, edge] });
        this.selectedEdge.set(edge.id);
        return;
      }
      this.addText(this.worldFrom(event.clientX, event.clientY), { id: drag.id, side: drag.side });
      return;
    }
    if (!gestureWrites(kind, distance)) {
      if (this.beforeDrag && (drag.kind === 'move' || drag.kind === 'resize')) this.doc.set(this.beforeDrag);
      this.beforeDrag = null;
      return;
    }
    if (this.beforeDrag) {
      this.history.push(this.beforeDrag);
      if (this.history.length > 100) this.history.shift();
      this.future = [];
      this.persist();
    }
    this.beforeDrag = null;
  }

  protected wheel(event: WheelEvent): void {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const viewport = this.viewport()?.nativeElement.getBoundingClientRect();
      if (!viewport) return;
      const previous = this.zoom();
      const next = clamp(previous * (event.deltaY > 0 ? 0.92 : 1.08), 0.05, 2.8);
      const px = event.clientX - viewport.left;
      const py = event.clientY - viewport.top;
      this.panX.set(px - ((px - this.panX()) / previous) * next);
      this.panY.set(py - ((py - this.panY()) / previous) * next);
      this.zoom.set(next);
      return;
    }
    this.panX.update((value) => value - event.deltaX);
    this.panY.update((value) => value - event.deltaY);
    event.preventDefault();
  }

  protected doubleClick(event: MouseEvent): void {
    if (Date.now() < this.suppressClickUntil || this.space || event.shiftKey) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const nodeEl = target.closest('[data-node]') as HTMLElement | null;
    const id = nodeEl?.dataset['node'];
    if (!id) {
      if (target.closest('[data-edge]')) return;
      if (!this.readOnly()) this.addText(this.worldFrom(event.clientX, event.clientY));
      return;
    }
    const current = this.doc().nodes.find((item) => item.id === id);
    if (!current || this.readOnly()) {
      if (current?.type === 'file') this.openCard(current, event.metaKey || event.ctrlKey);
      return;
    }
    if (current.type === 'text' || current.type === 'group') this.editing.set(id);
    else if (current.type === 'file') {
      if (!event.metaKey && !event.ctrlKey && this.markdownPath(current.file)) this.editInCard(current);
      else this.openCard(current, event.metaKey || event.ctrlKey);
    }
  }

  protected click(event: MouseEvent): void {
    if (Date.now() < this.suppressClickUntil) { event.preventDefault(); return; }
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest('a');
    if (anchor instanceof HTMLAnchorElement) {
      event.preventDefault();
      const link = anchor.closest('a.internal-link');
      if (link instanceof HTMLElement) {
        this.openLink.emit({ target: link.dataset['href'] ?? '', path: link.dataset['path'], heading: link.dataset['heading'], newTab: event.metaKey || event.ctrlKey });
        return;
      }
      if (anchor.classList.contains('external-link') && anchor.href) window.open(anchor.href, '_blank', 'noopener');
      return;
    }
    const box = target.closest('input.task-box');
    const node = target.closest('[data-node]') as HTMLElement | null;
    if (box instanceof HTMLInputElement && node?.dataset['node'] && !this.readOnly()) {
      event.preventDefault();
      const id = node.dataset['node'];
      const current = this.doc().nodes.find((item) => item.id === id);
      if (current?.type !== 'text') return;
      const index = Number(box.dataset['task'] ?? '-1');
      this.commit({
        ...this.doc(),
        nodes: this.doc().nodes.map((item) => (item.id === id && item.type === 'text' ? { ...item, text: toggleTask(item.text, index) } : item))
      });
    }
  }

  protected onContext(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element) || target.closest('.canvas-dock')) return;
    event.preventDefault();
    const nodeEl = target.closest('[data-node]') as HTMLElement | null;
    const node = nodeEl ? this.doc().nodes.find((item) => item.id === nodeEl.dataset['node']) ?? null : null;
    if (node && !this.selection().includes(node.id)) this.selection.set([node.id]);
    this.menu.set({ x: event.clientX, y: event.clientY, node });
  }

  protected onDragOver(event: DragEvent): void {
    const types = [...(event.dataTransfer?.types ?? [])];
    if (!types.includes('application/x-mindspace-path') && !types.includes('Files')) return;
    event.preventDefault();
  }

  protected async onDrop(event: DragEvent): Promise<void> {
    event.preventDefault();
    if (this.readOnly()) return;
    const at = this.worldFrom(event.clientX, event.clientY);
    const path = event.dataTransfer?.getData('application/x-mindspace-path');
    if (path) {
      const image = isImagePath(path);
      this.addNode({ id: newCanvasId(), type: 'file', x: at.x, y: at.y, width: image ? 280 : 380, height: image ? 200 : 260, file: path });
      return;
    }
    const file = event.dataTransfer?.files?.[0];
    if (file) await this.addMediaFile(file, at);
  }

  protected onKey(event: KeyboardEvent): void {
    const target = event.target;
    const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || (target instanceof Element && Boolean(target.closest('.cm-host, .card-editor, app-component-file button, app-component-file select, app-component-file a')));
    if (this.presenting() && !typing) {
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown' || event.key === 'PageDown' || event.key === ' ') {
        event.preventDefault();
        this.stepSlide(1);
        return;
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp' || event.key === 'PageUp') {
        event.preventDefault();
        this.stepSlide(-1);
        return;
      }
      if (event.key === 'Escape' || event.key === 'Home') {
        event.preventDefault();
        this.exitPresent();
        return;
      }
    }
    if (event.key === ' ' && !typing) {
      this.space = true;
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape') {
      this.menu.set(null);
      this.popover.set(null);
      this.searchOpen.set(false);
      this.finishCardEdit();
      this.selectedEdge.set(null);
      return;
    }
    if (typing) return;
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      this.searchOpen.set(true);
      queueMicrotask(() => this.finder()?.nativeElement.focus());
      return;
    }
    if (mod && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (mod && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      this.redo();
      return;
    }
    if (mod && event.key.toLowerCase() === 'c') {
      event.preventDefault();
      void this.copySelection();
      return;
    }
    if (mod && event.key.toLowerCase() === 'v') {
      event.preventDefault();
      void this.pasteClipboard();
      return;
    }
    if (mod && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      this.duplicateIds(this.selection());
      return;
    }
    if (mod && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      this.selectAll();
      return;
    }
    if (mod && event.key === '0') {
      event.preventDefault();
      this.resetZoom();
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      this.removeSelected();
      return;
    }
    if (event.key === 'Enter') {
      const edgeId = this.selectedEdge();
      if (edgeId) {
        event.preventDefault();
        this.beginEdgeLabel(edgeId);
        return;
      }
      const id = this.selection().at(-1);
      const node = this.doc().nodes.find((item) => item.id === id);
      if (node && (node.type === 'text' || node.type === 'group')) this.editing.set(node.id);
      return;
    }
    if (event.key === 'ArrowLeft') this.focusNeighbor(-1, 0);
    else if (event.key === 'ArrowRight') this.focusNeighbor(1, 0);
    else if (event.key === 'ArrowUp') this.focusNeighbor(0, -1);
    else if (event.key === 'ArrowDown') this.focusNeighbor(0, 1);
  }

  @HostListener('document:keydown', ['$event'])
  protected spaceDown(event: KeyboardEvent): void {
    if (this.presenting() || !this.host.nativeElement.contains(document.activeElement) && !this.host.nativeElement.matches(':hover')) return;
    if (event.code !== 'Space' || event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]')) return;
    // Other panes retain their keyboard shortcuts; only handle Space for this visible canvas.
    this.space = true;
    event.preventDefault();
  }

  @HostListener('window:blur')
  protected releaseSpace(): void { this.space = false; }

  @HostListener('window:keyup', ['$event'])
  protected onKeyUp(event: KeyboardEvent): void {
    if (event.key === ' ') this.space = false;
  }

  @HostListener('document:fullscreenchange')
  protected onFullscreen(): void {
    if (!document.fullscreenElement && this.presenting()) this.presenting.set(false);
  }

  protected nextHit(event: Event): void {
    event.preventDefault();
    const hits = this.doc().nodes.filter((node) => this.isHit(node));
    const current = this.selection().at(-1);
    const index = hits.findIndex((node) => node.id === current);
    const next = hits[(index + 1) % Math.max(hits.length, 1)];
    if (!next) return;
    this.selection.set([next.id]);
    this.zoomToNode(next.id);
  }

  protected commitText(id: string, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLTextAreaElement)) return;
    this.editing.set(null);
    const current = this.doc().nodes.find((node) => node.id === id);
    if (current?.type === 'text' && current.text === target.value) return;
    this.commit({ ...this.doc(), nodes: this.doc().nodes.map((node) => (node.id === id && node.type === 'text' ? { ...node, text: target.value } : node)) });
  }

  protected commitLabel(id: string, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    this.editing.set(null);
    this.commit({ ...this.doc(), nodes: this.doc().nodes.map((node) => (node.id === id && node.type === 'group' ? { ...node, label: target.value } : node)) });
  }

  protected undo(): void {
    const prev = this.history.pop();
    if (!prev || this.readOnly()) return;
    this.future.push(structuredClone(this.doc()));
    this.doc.set(prev);
    this.persist();
  }

  protected redo(): void {
    const next = this.future.pop();
    if (!next || this.readOnly()) return;
    this.history.push(structuredClone(this.doc()));
    this.doc.set(next);
    this.persist();
  }

  protected selectAll(): void {
    this.selection.set(this.doc().nodes.map((node) => node.id));
  }

  protected zoomToNode(id: string): void {
    const node = this.doc().nodes.find((item) => item.id === id);
    if (node) this.fitRect(node, 1.4);
    this.menu.set(null);
  }

  protected duplicateIds(ids: string[]): void {
    if (!ids.length || this.readOnly()) return;
    const copy = cloneSelection(this.doc(), ids, 28);
    this.commit(copy.doc);
    this.selection.set(copy.ids);
  }

  protected removeIds(ids: string[]): void {
    if (!ids.length || this.readOnly()) return;
    const set = new Set(ids);
    this.commit({
      nodes: this.doc().nodes.filter((node) => !set.has(node.id)),
      edges: this.doc().edges.filter((edge) => !set.has(edge.fromNode) && !set.has(edge.toNode))
    });
    this.selection.set([]);
    this.menu.set(null);
  }

  protected async copySelection(): Promise<void> {
    const ids = new Set(this.selection());
    const payload = {
      mindspace: 'canvas',
      nodes: this.doc().nodes.filter((node) => ids.has(node.id)),
      edges: this.doc().edges.filter((edge) => ids.has(edge.fromNode) && ids.has(edge.toNode))
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload));
    } catch {
      this.vault.error.set('Could not copy to the clipboard.');
    }
  }

  protected async pasteClipboard(): Promise<void> {
    this.menu.set(null);
    if (this.readOnly()) return;
    try {
      const raw = await navigator.clipboard.readText();
      const parsed = JSON.parse(raw) as { mindspace?: string; nodes?: CanvasNode[]; edges?: CanvasEdge[] };
      if (parsed.mindspace !== 'canvas' || !Array.isArray(parsed.nodes)) return;
      const temp: CanvasFile = { nodes: parsed.nodes, edges: parsed.edges ?? [] };
      const copy = cloneSelection(temp, parsed.nodes.map((node) => node.id), 36);
      const created = new Set(copy.ids);
      this.commit({
        nodes: [...this.doc().nodes, ...copy.doc.nodes.filter((node) => created.has(node.id))],
        edges: [...this.doc().edges, ...copy.doc.edges.filter((edge) => created.has(edge.fromNode))]
      });
      this.selection.set(copy.ids);
    } catch {
      /* clipboard empty or not a canvas fragment */
    }
  }

  private finishCardEdit(): void {
    for (const editor of this.cardEditors()) editor.flush();
    this.editing.set(null);
  }

  private showSlide(index: number): void {
    const slides = this.slides();
    if (!slides.length) return;
    const next = ((index % slides.length) + slides.length) % slides.length;
    this.slide.set(next);
    const node = slides[next];
    if (!node) return;
    this.selection.set([node.id]);
    this.selectedEdge.set(null);
    const pad = node.type === 'group' ? 48 : 12;
    this.fitRect({ x: node.x - pad, y: node.y - pad, width: node.width + pad * 2, height: node.height + pad * 2 }, node.type === 'group' ? 1.2 : 1.6);
  }

  private adopt(path: string, text: string, plan: 'frame' | 'preserve'): void {
    this.edgeLabelEdit.set(null);
    const previousSelection = this.selection();
    const previousEdge = this.selectedEdge();
    const view = { x: this.panX(), y: this.panY(), zoom: this.zoom() };
    try {
      this.doc.set(parseCanvas(text || '{ "nodes": [], "edges": [] }'));
      this.problem.set('');
    } catch (err) {
      this.problem.set(err instanceof Error ? err.message : 'Could not read this canvas.');
      this.loadedPath = path;
      this.applied = text;
      return;
    }
    this.loadedPath = path;
    this.applied = text;
    this.htmlCache.clear();
    this.history = [];
    this.future = [];
    if (plan === 'frame') {
      this.selection.set([]);
      this.selectedEdge.set(null);
      setTimeout(() => this.frameReadable());
      return;
    }
    const ids = new Set(this.doc().nodes.map((node) => node.id));
    this.selection.set(previousSelection.filter((id) => ids.has(id)));
    this.selectedEdge.set(previousEdge && this.doc().edges.some((edge) => edge.id === previousEdge) ? previousEdge : null);
    this.panX.set(view.x);
    this.panY.set(view.y);
    this.zoom.set(view.zoom);
  }

  private frameReadable(): void {
    const nodes = this.doc().nodes;
    if (!nodes.length) return;
    const viewport = this.viewport()?.nativeElement;
    if (this.platform.mobile()) {
      if (viewport && viewport.clientHeight > 40) this.fit();
      else this.pendingFrame = true;
      return;
    }
    const minX = Math.min(...nodes.map((node) => node.x));
    const minY = Math.min(...nodes.map((node) => node.y));
    this.zoom.set(1);
    this.panX.set(48 - minX);
    this.panY.set(36 - minY);
  }

  private addNode(node: CanvasNode, connectFrom?: { id: string; side: CanvasSide }): void {
    if (this.readOnly()) return;
    let next: CanvasFile = { ...this.doc(), nodes: [...this.doc().nodes, node] };
    if (connectFrom) {
      const edge: CanvasEdge = {
        id: newCanvasId(),
        fromNode: connectFrom.id,
        fromSide: connectFrom.side,
        toNode: node.id,
        toSide: oppositeSide(connectFrom.side),
        toEnd: 'arrow'
      };
      next = { ...next, edges: [...next.edges, edge] };
    }
    this.commit(next);
    this.selection.set([node.id]);
    this.selectedEdge.set(null);
    if (node.type === 'text') this.editing.set(node.id);
  }

  private async addMediaFile(file: File, at: Point): Promise<void> {
    const safe = file.name.replace(/[^\w.\- ]+/g, '').trim() || 'media';
    let path = `Attachments/${safe}`;
    let n = 2;
    while (this.vault.filePaths().includes(path)) {
      const dot = safe.lastIndexOf('.');
      path = dot > 0 ? `Attachments/${safe.slice(0, dot)} ${n}${safe.slice(dot)}` : `Attachments/${safe} ${n}`;
      n += 1;
    }
    await this.vault.writeBytes(path, new Uint8Array(await file.arrayBuffer()));
    const image = isImagePath(path);
    this.addNode({ id: newCanvasId(), type: 'file', x: at.x, y: at.y, width: image ? 300 : 280, height: image ? 200 : 120, file: path });
  }

  private commit(next: CanvasFile): void {
    if (this.readOnly()) return;
    this.history.push(structuredClone(this.doc()));
    if (this.history.length > 100) this.history.shift();
    this.future = [];
    this.doc.set(next);
    this.persist();
  }

  private persist(): void {
    if (this.readOnly()) return;
    this.vault.touchDirty(this.path());
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 350);
  }

  private fitRect(rect: Rect, maxZoom: number): void {
    const viewport = this.viewport()?.nativeElement;
    if (!viewport) return;
    const zoom = Math.min((viewport.clientWidth - 72) / Math.max(rect.width, 1), (viewport.clientHeight - 72) / Math.max(rect.height, 1), maxZoom);
    const next = Math.max(0.05, zoom);
    this.zoom.set(next);
    this.panX.set((viewport.clientWidth - rect.width * next) / 2 - rect.x * next);
    this.panY.set((viewport.clientHeight - rect.height * next) / 2 - rect.y * next);
  }

  private focusNeighbor(dx: number, dy: number): void {
    const nodes = this.doc().nodes.filter((node) => node.type !== 'group');
    const current = nodes.find((node) => node.id === this.selection().at(-1));
    if (!current) {
      const first = nodes[0];
      if (first) this.selection.set([first.id]);
      return;
    }
    const cx = current.x + current.width / 2;
    const cy = current.y + current.height / 2;
    let best: CanvasNode | null = null;
    let bestScore = Infinity;
    for (const node of nodes) {
      if (node.id === current.id) continue;
      const nx = node.x + node.width / 2 - cx;
      const ny = node.y + node.height / 2 - cy;
      if (dx !== 0 && Math.sign(nx) !== dx) continue;
      if (dy !== 0 && Math.sign(ny) !== dy) continue;
      const score = Math.hypot(nx, ny) + (dx ? Math.abs(ny) : Math.abs(nx));
      if (score < bestScore) {
        bestScore = score;
        best = node;
      }
    }
    if (best) {
      this.selection.set([best.id]);
      this.selectedEdge.set(null);
    }
  }

  private fileRefs(): string[] {
    const files = this.vault.filePaths();
    const refs: string[] = [];
    for (const node of this.doc().nodes) {
      if (node.type === 'file' || (node.type === 'group' && node.background)) {
        const target = node.type === 'file' ? node.file : node.background;
        if (!target) continue;
        const resolved = resolveLinkTarget(target, files) ?? target;
        if (isImagePath(resolved)) refs.push(resolved);
      }
      if (node.type === 'text') {
        for (const link of parseWikiLinks(node.text)) {
          if (!link.embed || !link.target) continue;
          const resolved = resolveLinkTarget(link.target, files);
          if (resolved && isImagePath(resolved)) refs.push(resolved);
        }
      }
    }
    return refs;
  }

  private resolveFile(file: string): string | null {
    return resolveLinkTarget(file, this.vault.filePaths());
  }

  private cached(key: string, markdown: string): SafeHtml {
    const found = this.htmlCache.get(key);
    if (found) return found;
    const html = this.sanitizer.bypassSecurityTrustHtml(renderMarkdown(markdown, {
      files: this.vault.filePaths(),
      lookup: (path) => ({ url: this.vault.urls()[path], text: this.vault.texts().get(path) })
    }));
    this.htmlCache.set(key, html);
    return html;
  }

  private cameraPadded(): Rect {
    const camera = this.camera();
    return { x: camera.x - 200, y: camera.y - 200, width: camera.width + 400, height: camera.height + 400 };
  }

  private viewCenter(): Point {
    const viewport = this.viewport()?.nativeElement;
    const rect = viewport?.getBoundingClientRect();
    if (!rect) return { x: 80, y: 80 };
    return this.worldFrom(rect.left + rect.width / 2 - 160, rect.top + rect.height / 2 - 80);
  }

  private worldFrom(clientX: number, clientY: number): Point {
    const rect = this.viewport()?.nativeElement.getBoundingClientRect();
    const zoom = this.zoom();
    return {
      x: ((clientX - (rect?.left ?? 0) - this.panX()) / zoom),
      y: ((clientY - (rect?.top ?? 0) - this.panY()) / zoom)
    };
  }
}

function chooseSide(from: Rect, to: Rect): CanvasSide {
  const dx = to.x + to.width / 2 - (from.x + from.width / 2);
  const dy = to.y + to.height / 2 - (from.y + from.height / 2);
  if (Math.abs(dx) > Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'bottom' : 'top';
}

function cubicMid(start: Point, end: Point, fromSide: CanvasSide, toSide: CanvasSide): Point {
  const distance = Math.max(48, Math.hypot(end.x - start.x, end.y - start.y) * 0.35);
  const c1 = shift(start, fromSide, distance);
  const c2 = shift(end, toSide, distance);
  const t = 0.5;
  const u = 1 - t;
  return {
    x: u * u * u * start.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * end.x,
    y: u * u * u * start.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * end.y
  };
}

function shift(point: Point, side: CanvasSide, distance: number): Point {
  if (side === 'top') return { x: point.x, y: point.y - distance };
  if (side === 'bottom') return { x: point.x, y: point.y + distance };
  if (side === 'left') return { x: point.x - distance, y: point.y };
  return { x: point.x + distance, y: point.y };
}

function normalizeRect(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y)
  };
}

function resized(box: Rect, handle: ResizeHandle, dx: number, dy: number, snapOn: boolean): Rect {
  let { x, y, width, height } = box;
  if (handle.includes('e')) width = box.width + dx;
  if (handle.includes('s')) height = box.height + dy;
  if (handle.includes('w')) {
    width = box.width - dx;
    x = box.x + dx;
  }
  if (handle.includes('n')) {
    height = box.height - dy;
    y = box.y + dy;
  }
  width = Math.max(80, snap(width, snapOn));
  height = Math.max(48, snap(height, snapOn));
  return { x: snap(x, snapOn), y: snap(y, snapOn), width, height };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function lockKey(path: string): string {
  return `mindspace-canvas-lock:${path}`;
}
