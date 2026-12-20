import { DatabaseBulkEditComponent } from './database-bulk-edit.component';
import {exportFile} from './lib/file-export';
import { CalculationClockService } from './calculation-clock.service';
import { DatabaseButtonComponent } from './database-button.component';
import { RichCellComponent } from './rich-cell.component';
import { newDocument, serializeDocument, isDocumentPath, filterConnectedRows } from './lib/connected-document';
import { AgDatabaseGridComponent } from './ag-database-grid.component';
import { RemindersComponent } from './reminders.component';
import { IconComponent } from './icon.component';
import { propertyIcon, viewIcon, statusTone, viewLabel, propertyLabel, propertyDescription, numberFormatLabel } from './lib/presentation';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  ElementRef,
  HostListener,
  DestroyRef,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { VaultService } from './vault.service';
import {
  calculated,
  csvExport,
  databaseEvaluator,
  FORMAT_TONES,
  formatRulesForCell,
  formatRulesForRow,
  formatSummaryValue,
  BUTTON_ACTION_LABELS,
  BUTTON_ACTIONS_PHASE1,
  BUTTON_ACTIONS_PHASE2,
  DATE_FORMATS,
  effectivePlacement,
  FILTER_OPERATOR_LABELS,
  FILTER_OPERATORS,
  formatDateValue,
  groupKeysForValue,
  TIME_FORMATS,
  formatNumberValue,
  effectivePeekMode,
  isDatabasePath,
  NUMBER_FORMATS,
  isValidTimeZone,
  operatorsForProperty,
  newDatabase,
  newRow,
  newView,
  parseCell,
  parseCsv,
  parseDatabase,
  PROPERTY_TYPES,
  resolveFormat,
  layoutWriteTarget,
  resolveLayoutScope,
  resolveViewLayout,
  serializeDatabase,
  SUMMARY_AGGREGATES,
  SUMMARY_AGGREGATE_LABELS,
  viewSummaries,
  viewGroupSubtotals,
  validateCellValue,
  validateCsvTable,
  validateDatabaseRow,
  uid,
  VIEW_TYPES,
  visibleRows,
  type Database,
  type DbFilter,
  type DbFilterGroup,
  type DbFormatRule,
  type DbProperty,
  type DbResolvedFormat,
  type DbRow,
  type DbSummary,
  type DbView,
  type DbTableLayout,
  type DbLayoutScope,
  type PropertyType,
  type ViewType,
} from './lib/database';
import { formula, formatFormula, inspectFormula, FORMULA_FUNCTIONS, type FormulaValue } from './lib/formula';
import { takeColumnFocus } from './lib/formula-diagnostics';
import { dirname, joinPath, isImagePath } from './lib/paths';
import { moveRowSelection, selectionText } from './lib/row-selection';
import {
  loadPageState,
  pageStateKey,
  savePageState,
  type DatabasePageState,
} from './lib/app-page-state';
import {
  activeCellKey,
  buildRowPrefix,
  capPreviewLabels,
  isActiveCell as isActiveCellKey,
  scrollTopForIndex,
  tableWindow,
} from './lib/table-window';

@Component({
  selector: 'app-database-view',
  imports: [DatabaseBulkEditComponent, DatabaseButtonComponent, RichCellComponent, AgDatabaseGridComponent, RemindersComponent, NgTemplateOutlet, FormsModule, IconComponent],
  templateUrl: './database-view.component.html',
  styleUrl: './database-view.component.scss',
  host: { '[attr.data-database-path]': 'path()' },
})
export class DatabaseViewComponent {
  readonly path = input.required<string>();
  readonly viewId = input('');
  readonly readonly = input(false);
  readonly rowFilter=input('');readonly filterValues=input<Record<string,FormulaValue>>({});
  readonly openLink = output<{ target: string; path?: string }>();
  protected readonly vault = inject(VaultService);
  private readonly clock = inject(CalculationClockService);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  protected readonly db = signal<Database | null>(null);
  protected readonly error = signal('');
  protected readonly invalid = signal(false);
  protected readonly saving = signal(false);
  protected readonly retry = signal(false);
  protected readonly activeView = signal('');
  protected readonly selectedId = signal('');
  protected readonly marked = signal<string[]>([]);
  protected readonly communityMarked = signal<string[]>([]);
  protected readonly bulkBusy = signal(false);
  protected readonly bulkIds = computed(() => { const visible = new Set(this.rows().map(r => r.id)); return (this.gridEngine() === 'community' ? this.communityMarked() : this.marked()).filter(id => visible.has(id)); });
  protected readonly markAnchor = signal('');
  protected readonly copyStatus = signal('');
  /** The one grid cell (row + property) hosting an inline editor, if any. */
  protected readonly activeCell = signal('');
  /** Uncommitted text typed into the active cell editor, kept across exit/back. */
  private cellDraft: { rowId: string; propertyId: string; text: string } | null = null;
  private lastStateSaveAt = 0;
  /** A cell activation requested while editing was transiently blocked; opens when the block clears. */
  protected readonly pendingCell = signal<{ rowId: string; propertyId: string } | null>(null);
  protected readonly tableScroll = signal({ top: 0, height: 640 });
  private readonly communityGrid = viewChild(AgDatabaseGridComponent);
  protected readonly propertyId = signal<string | null>(null);
  protected readonly deleting = signal(false);
  protected readonly help = signal(false);
  protected readonly templateId = signal('');
  protected readonly isDocumentPath = isDocumentPath;
  protected readonly propertyType = signal<PropertyType>('text');
  protected readonly rollRelation = signal('');
  protected readonly formulaDraft = signal('');
  protected readonly formulaFunctions=FORMULA_FUNCTIONS;
  protected readonly formulaInspection=computed(()=>inspectFormula(this.formulaDraft()));
  protected readonly formulaDependencies=computed(()=>this.formulaInspection().dependencies.map(d=>d.name).join(', '));
  protected insertFormulaReference(event:Event):void {const select=event.target as HTMLSelectElement,source=select.value;if(!source)return;const textarea=this.host.nativeElement.querySelector<HTMLTextAreaElement>('textarea[name="formula"]');if(!textarea)return;const start=textarea.selectionStart,end=textarea.selectionEnd;const next=textarea.value.slice(0,start)+source+textarea.value.slice(end);this.formulaDraft.set(next);textarea.value=next;textarea.focus();textarea.setSelectionRange(start+source.length,start+source.length);select.value='';}
  protected formulaPropertyReference(name:string):string{return 'prop('+JSON.stringify(name)+')';}

  protected readonly rollTargets = computed(() => {
    const p = this.db()?.properties.find((p) => p.id === this.rollRelation());
    return p ? (this.relatedDb(p)?.properties ?? []) : [];
  });
  protected readonly formulaPreview = computed(() => {
    const source = this.formulaDraft(),
      db = this.db(),
      row = db?.rows[0];
    if (!source) return 'Enter a formula to preview it.';
    if (!db || !row) return 'Add a record to preview this formula.';
    try {
      return formatFormula(
        formula(source, {
          now:new Date(this.clock.minute()),
          property: (name) => {
            const p = db.properties.find((p) => p.name === name);
            if (!p) throw Error(`Unknown property: ${name}`);
            const c = this.cell(row, p.id);
            if (c.error) throw Error(c.error);
            return c.value;
          },
        }),
      );
    } catch (e) {
      return `⚠ ${(e as Error).message}`;
    }
  });
  protected readonly formValues = signal<Record<string,string>>({});
  protected readonly formStatus = signal('');
  protected readonly formProperties = computed(() => this.properties().filter(p=>!calculated(p)&&!['button','document'].includes(p.type)));
  protected setForm(id:string,value:string):void{this.formValues.update(all=>({...all,[id]:value}));this.savePageStateNow();}
  protected async submitForm(event:Event):Promise<void>{event.preventDefault();if(!this.vault.writable()||this.saving()||this.retry())return;const db=this.db();if(!db)return;try{const row=newRow(db);for(const p of this.formProperties())row.values[p.id]=parseCell(p,this.formValues()[p.id]??'');const title=db.properties.find(p=>p.type==='title')!;if(!formatFormula(row.values[title.id]??null).trim())throw Error('A record name is required.');validateDatabaseRow(db,row);const next=structuredClone(db);next.rows.push(row);parseDatabase(serializeDatabase(next));const source=serializeDatabase(next);this.saving.set(true);await this.vault.writeText(this.path(),source,'database-form');if(this.vault.text(this.path())!==source)throw Error('Could not submit. Your inputs are retained.');this.db.set(next);this.lastSource=source;this.formValues.set({});this.formStatus.set('Record created');this.savePageStateNow();}catch(e){this.formStatus.set((e as Error).message);this.savePageStateNow();}finally{this.saving.set(false);}}
  protected readonly month = signal(new Date().toISOString().slice(0, 7));
  protected readonly types = PROPERTY_TYPES.filter((t) => t !== 'title');
  protected readonly viewTypes = VIEW_TYPES;
  protected readonly formatTones = FORMAT_TONES;
  protected readonly summaryAggregates = SUMMARY_AGGREGATES;
  protected readonly propertyIcon = propertyIcon;
  protected readonly viewIcon = viewIcon;
  protected readonly statusTone = statusTone;
  protected readonly viewLabel = viewLabel;
  protected readonly propertyLabel = propertyLabel;
  protected readonly propertyDescription = propertyDescription;
  protected readonly numberFormatLabel = numberFormatLabel;
  protected readonly numberFormats = NUMBER_FORMATS;
  protected aggregateLabel(aggregate: string): string { return (SUMMARY_AGGREGATE_LABELS as Record<string, string>)[aggregate] ?? aggregate; }
  protected rollupLabel(aggregate: string): string { return ({ count: 'Count', 'count-values': 'Count values', sum: 'Sum', average: 'Average', median: 'Median', min: 'Minimum', max: 'Maximum', range: 'Range', earliest: 'Earliest date', latest: 'Latest date', checked: 'Checked count', unchecked: 'Unchecked count', 'percent-checked': 'Percent checked', 'percent-unchecked': 'Percent unchecked', show: 'Show values' } as Record<string, string>)[aggregate] ?? aggregate; }
  protected operatorLabel(operator: string): string { return (FILTER_OPERATOR_LABELS as Record<string, string>)[operator] ?? operator; }
  protected readonly allFilterOperators = FILTER_OPERATORS;
  protected readonly dateFormats = DATE_FORMATS;
  protected readonly timeFormats = TIME_FORMATS;
  protected readonly buttonActionsPhase1 = BUTTON_ACTIONS_PHASE1;
  protected readonly buttonActionsPhase2 = BUTTON_ACTIONS_PHASE2;
  protected buttonActionLabel(type: string): string { return (BUTTON_ACTION_LABELS as Record<string, string>)[type] ?? type; }
  protected dateFormatLabel(format: string): string { return ({ relative: 'Relative', 'MM/DD/YYYY': 'Month/Day/Year (MM/DD/YYYY)', 'DD/MM/YYYY': 'Day/Month/Year (DD/MM/YYYY)', 'YYYY/MM/DD': 'Year/Month/Day (YYYY/MM/DD)', ll: 'Full date', 'MMM d': 'Short date (MMM d)' } as Record<string, string>)[format] ?? format; }
  protected filterOperators(propertyId: string, current?: string): DbFilter['operator'][] { const prop = this.db()?.properties.find((x) => x.id === propertyId); const allowed = prop ? operatorsForProperty(prop) : FILTER_OPERATORS; return current && !allowed.includes(current as DbFilter['operator']) ? [current as DbFilter['operator'], ...allowed] : allowed; }
  protected readonly buttonActionType = signal<string>('edit-property');
  protected readonly buttonBusy = signal(false);
  protected readonly peekMode = computed(() => { const v = this.view(); return v ? effectivePeekMode(v) : 'side'; });
  protected readonly peekHeaderLayout = computed(() => this.view()?.peekHeaderLayout ?? 'line');
  protected readonly peekHeaderProps = computed(() => this.db()?.properties.filter((x) => x.type === 'title' || effectivePlacement(this.selected(), this.view(), x) === 'header') ?? []);
  protected readonly peekSidebarProps = computed(() => this.db()?.properties.filter((x) => x.type !== 'title' && effectivePlacement(this.selected(), this.view(), x) === 'sidebar') ?? []);
  protected readonly peekHiddenProps = computed(() => this.db()?.properties.filter((x) => x.type !== 'title' && effectivePlacement(this.selected(), this.view(), x) === 'hidden') ?? []);
  /** Per-record peek placement override (P-03); empty value clears back to the view/schema placement. */
  protected setRowPlacement(row: DbRow, p: DbProperty, event: Event): void {
    if (this.blocked()) return;
    const value = this.text(event);
    void this.change((db) => {
      const r = db.rows.find((x) => x.id === row.id);
      if (!r) return;
      if (!value) { if (r.placements) delete r.placements[p.id]; }
      else { r.placements = { ...(r.placements ?? {}), [p.id]: value as NonNullable<DbProperty['placement']> }; }
      r.updated = new Date().toISOString();
    });
  }
  protected readonly computedProperty = calculated;
  protected readonly format = formatFormula;
  protected readonly databasePaths = computed(() => this.vault.filePaths().filter(isDatabasePath));
  protected readonly view = computed(
    () => this.db()?.views.find((v) => v.id === this.activeView()) ?? this.db()?.views[0],
  );
  protected readonly personalLayouts = signal<Record<string, DbTableLayout>>({});
  protected readonly layoutScopes = signal<Record<string, DbLayoutScope>>({});
  private detailReturnFocus: HTMLElement | null = null;
  protected readonly canShareLayout = computed(() => !this.readonly() && this.vault.writable());
  protected readonly layoutKey = computed(() => this.path() + ':' + this.view()?.id);
  protected readonly layoutScope = computed(() => resolveLayoutScope(this.layoutScopes()[this.layoutKey()], this.layoutKey() in this.personalLayouts()));
  protected readonly hasPersonalLayout = computed(() => this.layoutKey() in this.personalLayouts());
  protected readonly layout = computed(() => resolveViewLayout(this.view()?.layout, this.personalLayouts()[this.layoutKey()], this.layoutScope(), this.canShareLayout()));
  protected readonly properties = computed(() => {
    const props = this.db()?.properties.filter(p => !this.view()?.hidden?.includes(p.id)) ?? [];
    const order = this.layout().order ?? props.map(p => p.id);
    const pinned = this.layout().pinned ?? [];
    return [...props].sort((a,b) => Number(pinned.includes(b.id)) - Number(pinned.includes(a.id)) || (order.indexOf(a.id) < 0 ? 9999 : order.indexOf(a.id)) - (order.indexOf(b.id) < 0 ? 9999 : order.indexOf(b.id)));
  });
  protected readonly pinnedIds = computed(() => this.properties().filter((p) => this.layout().pinned?.includes(p.id)).map((p) => p.id));
  protected readonly hasPinned = computed(() => this.pinnedIds().length > 0);
  protected readonly lastPinnedId = computed(() => this.pinnedIds().at(-1) ?? '');
  /** Bound file plus relation targets. Unrelated vault edits keep the same snapshot object. */
  private relatedCache: { key: string; texts: Map<string, string> } | null = null;
  private readonly relatedTexts = computed(() => {
    const db = this.db();
    const texts = this.vault.texts();
    const paths = [...new Set([this.path(), ...(db?.properties ?? []).flatMap((p) => (p.database ? [p.database] : []))])].sort();
    const entries = paths.map((path) => [path, texts.get(path) ?? ''] as const);
    const previous = this.relatedCache;
    if (
      previous &&
      previous.texts.size === entries.length &&
      entries.every(([path, text]) => previous.texts.get(path) === text)
    )
      return previous;
    this.relatedCache = { key: paths.join('\n'), texts: new Map(entries) };
    return this.relatedCache;
  });
  protected readonly evaluator = computed(() => {
    const local = this.db();
    const snapshot = this.relatedTexts().texts;
    const now = new Date(this.clock.minute());
    const self = this.path();
    return databaseEvaluator((path) => {
      if (path === self && local) return local;
      try {
        return parseDatabase(snapshot.get(path) ?? '');
      } catch {
        return null;
      }
    }, now);
  });
  protected readonly filteredView = computed(() => {
    const db = this.db(),
      view = this.view();
    if(!db||!view)return {rows:[] as DbRow[]};const cell=(r:DbRow,p:string)=>this.cell(r,p);
    return filterConnectedRows(db,visibleRows(db,view,cell),this.rowFilter(),this.filterValues(),cell);
  });
  protected readonly rows=computed(()=>this.filteredView().rows);
  protected readonly summaries = computed(() => {
    const view = this.view();
    return view ? viewSummaries(view, this.rows(), (r, p) => this.cell(r, p)) : [];
  });
  protected readonly groupedSubtotals = computed(() => {
    const view = this.view();
    if (!view?.groupSubtotals?.length) return [];
    const groupProperty = this.db()?.properties.find((p) => p.id === view.group);
    return viewGroupSubtotals(
      view,
      this.rows(),
      (r, p) => this.cell(r, p),
      (r) => (groupProperty ? this.groupKeys(r, groupProperty) : 'All records'),
    );
  });
  protected groupSubtotalsFor(name: string) {
    return this.groupedSubtotals().find((g) => g.key === name)?.summaries ?? [];
  }
  protected summaryName(id: string): string {
    return this.db()?.properties.find((p) => p.id === id)?.name ?? id;
  }
  protected summaryText(value: number | string | null, aggregate?: string): string {
    const text = formatSummaryValue(value);
    return aggregate?.startsWith('percent') && text !== '—' ? text + '%' : text;
  }
  protected propertySummary(p: DbProperty): string {
    const configured = this.summaries().filter((s) => s.property === p.id);
    if (!configured.length) return this.summary(p);
    return configured.map((s) => `${this.aggregateLabel(s.aggregate)} ${this.summaryText(s.value, s.aggregate)}`).join(' · ');
  }
  protected readonly selected = computed(() =>
    this.db()?.rows.find((r) => r.id === this.selectedId()),
  );
  protected readonly property = computed(() =>
    this.db()?.properties.find((p) => p.id === this.propertyId()),
  );
  /** Grouping keys for a row (verify-live \u00a72): multi-value properties explode once per selected value. */
  protected groupKeys(row: DbRow, p: DbProperty): string[] {
    const value = this.cell(row, p.id).value;
    if (p.type === 'relation' && Array.isArray(value)) {
      if (!value.length) return [''];
      const target = this.relatedDb(p);
      return value.map((id) => {
        const rel = target?.rows.find((r) => r.id === id);
        return rel && target ? this.relatedTitle(target, rel) : String(id);
      });
    }
    return groupKeysForValue(value);
  }
  protected readonly groups = computed(() => {
    const p = this.db()?.properties.find((p) => p.id === this.view()?.group);
    const groups = new Map<string, DbRow[]>((p?.options ?? []).map((o) => [o, []]));
    for (const r of this.rows()) {
      for (const key of p ? this.groupKeys(r, p) : ['All records']) {
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(r);
      }
    }
    if (!groups.size) groups.set('', []);
    let entries = [...groups].map(([name, rows]) => ({ name, rows }));
    const sort = this.view()?.groupSort;
    if (sort === 'ascending') entries = [...entries].sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === 'descending') entries = [...entries].sort((a, b) => b.name.localeCompare(a.name));
    if (this.view()?.hideEmptyGroups) entries = entries.filter((g) => g.rows.length > 0);
    return entries;
  });
  protected readonly calendar = computed(() => {
    const [year, month] = this.month().split('-').map(Number);
    const start = new Date(Date.UTC(year!, month! - 1, 1));
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, i) => {
      const day = new Date(start);
      day.setUTCDate(day.getUTCDate() + i);
      const iso = day.toISOString().slice(0, 10);
      return {
        iso,
        day: day.getUTCDate(),
        outside: !iso.startsWith(this.month()),
        rows: this.rows().filter((r) => this.date(r).slice(0, 10) === iso),
      };
    });
  });
  protected readonly undated = computed(() => this.rows().filter((r) => !this.date(r)));
  protected readonly timeline = computed(() => {
    const entries = this.rows().flatMap((row) => {
      const start = Date.parse(this.date(row));
      if (!Number.isFinite(start)) return [];
      const rawEnd = this.view()?.endDate
        ? Date.parse(formatFormula(this.cell(row, this.view()!.endDate!).value))
        : start;
      return [{ row, start, end: Number.isFinite(rawEnd) ? Math.max(start, rawEnd) : start }];
    });
    const min = entries.length ? Math.min(...entries.map((e) => e.start)) : Date.now(),
      max = entries.length ? Math.max(...entries.map((e) => e.end)) + 86400000 : min + 86400000,
      range = max - min;
    return {
      from: new Date(min).toISOString().slice(0, 10),
      to: new Date(max).toISOString().slice(0, 10),
      entries: entries.map((e) => ({
        ...e,
        left: (100 * (e.start - min)) / range,
        width: Math.max(1, (100 * (e.end - e.start + 86400000)) / range),
      })),
    };
  });
  protected readonly chart = computed(() => {
    const bars = this.groups().map((g) => ({
      name: g.name,
      value: this.view()?.chartValue
        ? g.rows.reduce((sum, r) => {
            const v = this.cell(r, this.view()!.chartValue!).value;
            return sum + (typeof v === 'number' ? v : 0);
          }, 0)
        : g.rows.length,
    }));
    const max = Math.max(1, ...bars.map((b) => Math.abs(b.value)));
    return bars.map((b) => ({ ...b, width: (Math.abs(b.value) / max) * 100 }));
  });
  private loadedPath = '';
  private loadedVault = '';
  private lastSource = '';
  private pendingSave: Promise<void> = Promise.resolve();
  private lastFailureWrite: unknown;
  private saveAgain = false;
  constructor() {
    effect(() => { const name = this.vault.name(); try { const parsed=JSON.parse(localStorage.getItem('mindspace-table-layout:' + name) ?? '{}');if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||Object.keys(parsed).length>100)throw Error('Invalid personal layouts');for(const layout of Object.values(parsed)){const candidate=newDatabase();candidate.views[0]!.layout=layout as DbTableLayout;parseDatabase(serializeDatabase(candidate));}this.personalLayouts.set(parsed); } catch { this.personalLayouts.set({}); } });
    effect(() => { const name = this.vault.name(); try { const parsed=JSON.parse(localStorage.getItem('mindspace-layout-scope:' + name) ?? '{}');if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||Object.keys(parsed).length>100||Object.values(parsed).some(v=>v!=='local'&&v!=='shared'))throw Error('Invalid layout scopes');this.layoutScopes.set(parsed); } catch { this.layoutScopes.set({}); } });
    effect(() => {
      const path = this.path();
      if (!this.db()) return;
      const column = takeColumnFocus(path);
      if (!column) return;
      setTimeout(() => this.revealColumn(column));
    });
    effect(() => {
      const db = this.db();
      const images =
        db?.rows.flatMap((r) =>
          db.properties
            .filter((p) => p.type === 'files')
            .flatMap((p) => {
              const v = r.values[p.id];
              return Array.isArray(v)
                ? v.filter((x): x is string => typeof x === 'string' && isImagePath(x))
                : [];
            }),
        ) ?? [];
      for (const path of new Set(images)) void this.vault.ensureUrl(path);
    });
    const unregister = this.vault.registerEditor(
      uid(),
      () => this.path(),
      async () => {
        if (this.retry()) await this.persist();
      },
    );
    inject(DestroyRef).onDestroy(unregister);
    inject(DestroyRef).onDestroy(() => this.savePageStateNow());
    effect(() => {
      const path = this.path(),
        name = this.vault.name(),
        source = this.vault.text(path);
      if (
        path === this.loadedPath &&
        name === this.loadedVault &&
        (this.saving() || this.retry())
      ) {
        const write = this.vault.lastWrite();
        if (
          this.retry() &&
          write?.path === path &&
          write !== this.lastFailureWrite &&
          ['server', 'conflict'].includes(write.origin)
        ) {
          this.retry.set(false);
          this.lastSource = '';
        } else return;
      }
      if (path === this.loadedPath && name === this.loadedVault && source === this.lastSource)
        return;
      const changed = path !== this.loadedPath || name !== this.loadedVault;
      this.loadedPath = path;
      this.loadedVault = name;
      this.lastSource = source;
      this.error.set('');
      this.invalid.set(false);
      if (changed) {
        this.activeCell.set('');
        this.pendingCell.set(null);
        this.tableScroll.set({ top: 0, height: 640 });
        this.selectedId.set('');
        this.marked.set([]); this.communityMarked.set([]);
        this.propertyId.set(null);
        this.retry.set(false);
        this.activeView.set(this.viewId());
      }
      try {
        this.db.set(parseDatabase(source));
      } catch (e) {
        this.db.set(null);
        this.invalid.set(true);
        this.error.set((e as Error).message);
      }
      if (changed) this.restorePageState();
    });
    effect(() => {
      const pending = this.pendingCell();
      if (!pending) return;
      const blocked = this.blocked();
      const db = this.db();
      const row = db?.rows.find((r) => r.id === pending.rowId);
      const property = db?.properties.find((q) => q.id === pending.propertyId);
      if (!row || !property || calculated(property)) {
        this.pendingCell.set(null);
        return;
      }
      if (blocked) return;
      this.pendingCell.set(null);
      this.activeCell.set(activeCellKey(row.id, property.id));
      this.focusActiveCell();
    });
  }
  private dbStateKey(): string {
    return pageStateKey(this.vault.name(), this.path());
  }
  /** Read the live editor DOM value (typing that has not fired `input` yet). */
  private captureLiveCellDraft(): void {
    const key = this.activeCell();
    if (!key) return;
    const split = key.indexOf('\0');
    if (split < 0) return;
    const el = this.host.nativeElement.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      '[data-active-cell] input, [data-active-cell] textarea',
    );
    if (el) {
      this.cellDraft = { rowId: key.slice(0, split), propertyId: key.slice(split + 1), text: el.value };
    }
  }
  /**
   * Persist ephemeral page state (selected view, marked rows, table scroll,
   * unsubmitted form, in-progress cell edit) in sessionStorage so Exit/Back/
   * route-leave/tab-hide restores it in this tab. Never throws. A failed
   * vault save keeps its existing persistent error/retry UI and this draft.
   */
  protected savePageStateNow(throttleMs = 0): void {
    const now = Date.now();
    if (throttleMs && now - this.lastStateSaveAt < throttleMs) return;
    this.lastStateSaveAt = now;
    this.captureLiveCellDraft();
    const state: DatabasePageState = {};
    const viewId = this.view()?.id || this.activeView();
    if (viewId) state.viewId = viewId;
    const marked = this.marked();
    if (marked.length) state.marked = [...marked];
    const scrollTop = Math.round(this.tableScroll().top);
    if (scrollTop > 0) state.scrollTop = scrollTop;
    const formValues = this.formValues();
    if (Object.keys(formValues).length) state.formValues = { ...formValues };
    if (this.cellDraft) state.activeCell = { ...this.cellDraft };
    savePageState(sessionStorage, this.dbStateKey(), {
      database: Object.keys(state).length ? state : undefined,
    });
  }
  private restorePageState(): void {
    const parsed = this.db();
    if (!parsed) return;
    const saved = loadPageState(sessionStorage, this.dbStateKey())?.database;
    if (!saved) return;
    if (saved.viewId && parsed.views.some((v) => v.id === saved.viewId)) {
      this.activeView.set(saved.viewId);
    }
    if (saved.marked?.length) {
      const visible = new Set(parsed.rows.map((r) => r.id));
      const restored = saved.marked.filter((id) => visible.has(id));
      if (restored.length) {
        this.marked.set(restored);
        this.markAnchor.set(restored[restored.length - 1]!);
        this.copyStatus.set(restored.length + ' selected');
      }
    }
    if (saved.formValues && Object.keys(saved.formValues).length) {
      this.formValues.set({ ...saved.formValues });
    }
    if (saved.scrollTop) {
      const top = saved.scrollTop;
      this.tableScroll.set({ top, height: this.tableScroll().height });
      setTimeout(() => {
        const el = this.host.nativeElement.querySelector<HTMLElement>('[data-testid="database-table"]');
        if (el) el.scrollTop = top;
      }, 0);
    }
    const draft = saved.activeCell;
    if (draft) {
      const row = parsed.rows.find((r) => r.id === draft.rowId);
      const property = parsed.properties.find((q) => q.id === draft.propertyId);
      if (row && property && !calculated(property) && !['document', 'button', 'relation', 'multi-select', 'checkbox'].includes(property.type)) {
        this.cellDraft = { ...draft };
        this.activeCell.set(activeCellKey(row.id, property.id));
        this.focusActiveCell();
      } else {
        this.cellDraft = null;
      }
    }
  }
  protected selectView(id: string): void {
    this.activeView.set(id);
    this.savePageStateNow();
  }
  protected captureCellDraft(row: DbRow, p: DbProperty, event: Event): void {
    const target = event.target as HTMLInputElement | HTMLTextAreaElement;
    this.cellDraft = { rowId: row.id, propertyId: p.id, text: target.value };
    this.savePageStateNow();
  }
  @HostListener('window:pagehide') protected onDatabasePageHide(): void {
    this.savePageStateNow();
  }
  @HostListener('document:visibilitychange') protected onDatabaseVisibility(): void {
    if (document.visibilityState === 'hidden') this.savePageStateNow();
  }
  protected cell(row: DbRow, property: string) {
    const db = this.db();
    return db ? this.evaluator()(this.path(), db, row, property) : { value: null };
  }
  protected cellFormat(row: DbRow, propertyId: string): DbResolvedFormat | null {
    const view = this.view();
    return view ? resolveFormat(formatRulesForCell(view, propertyId, this.cell(row, propertyId))) : null;
  }
  protected rowFormat(row: DbRow): DbResolvedFormat | null {
    const view = this.view();
    return view ? resolveFormat(formatRulesForRow(view, (id) => this.cell(row, id))) : null;
  }
  protected cellFormatVar(row: DbRow, propertyId: string): string | null {
    const f = this.cellFormat(row, propertyId);
    return f ? `var(--tag-${f.tone})` : null;
  }
  protected rowFormatVar(row: DbRow): string | null {
    const f = this.rowFormat(row);
    return f ? `var(--tag-${f.tone})` : null;
  }
  protected cellFormatWeight(row: DbRow, propertyId: string): string | null {
    return this.cellFormat(row, propertyId)?.bold ? '700' : null;
  }
  protected rowFormatWeight(row: DbRow): string | null {
    return this.rowFormat(row)?.bold ? '700' : null;
  }
  protected cover(row: DbRow): string {
    for (const p of this.db()?.properties ?? []) {
      if (p.type !== 'files') continue;
      const v = row.values[p.id];
      if (Array.isArray(v))
        for (const path of v)
          if (typeof path === 'string' && isImagePath(path) && this.vault.urls()[path])
            return this.vault.urls()[path]!;
    }
    return '';
  }
  protected title(row: DbRow): string {
    const p = this.db()?.properties.find((p) => p.type === 'title');
    return p ? formatFormula(row.values[p.id] ?? '') || 'Untitled' : 'Untitled';
  }
  protected display(row: DbRow, p: DbProperty): string {
    if (p.type === 'relation' && p.database) {
      const target = this.relatedDb(p);
      const ids = row.values[p.id];
      return (
        target?.rows
          .filter((r) => Array.isArray(ids) && ids.includes(r.id))
          .map((r) => this.relatedTitle(target, r))
          .join(', ') ?? ''
      );
    }
    if ((p.type === 'date' || p.type === 'created' || p.type === 'updated') && (p.dateFormat || p.includeTime || p.timeFormat || p.timeZone)) {
      const v = this.cell(row, p.id).value;
      if (typeof v === 'string' && Number.isFinite(Date.parse(v))) return formatDateValue(v, p);
    }
    if (p.type === 'number' && p.numberFormat) {
      const v = this.cell(row, p.id).value;
      if (typeof v === 'number') return formatNumberValue(v, p.numberFormat);
    }
    return formatFormula(this.cell(row, p.id).value);
  }
  protected relatedDb(p: DbProperty): Database | null {
    if (p.database === this.path()) return this.db();
    try {
      return parseDatabase(this.vault.text(p.database ?? ''));
    } catch {
      return null;
    }
  }
  protected relatedTitle(db: Database, r: DbRow): string {
    return (
      formatFormula(r.values[db.properties.find((p) => p.type === 'title')?.id ?? ''] ?? '') ||
      'Untitled'
    );
  }
  protected relationSelection(row: DbRow, p: DbProperty): { id: string; label: string; linked: boolean }[] {
    const ids = Array.isArray(row.values[p.id]) ? (row.values[p.id] as string[]) : [];
    const db = this.relatedDb(p);
    return ids.map((id) => {
      const related = db?.rows.find((r) => r.id === id);
      return { id, label: related && db ? this.relatedTitle(db, related) : id, linked: !!related };
    });
  }
  protected openLinkedRow(p: DbProperty, id: string): void {
    if (!p.database || p.database === this.path()) this.openRow(id);
    else this.openLink.emit({ target: p.database, path: p.database });
  }
  protected hasRelation(row: DbRow, p: DbProperty, id: string): boolean {
    const ids = row.values[p.id];
    return Array.isArray(ids) && ids.includes(id);
  }
  /** Multi-select chip toggle (detail): writes the option array directly, preserving option order. */
  protected toggleMultiOption(row: DbRow, p: DbProperty, option: string, event: Event): void {
    if (this.blocked() || calculated(p)) return;
    const current = Array.isArray(row.values[p.id]) ? (row.values[p.id] as unknown[]).map(String) : [];
    const toggled = this.checked(event) ? [...current.filter((x) => x !== option), option] : current.filter((x) => x !== option);
    const ordered = (p.options ?? []).filter((o) => toggled.includes(o));
    const value = ordered.length ? ordered : toggled;
    try {
      validateCellValue(p, value);
      void this.change((db) => {
        const r = db.rows.find((r) => r.id === row.id);
        if (r) { r.values[p.id] = value; r.updated = new Date().toISOString(); }
      });
    } catch (e) { this.error.set((e as Error).message); }
  }
  protected toggleFormMulti(p: DbProperty, option: string, event: Event): void {
    const current = (this.formValues()[p.id] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    const next = this.checked(event) ? [...current.filter((x) => x !== option), option] : current.filter((x) => x !== option);
    this.setForm(p.id, next.join(', '));
  }
  protected formMultiHas(p: DbProperty, option: string): boolean {
    return (this.formValues()[p.id] ?? '').split(',').map((x) => x.trim()).includes(option);
  }
  protected variablesText(p?: DbProperty | null): string {
    const vars = p?.actions?.find((a) => a.type === 'define-variables')?.variables ?? {};
    return Object.entries(vars).map(([k, v]) => k + '=' + v).join(String.fromCharCode(10));
  }
  protected timeFormatLabel(format: string): string {
    return ({ hidden: 'Hidden', 'h:mm A': '12-hour (h:mm A)', 'H:mm': '24-hour (H:mm)' } as Record<string, string>)[format] ?? format;
  }
  protected peekPlacement(row: DbRow, p: DbProperty): string {
    return row.placements?.[p.id] ?? '';
  }
  protected buttonLabel(p: DbProperty): string {
    return p.action?.label || p.name;
  }
  protected date(row: DbRow): string {
    const v = this.view()?.date ? formatFormula(this.cell(row, this.view()!.date!).value) : '';
    return Number.isFinite(Date.parse(v)) ? v : '';
  }
  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
  protected blocked(): boolean {
    return this.readonly() || !this.vault.writable() || this.saving() || this.retry() || this.bulkBusy();
  }
  private async change(edit: (db: Database) => void): Promise<void> {
    // An edit made while a save is in flight queues behind that save instead
    // of being silently dropped (which also reset e.g. a filter value input
    // back to its last saved value). The edit callback runs against the
    // latest state once the in-flight save settles.
    while (this.saving()) {
      try {
        await this.pendingSave;
      } catch {
        return; // the in-flight save reports its own error; do not edit on top of it
      }
    }
    if (this.blocked() || !this.db()) return;
    try {
      const next = structuredClone(this.db()!);
      edit(next);
      parseDatabase(serializeDatabase(next));
      this.db.set(next);
      await this.persist();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
  protected async persist(): Promise<void> {
    const db = this.db();
    if (!db || this.readonly() || !this.vault.writable()) return;
    if (this.saving()) {
      this.saveAgain = true;
      return;
    }
    const path = this.loadedPath,
      vault = this.loadedVault,
      source = serializeDatabase(db);
    this.vault.touchDirty(path);
    this.saving.set(true);
    this.saveAgain = false;
    this.error.set('');
    this.pendingSave = this.vault.writeText(path, source, 'database');
    await this.pendingSave;
    if (path !== this.loadedPath || vault !== this.vault.name()) {
      this.saving.set(false);
      return;
    }
    const ok = this.vault.text(path) === source;
    if (ok) this.lastSource = source;
    if (!ok) this.lastFailureWrite = this.vault.lastWrite();
    this.retry.set(!ok);
    this.saving.set(false);
    if (!ok)
      this.error.set(
        'Could not save this database. Your draft is retained. Retry, or resolve the vault conflict before continuing.',
      );
    if (ok && (this.saveAgain || serializeDatabase(this.db() ?? db) !== source)) {
      this.saveAgain = false;
      await this.persist();
    }
  }
  protected async reload(): Promise<void> {
    this.pendingCell.set(null);
    this.vault.discardDraft(this.path());
    this.retry.set(false);
    this.lastSource = '';
    this.db.set(null);
    const text = this.vault.text(this.path());
    try {
      this.db.set(parseDatabase(text));
      this.error.set('');
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
  protected rename(event: Event): void {
    const value = this.text(event).trim();
    if (value)
      void this.change((db) => {
        db.name = value;
      });
  }
  protected setCell(row: DbRow, p: DbProperty, event: Event): boolean {
    if (calculated(p)) return false;
    try {
      let value: FormulaValue =
        p.type === 'checkbox'
          ? this.checked(event)
          : p.type === 'relation' || p.type === 'multi-select'
            ? [...(event.target as HTMLSelectElement).selectedOptions].map((o) => o.value)
            : parseCell(p, this.text(event));
      validateCellValue(p, value);
      void this.change((db) => {
        const r = db.rows.find((r) => r.id === row.id)!;
        r.values[p.id] = value;
        r.updated = new Date().toISOString();
      });
      return true;
    } catch (e) {
      this.error.set((e as Error).message);
      return false;
    }
  }
  protected async addRow(group?: string): Promise<void> {
    let id = '';
    await this.change((db) => {
      const template = db.templates.find((t) => t.id === this.templateId());
      const row = newRow(db, template);
      id = row.id;
      const grouping = db.properties.find((p) => p.id === this.view()?.group);
      if (group !== undefined && grouping && ['select', 'status', 'text'].includes(grouping.type))
        row.values[grouping.id] = group;
      if (template) row.templateBody = template.body;
      db.rows.push(row);
    });
    if (id) this.openRow(id);
  }
  protected openRow(id: string): void {
    const row = this.db()?.rows.find((r) => r.id === id);
    if (row && this.peekMode() === 'full') { void this.openPage(row); return; }
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.host.nativeElement.contains(active) && !active.closest('[role="dialog"]')) this.detailReturnFocus = active;
    this.selectedId.set(id);
    this.deleting.set(false);
    setTimeout(() =>
      this.host.nativeElement.querySelector<HTMLElement>('[role="dialog"] button')?.focus(),
    );
  }
  protected closeRow(): void {
    this.selectedId.set('');
    this.deleting.set(false);
    const target = this.detailReturnFocus;
    this.detailReturnFocus = null;
    setTimeout(() => {
      if (target?.isConnected) target.focus();
      else this.host.nativeElement.querySelector<HTMLElement>('[data-testid="database-table"]')?.focus();
    });
  }
  protected duplicateRow(): void {
    const row = this.selected();
    if (row)
      void this.change((db) => {
        const copy = structuredClone(row);
        copy.id = uid();
        delete copy.page;
        copy.created = copy.updated = new Date().toISOString();
        db.rows.push(copy);
      });
  }
  protected deleteRow(): void {
    const id = this.selectedId();
    void this.change((db) => {
      const row=db.rows.find(r=>r.id===id);if(row)(db.trashedRows??=[]).push(row);
      db.rows = db.rows.filter((r) => r.id !== id);
    });
    this.closeRow();
  }
  protected restoreRow(id:string):void{void this.change(db=>{const i=db.trashedRows?.findIndex(r=>r.id===id)??-1;if(i<0)return;if(db.rows.some(r=>r.id===id))throw Error('Record ID already exists.');db.rows.push(db.trashedRows!.splice(i,1)[0]!);});}
  protected async openPage(rowArg?: DbRow): Promise<void> {
    const row = rowArg ?? this.selected();
    if (!row) return;
    const closePeek = () => { if (this.selectedId() === row.id) this.closeRow(); };
    if (row.page && this.vault.filePaths().includes(row.page)) {
      this.openLink.emit({ target: row.page, path: row.page });
      closePeek();
      return;
    }
    if (this.blocked()) return;
    const parent = joinPath(
      dirname(this.path()),
      this.path()
        .split('/')
        .at(-1)!
        .replace(/\.database\.json$/i, '') + ' records',
    );
    const page = joinPath(parent, `${row.id}.md`);
    const nested = joinPath(joinPath(parent, `${row.id} pages`), 'Untitled page.md');
    const cleanTitle = this.title(row).replace(/[\r\n[\]]/g, ' ').trim() || 'Untitled';
    if (!this.vault.filePaths().includes(nested)) {
      try {
        await this.vault.createFile(
          nested,
          `# Untitled page\n\n[[${page}|Back to ${cleanTitle}]]\n`,
        );
      } catch { /* the record page still opens; its nested-page link is omitted below */ }
    }
    await this.vault.createFile(page, this.recordPageContent(row, nested));
    if (!this.vault.filePaths().includes(page)) {
      this.error.set('Could not create the record page.');
      return;
    }
    await this.change((db) => {
      const r = db.rows.find((r) => r.id === row.id);
      if (r) r.page = page;
    });
    if (!this.retry()) {
      this.openLink.emit({ target: page, path: page });
      closePeek();
    }
  }
  private recordPageContent(row: DbRow, nested: string): string {
    const name = this.title(row).replace(/[\r\n[\]]/g, ' ').trim() || 'Untitled';
    const lines = [
      '---',
      `database: ${this.path()}`,
      `record: ${row.id}`,
      '---',
      `# ${name}`,
      '',
    ];
    for (const prop of this.db()?.properties ?? []) {
      if (prop.type === 'title' || effectivePlacement(row, this.view(), prop) === 'hidden') continue;
      const value = this.display(row, prop).replace(/[\r\n]+/g, ' ').trim();
      if (value) lines.push(`- **${prop.name}:** ${value}`);
    }
    if (row.templateBody?.trim()) lines.push('', row.templateBody);
    lines.push('', `[[${this.path()}|Back to database]]`, '');
    if (this.vault.filePaths().includes(nested))
      lines.push(`[[${nested.replace(/\.md$/i, '')}|Open page]]`, '');
    return lines.join('\n');
  }
  protected async saveTemplate(event: Event): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement),
      name = String(data.get('name') ?? '').trim();
    if (!name) return;
    await this.change((db) => {
      db.templates.push({
        id: uid(),
        name,
        values: structuredClone(this.selected()?.values ?? {}),
        body: String(data.get('body') ?? ''),
      });
    });
  }
  protected deleteTemplate(id: string): void {
    void this.change((db) => {
      db.templates = db.templates.filter((t) => t.id !== id);
    });
  }
  protected async addView(event: Event): Promise<void> {
    const type = this.text(event) as ViewType;
    if (!VIEW_TYPES.includes(type)) return;
    let id = '';
    await this.change((db) => {
      const v = newView(type);
      v.group = db.properties.find((p) => p.type === 'status' || p.type === 'select')?.id;
      v.date = db.properties.find((p) => p.type === 'date')?.id;
      db.views.push(v);
      id = v.id;
    });
    if (id) { this.activeView.set(id); this.savePageStateNow(); }
    (event.target as HTMLSelectElement).value = '';
  }
  protected editView(key: string, value: unknown): void {
    const id = this.view()?.id;
    void this.change((db) => {
      const v = db.views.find((v) => v.id === id);
      if (v) Object.assign(v, { [key]: value });
    });
  }
  protected async createRichCell(row:DbRow,p:DbProperty):Promise<void> {
    if(this.blocked())return;const path=joinPath(dirname(this.path()),'Record pages/'+row.id+'-'+p.id+'.mindpage.json');
    try{if(!this.vault.filePaths().includes(path)){const d=newDocument(this.title(row)+' — '+p.name);d.bindings={parent:this.path()};d.properties={'Parent row':row.id};await this.vault.createFile(path,serializeDocument(d));if(!this.vault.filePaths().includes(path))throw Error('Could not create record document.');}await this.change(db=>{db.rows.find(r=>r.id===row.id)!.values[p.id]=path;});}catch(e){this.error.set((e as Error).message);}
  }
  protected cellHref(row: DbRow, p: DbProperty): string {
    const value = this.display(row,p).trim();
    if (p.type === 'email') return 'mailto:' + encodeURIComponent(value);
    if (p.type === 'phone') return 'tel:' + value.replace(/[^+0-9()-]/g,'');
    return /^https?:\/\//i.test(value) ? value : '';
  }
  protected readonly gridEngine = computed(() => this.layout().engine ?? (this.rows().length > 500 ? 'community' : 'table'));
  protected readonly gridRows = computed(() => this.rows().map(row => ({id:row.id,values:Object.fromEntries(this.properties().map(p=>[p.id,this.cell(row,p.id).value]))})));
  protected readonly tablePrefix = computed(() => {
    const layout = this.layout();
    const base = layout.density === 'tall' ? 64 : 34;
    return buildRowPrefix(this.rows().map((r) => layout.rowHeights?.[r.id] ?? base));
  });
  protected readonly tableWindowState = computed(() =>
    tableWindow({
      prefix: this.tablePrefix(),
      scrollTop: this.tableScroll().top,
      viewportHeight: this.tableScroll().height,
      overscan: 12,
    }),
  );
  protected readonly tableRows = computed(() => {
    const w = this.tableWindowState();
    return this.rows().slice(w.start, w.end);
  });
  protected onTableScroll(event: Event): void {
    const el = event.currentTarget as HTMLElement;
    this.tableScroll.set({ top: el.scrollTop, height: el.clientHeight || 640 });
    this.savePageStateNow(400);
  }
  @HostListener('window:resize') protected onTableResize(): void {
    const el = this.host.nativeElement.querySelector<HTMLElement>('[data-testid="database-table"]');
    if (el) this.tableScroll.set({ top: el.scrollTop, height: el.clientHeight || 640 });
  }
  protected isActiveCell(row: DbRow, p: DbProperty): boolean {
    return isActiveCellKey(this.activeCell(), row.id, p.id);
  }
  protected activateCell(row: DbRow, p: DbProperty): void {
    if (calculated(p)) return;
    if (this.blocked()) {
      // A click landing while a save, retry or bulk edit transiently blocks
      // the grid must not be silently dropped: remember it and open the
      // editor once the block clears (see the pendingCell effect).
      this.pendingCell.set({ rowId: row.id, propertyId: p.id });
      return;
    }
    this.pendingCell.set(null);
    this.activeCell.set(activeCellKey(row.id, p.id));
    this.focusActiveCell();
  }
  private focusActiveCell(): void {
    setTimeout(() => {
      const el = this.host.nativeElement.querySelector<HTMLElement>(
        '[data-active-cell] input, [data-active-cell] textarea, [data-active-cell] select',
      );
      if (!el) return;
      const draft = this.cellDraft;
      if (
        draft &&
        this.activeCell() === activeCellKey(draft.rowId, draft.propertyId) &&
        (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
      ) {
        el.value = draft.text;
      }
      el.focus();
      try {
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.select();
      } catch {}
    }, 0);
  }
  private focusCellPreview(row: DbRow, p: DbProperty): void {
    setTimeout(() => {
      this.host.nativeElement
        .querySelector<HTMLElement>('[data-cell-preview="' + CSS.escape(row.id + ':' + p.id) + '"]')
        ?.focus();
    }, 0);
  }
  protected commitCell(row: DbRow, p: DbProperty, event: Event): void {
    if (this.setCell(row, p, event)) {
      this.cellDraft = null;
      this.pendingCell.set(null);
      this.activeCell.set('');
      this.focusCellPreview(row, p);
    }
    // Rejected values keep the editor open with the typed text for fixing.
  }
  protected cancelActiveCell(row: DbRow, p: DbProperty): void {
    this.cellDraft = null;
    this.pendingCell.set(null);
    this.activeCell.set('');
    this.focusCellPreview(row, p);
  }
  protected cellEditorKeys(row: DbRow, p: DbProperty, event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.cancelActiveCell(row, p);
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      if (!this.setCell(row, p, event)) return;
      this.cellDraft = null;
      this.pendingCell.set(null);
      this.activeCell.set('');
      const following = this.properties().slice(this.properties().findIndex((q) => q.id === p.id) + 1);
      const editable = following.find(
        (q) => !calculated(q) && !['document', 'button', 'relation', 'multi-select', 'checkbox'].includes(q.type),
      );
      if (editable && !this.blocked()) this.activateCell(row, editable);
      else {
        const preview = following.find((q) => ['document', 'button', 'relation', 'multi-select', 'checkbox'].includes(q.type) || !calculated(q));
        if (preview) this.focusCellPreview(row, preview);
        else this.focusCellPreview(row, p);
      }
      return;
    }
    if (event.key === 'Enter') {
      const target = event.target as HTMLElement;
      if (target.tagName === 'TEXTAREA') return;
      event.preventDefault();
      this.commitCell(row, p, event);
    }
  }
  protected toggleCellCheckbox(row: DbRow, p: DbProperty): void {
    if (this.blocked() || calculated(p)) return;
    const next = row.values[p.id] !== true;
    try {
      validateCellValue(p, next);
      void this.change((db) => {
        const r = db.rows.find((r) => r.id === row.id);
        if (r) {
          r.values[p.id] = next;
          r.updated = new Date().toISOString();
        }
      });
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
  protected gridPreviewText(row: DbRow, p: DbProperty): string {
    if (p.type === 'relation') {
      const labels = this.relationSelection(row, p).map((item) => item.label);
      return labels.length ? capPreviewLabels(labels) : 'Empty';
    }
    if (p.type === 'multi-select') {
      const values = Array.isArray(row.values[p.id]) ? (row.values[p.id] as unknown[]).map(String) : [];
      return values.length ? capPreviewLabels(values) : 'Empty';
    }
    return this.display(row, p);
  }
  protected ensureTableRowVisible(index: number): void {
    const current = this.tableScroll();
    const top = scrollTopForIndex(this.tablePrefix(), index, current.height, current.top);
    if (top === current.top) return;
    this.tableScroll.set({ top, height: current.height });
    const el = this.host.nativeElement.querySelector<HTMLElement>('[data-testid="database-table"]');
    if (el) el.scrollTop = top;
  }
  protected readonly cellFormats = computed(() => {
    const out: Record<string, Record<string, DbResolvedFormat>> = {};
    for (const row of this.rows()) {
      const cells: Record<string, DbResolvedFormat> = {};
      for (const p of this.properties()) {
        const f = this.cellFormat(row, p.id);
        if (f) cells[p.id] = f;
      }
      if (Object.keys(cells).length) out[row.id] = cells;
    }
    return out;
  });
  protected readonly rowFormats = computed(() => {
    const out: Record<string, DbResolvedFormat> = {};
    for (const row of this.rows()) {
      const f = this.rowFormat(row);
      if (f) out[row.id] = f;
    }
    return out;
  });
  protected gridCell(event:{row:string;property:string;value:string}):void { const row=this.db()?.rows.find(r=>r.id===event.row),property=this.db()?.properties.find(p=>p.id===event.property);if(!row||!property)return;void this.change(db=>{db.rows.find(r=>r.id===row.id)!.values[property.id]=parseCell(property,event.value);}); }
  protected columnWidth(p: DbProperty): number { return this.layout().widths?.[p.id] ?? (p.type === 'title' ? 260 : 180); }
  private revealColumn(id: string): void {
    const header = this.host.nativeElement.querySelector<HTMLElement>(
      'th[data-column="' + CSS.escape(id) + '"]',
    );
    if (!header) return;
    header.tabIndex = -1;
    header.scrollIntoView({ block: 'center', inline: 'center' });
    header.focus();
  }
  protected tableWidth(): number { return 44 + this.properties().reduce((n,p) => n + this.columnWidth(p), 0); }
  protected pinOffset(id: string): number | null { if (!this.layout().pinned?.includes(id)) return null; let x = 44; for (const p of this.properties()) { if (p.id === id) break; x += this.columnWidth(p); } return x; }
  protected setLayout(patch: Partial<DbTableLayout>, target: 'local' | 'shared' = layoutWriteTarget(this.layoutScope(), this.canShareLayout())): void {
    const next = {...this.layout(), ...patch};
    if (target === 'local') {
      this.personalLayouts.update(all => ({...all, [this.layoutKey()]: next}));
      this.persistPersonalLayouts();
    } else this.editView('layout', next);
  }
  private persistPersonalLayouts(): void {
    try { localStorage.setItem('mindspace-table-layout:' + this.vault.name(), JSON.stringify(this.personalLayouts())); } catch {}
  }
  protected setLayoutScope(scope: DbLayoutScope): void {
    if (scope === this.layoutScope()) return;
    const current = {...this.layout()};
    this.layoutScopes.update(all => ({...all, [this.layoutKey()]: scope}));
    try { localStorage.setItem('mindspace-layout-scope:' + this.vault.name(), JSON.stringify(this.layoutScopes())); } catch {}
    // Carry the visible layout into the newly chosen store so switching scope never changes the screen.
    const target = layoutWriteTarget(scope, this.canShareLayout());
    if (target === 'local' && !Object.keys(current).length) {
      this.personalLayouts.update(all => { const next = {...all}; delete next[this.layoutKey()]; return next; });
      this.persistPersonalLayouts();
    } else this.setLayout(current, target);
  }
  protected clearPersonalLayout(): void {
    this.personalLayouts.update(all => { const next = {...all}; delete next[this.layoutKey()]; return next; });
    this.persistPersonalLayouts();
  }
  protected autoFit(p: DbProperty): void {
    const max = Math.max(p.name.length, ...this.rows().slice(0,500).map(r => this.display(r,p).split('\n').reduce((n,l) => Math.max(n,l.length),0)));
    this.setLayout({widths: {...this.layout().widths, [p.id]: Math.min(600,Math.max(100, max * 8 + 40))}});
  }
  protected resizeColumn(p: DbProperty, event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation();
    const target = event.currentTarget as HTMLElement, start = event.clientX, width = this.columnWidth(p);
    target.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => {const table=target.closest('table'),next=Math.min(600,Math.max(100,width+e.clientX-start));table?.querySelector<HTMLElement>('col[data-column="' + CSS.escape(p.id) + '"]')?.style.setProperty('width',next+'px');table?.style.setProperty('min-width',(this.tableWidth()+next-width)+'px');};
    const end = (e: PointerEvent) => { target.removeEventListener('pointermove',move); target.removeEventListener('pointerup',end); target.removeEventListener('pointercancel',cancel); this.setLayout({widths:{...this.layout().widths,[p.id]:Math.min(600,Math.max(100,width+e.clientX-start))}}); };
    const cancel = () => { target.removeEventListener('pointermove',move); target.removeEventListener('pointerup',end); target.removeEventListener('pointercancel',cancel); target.closest('table')?.querySelector<HTMLElement>('col[data-column="' + CSS.escape(p.id) + '"]')?.style.setProperty('width',width+'px'); };
    target.addEventListener('pointermove',move); target.addEventListener('pointerup',end); target.addEventListener('pointercancel',cancel);
  }
  protected columnKey(p: DbProperty, event: KeyboardEvent): void {
    if (!['ArrowLeft','ArrowRight','Home'].includes(event.key)) return;
    event.preventDefault(); this.setLayout({widths:{...this.layout().widths,[p.id]:event.key==='Home' ? (p.type==='title'?260:180) : Math.min(600,Math.max(100,this.columnWidth(p)+(event.key==='ArrowRight'?16:-16)))}});
  }
  protected setRowHeight(row: DbRow, value: string): void {
    const heights = {...this.layout().rowHeights}; if (!value) delete heights[row.id]; else heights[row.id] = Math.min(1200,Math.max(32,Number(value)||44));
    this.setLayout({rowHeights:heights});
  }
  protected pinColumn(id: string): void { const pinned = this.layout().pinned ?? []; this.setLayout({pinned:pinned.includes(id)?pinned.filter(x=>x!==id):[...pinned,id]}); }
  protected moveColumn(id: string, delta: number): void {
    const order = this.properties().map(p=>p.id), index = order.indexOf(id), next = index+delta;
    if (next<0 || next>=order.length) return; [order[index],order[next]]=[order[next]!,order[index]!]; this.setLayout({order});
  }
  protected removeView(): void {
    const id = this.view()?.id;
    void this.change((db) => {
      if (db.views.length > 1) db.views = db.views.filter((v) => v.id !== id);
    });
  }
  protected showSettings(section: 'filters' | 'sorts'): void {
    const menu = this.host.nativeElement.querySelector<HTMLDetailsElement>('[data-view-settings]');
    if (!menu) return;
    menu.open = true;
    requestAnimationFrame(() => {
      const area = menu.querySelector<HTMLElement>(`[data-section="${section}"]`);
      area?.scrollIntoView({ block: 'nearest' });
      area?.querySelector<HTMLElement>('button,select,input')?.focus();
    });
  }
  private closeMenus(): void {
    for (const menu of this.host.nativeElement.querySelectorAll<HTMLDetailsElement>(
      '.db-more[open],details[data-view-settings][open]',
    ))
      menu.open = false;
  }
  @HostListener('document:click', ['$event']) protected outsideMenus(event: MouseEvent): void {
    for (const menu of this.host.nativeElement.querySelectorAll<HTMLDetailsElement>(
      '.db-more[open],details[data-view-settings][open]',
    )) {
      if (
        event.target instanceof Node &&
        !menu.contains(event.target) &&
        !(event.target instanceof Element && event.target.closest('[data-settings-trigger]'))
      )
        menu.open = false;
    }
  }
  protected addFilter(): void {
    const filters = [
      ...(this.view()?.filters ?? []),
      { property: this.db()!.properties[0]!.id, operator: 'contains' as const, value: '' },
    ];
    this.editView('filters', filters);
  }
  private fitOperator(propertyId: string, operator: DbFilter['operator']): DbFilter['operator'] {
    const prop = this.db()?.properties.find((x) => x.id === propertyId);
    if (!prop) return operator;
    const allowed = operatorsForProperty(prop);
    return allowed.includes(operator) ? operator : allowed[0]!;
  }
  protected filter(index: number, key: string, event: Event): void {
    const id = this.view()?.id,
      value = this.text(event);
    void this.change((db) => {
      const v = db.views.find((x) => x.id === id);
      if (v?.filters[index]) {
        Object.assign(v.filters[index]!, { [key]: value });
        if (key === 'property') v.filters[index]!.operator = this.fitOperator(value, v.filters[index]!.operator);
      }
    });
  }
  protected removeFilter(index: number): void {
    this.editView(
      'filters',
      this.view()!.filters.filter((_, i) => i !== index),
    );
  }
  protected addFilterGroup(): void {
    const first = this.db()?.properties[0];
    if (!first) return;
    const group: DbFilterGroup = {
      id: uid(),
      mode: 'and',
      filters: [{ property: first.id, operator: 'contains', value: '' }],
    };
    this.editView('filterGroups', [...(this.view()?.filterGroups ?? []), group]);
  }
  protected filterGroup(index: number, key: string, event: Event): void {
    const groups = structuredClone(this.view()!.filterGroups ?? []);
    Object.assign(groups[index]!, { [key]: this.text(event) });
    this.editView('filterGroups', groups);
  }
  protected addGroupFilter(index: number): void {
    const first = this.db()?.properties[0];
    if (!first) return;
    const groups = structuredClone(this.view()!.filterGroups ?? []);
    groups[index]!.filters.push({ property: first.id, operator: 'contains', value: '' });
    this.editView('filterGroups', groups);
  }
  protected groupFilter(groupIndex: number, index: number, key: string, event: Event): void {
    const id = this.view()?.id,
      value = this.text(event);
    void this.change((db) => {
      const v = db.views.find((x) => x.id === id),
        f = v?.filterGroups?.[groupIndex]?.filters[index];
      if (f) {
        Object.assign(f, { [key]: value });
        if (key === 'property') f.operator = this.fitOperator(value, f.operator);
      }
    });
  }
  protected removeGroupFilter(groupIndex: number, index: number): void {
    const groups = structuredClone(this.view()!.filterGroups ?? []);
    groups[groupIndex]!.filters = groups[groupIndex]!.filters.filter((_, i) => i !== index);
    this.editView('filterGroups', groups);
  }
  protected removeFilterGroup(index: number): void {
    this.editView(
      'filterGroups',
      (this.view()!.filterGroups ?? []).filter((_, i) => i !== index),
    );
  }
  protected addSort(): void {
    this.editView('sorts', [
      ...this.view()!.sorts,
      { property: this.db()!.properties[0]!.id, direction: 'asc' },
    ]);
  }
  protected sort(index: number, key: string, event: Event): void {
    const sorts = structuredClone(this.view()!.sorts);
    Object.assign(sorts[index]!, { [key]: this.text(event) });
    this.editView('sorts', sorts);
  }
  protected removeSort(index: number): void {
    this.editView(
      'sorts',
      this.view()!.sorts.filter((_, i) => i !== index),
    );
  }
  protected addFormatRule(): void {
    const first = this.db()?.properties[0];
    if (!first) return;
    const rule: DbFormatRule = {
      id: uid(),
      property: first.id,
      scope: 'cell',
      operator: 'contains',
      value: '',
      tone: 'blue',
    };
    this.editView('formatRules', [...(this.view()?.formatRules ?? []), rule]);
  }
  protected formatRule(index: number, key: string, event: Event): void {
    const id = this.view()?.id,
      value = this.text(event);
    void this.change((db) => {
      const v = db.views.find((x) => x.id === id),
        r = v?.formatRules?.[index];
      if (r) Object.assign(r, { [key]: value });
    });
  }
  protected formatRuleBold(index: number, event: Event): void {
    const rules = structuredClone(this.view()!.formatRules ?? []);
    rules[index]!.bold = this.checked(event);
    this.editView('formatRules', rules);
  }
  protected removeFormatRule(index: number): void {
    this.editView(
      'formatRules',
      (this.view()!.formatRules ?? []).filter((_, i) => i !== index),
    );
  }
  protected addSummary(): void {
    const first =
      this.db()?.properties.find((p) => p.type === 'number') ?? this.db()?.properties[0];
    if (!first) return;
    const summary: DbSummary = {
      id: uid(),
      property: first.id,
      aggregate: first.type === 'number' ? 'sum' : 'count',
    };
    this.editView('summaries', [...(this.view()?.summaries ?? []), summary]);
  }
  protected summaryRule(index: number, key: string, event: Event): void {
    const summaries = structuredClone(this.view()!.summaries ?? []);
    Object.assign(summaries[index]!, { [key]: this.text(event) });
    this.editView('summaries', summaries);
  }
  protected removeSummary(index: number): void {
    this.editView(
      'summaries',
      (this.view()!.summaries ?? []).filter((_, i) => i !== index),
    );
  }
  protected addGroupSubtotal(): void {
    if ((this.view()?.groupSubtotals ?? []).length >= 10) return;
    const first =
      this.db()?.properties.find((p) => p.type === 'number') ?? this.db()?.properties[0];
    if (!first) return;
    const subtotal: DbSummary = {
      id: uid(),
      property: first.id,
      aggregate: first.type === 'number' ? 'sum' : 'count',
    };
    this.editView('groupSubtotals', [...(this.view()?.groupSubtotals ?? []), subtotal]);
  }
  protected groupSubtotalRule(index: number, key: string, event: Event): void {
    const subtotals = structuredClone(this.view()!.groupSubtotals ?? []);
    Object.assign(subtotals[index]!, { [key]: this.text(event) });
    this.editView('groupSubtotals', subtotals);
  }
  protected removeGroupSubtotal(index: number): void {
    this.editView(
      'groupSubtotals',
      (this.view()!.groupSubtotals ?? []).filter((_, i) => i !== index),
    );
  }
  protected hide(p: DbProperty, event: Event): void {
    const hidden = new Set(this.view()?.hidden ?? []);
    this.checked(event) ? hidden.delete(p.id) : hidden.add(p.id);
    this.editView('hidden', [...hidden]);
  }
  protected editProperty(id: string | null): void {
    this.propertyId.set(id);
    const p = this.property();
    this.propertyType.set(p?.type ?? 'text');
    this.rollRelation.set(p?.relation ?? '');
    this.buttonActionType.set(p?.actions?.[0]?.type ?? 'edit-property');
    this.formulaDraft.set(p?.formula ?? '');
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>('[aria-label="Property settings"] input')
        ?.focus(),
    );
  }
  /** Resolve a button field value: @Property mentions read the current row, defined variables by name, leading = formulas evaluate against the current row. */
  private resolveButtonValue(raw: string, row: DbRow, vars: Record<string, string>): string {
    const db = this.db();
    if (raw.startsWith('=')) {
      try {
        return formatFormula(formula(raw.slice(1), {
          now: new Date(this.clock.minute()),
          property: (name) => {
            const p = db?.properties.find((x) => x.name === name);
            if (!p) throw Error(`Unknown property: ${name}`);
            return this.cell(row, p.id).value;
          },
        }));
      } catch { return raw; }
    }
    if (raw.startsWith('@')) {
      const p = db?.properties.find((x) => x.name === raw.slice(1).trim());
      return p ? this.display(row, p) : raw;
    }
    return vars[raw] ?? raw;
  }
  private applyButtonEdit(db: Database, row: DbRow, action: NonNullable<DbProperty['actions']>[number], vars: Record<string, string>, sourceRow: DbRow): void {
    const target = db.properties.find((x) => x.name === (action.property ?? ''));
    if (!target) throw Error(`Button property not found: ${action.property ?? ''}`);
    const value = parseCell(target, this.resolveButtonValue(action.value ?? '', sourceRow, vars));
    validateCellValue(target, value);
    row.values[target.id] = value;
    row.updated = new Date().toISOString();
  }
  /** Phase-1 vault-local button actions (verify-live \u00a73), executed in order; Phase-2 connector actions fail with an explanation, never a silent dead click. */
  protected async runButtonActions(row: DbRow, p: DbProperty): Promise<void> {
    const actions = p.actions ?? [];
    if (!actions.length || this.blocked() || this.buttonBusy()) return;
    this.buttonBusy.set(true);
    try {
      const vars: Record<string, string> = {};
      for (const action of actions) {
        if (BUTTON_ACTIONS_PHASE2.includes(action.type))
          throw Error(`${this.buttonActionLabel(action.type)} is not available yet \u2014 it needs a connection or permission (Phase 2).`);
        if (action.type === 'show-confirmation') {
          if (!confirm(action.text?.trim() || 'Run this button action?')) return;
        } else if (action.type === 'define-variables') {
          Object.assign(vars, action.variables ?? {});
        } else if (action.type === 'edit-property') {
          const db = this.db();
          if (!db) throw Error('Database not loaded.');
          const targetProp = db.properties.find((x) => x.name === (action.property ?? ''));
          if (!targetProp) throw Error(`Button property not found: ${action.property ?? ''}`);
          const parsed = parseCell(targetProp, this.resolveButtonValue(action.value ?? '', row, vars));
          validateCellValue(targetProp, parsed);
          await this.change((next) => {
            const r = next.rows.find((x) => x.id === row.id);
            if (r) { r.values[targetProp.id] = parsed; r.updated = new Date().toISOString(); }
          });
        } else if (action.type === 'edit-pages-in') {
          const targetPath = action.database ?? '';
          if (!targetPath) throw Error('Edit pages in needs a target database.');
          const target = parseDatabase(this.vault.text(targetPath) || (await this.vault.ensureText(targetPath)));
          for (const r of target.rows) this.applyButtonEdit(target, r, action, vars, row);
          const source = serializeDatabase(target);
          await this.vault.writeText(targetPath, source, 'database-button');
          if (this.vault.text(targetPath) !== source) throw Error('Could not save the edited pages; retry safely.');
        } else if (action.type === 'add-page-to') {
          const targetPath = action.database ?? '';
          if (!targetPath) throw Error('Add page to needs a target database.');
          const target = parseDatabase(this.vault.text(targetPath) || (await this.vault.ensureText(targetPath)));
          const fresh = newRow(target);
          const titleProp = target.properties.find((x) => x.type === 'title');
          if (titleProp) fresh.values[titleProp.id] = this.title(row);
          if (action.property) this.applyButtonEdit(target, fresh, action, vars, row);
          validateDatabaseRow(target, fresh);
          target.rows.push(fresh);
          const source = serializeDatabase(target);
          await this.vault.writeText(targetPath, source, 'database-button');
          if (this.vault.text(targetPath) !== source) throw Error('Could not add the page; retry safely.');
        } else if (action.type === 'open-page-url') {
          const dest = (action.text ?? '').trim();
          if (!dest) throw Error('Open page or URL needs a destination.');
          if (/^https?:\/\//i.test(dest)) window.open(dest, '_blank', 'noopener');
          else this.openLink.emit({ target: dest, path: dest });
        }
      }
      this.error.set('');
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.buttonBusy.set(false);
    }
  }
  protected saveProperty(event: Event): void {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement),
      id = this.propertyId();
    void this.change((db) => {
      const existing = db.properties.find((p) => p.id === id);
      const name = String(data.get('name') ?? '').trim();
      if (!name) throw Error('A property name is required');
      if (db.properties.some((p) => p.name === name && p.id !== id))
        throw Error('Property names must be unique');
      const propertyTypeValue = existing?.type ?? (data.get('type') as PropertyType);
      const requiredApplies = !['formula','rollup','created','updated','id','document','button','title'].includes(propertyTypeValue);
      const maxLengthRaw = String(data.get('maxLength') ?? '').trim();
      const p: DbProperty = {
        ...existing,
        id: id || uid(),
        name,
        required: requiredApplies && data.get('required') === 'on' ? true : undefined,
        editor: propertyTypeValue === 'text' && data.get('editor') === 'multiline' ? 'multiline' : undefined,
        numberFormat: propertyTypeValue === 'number' && NUMBER_FORMATS.includes(String(data.get('numberFormat') ?? '')) ? String(data.get('numberFormat')) : undefined,
        placement: (['header', 'sidebar', 'hidden'].includes(String(data.get('placement') ?? '')) ? String(data.get('placement')) : undefined) as DbProperty['placement'],
        dateFormat: ['date', 'created', 'updated'].includes(propertyTypeValue) && DATE_FORMATS.includes(String(data.get('dateFormat') ?? '')) ? String(data.get('dateFormat')) : undefined,
        timeFormat: ['date', 'created', 'updated'].includes(propertyTypeValue) && TIME_FORMATS.includes(String(data.get('timeFormat') ?? '') as 'hidden') ? (String(data.get('timeFormat')) as DbProperty['timeFormat']) : undefined,
        includeTime: ['date', 'created', 'updated'].includes(propertyTypeValue) && data.get('includeTime') === 'on' ? true : undefined,
        timeZone: ['date', 'created', 'updated'].includes(propertyTypeValue) && String(data.get('timeZone') ?? '').trim() && isValidTimeZone(String(data.get('timeZone')).trim()) ? String(data.get('timeZone')).trim() : undefined,
        actions: (() => {
          if (propertyTypeValue !== 'button') return undefined;
          const type = String(data.get('buttonAction') ?? '');
          if (!BUTTON_ACTIONS_PHASE1.includes(type as (typeof BUTTON_ACTIONS_PHASE1)[number])) return existing?.actions;
          const a: NonNullable<DbProperty['actions']>[number] = { type: type as NonNullable<DbProperty['actions']>[number]['type'] };
          if (['edit-property', 'edit-pages-in', 'add-page-to'].includes(type)) { a.property = String(data.get('buttonProperty') ?? ''); a.value = String(data.get('buttonValue') ?? ''); }
          if (['add-page-to', 'edit-pages-in'].includes(type)) a.database = String(data.get('buttonDatabase') ?? '');
          if (['show-confirmation', 'open-page-url'].includes(type)) a.text = String(data.get('buttonText') ?? '');
          if (type === 'define-variables') {
            const variables: Record<string, string> = {};
            for (const line of String(data.get('buttonVariables') ?? '').split('\n')) {
              const trimmed = line.trim();
              if (!trimmed) continue;
              const eq = trimmed.indexOf('=');
              if (eq < 1) throw Error('Variables must be one name=value per line.');
              variables[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
            }
            a.variables = variables;
          }
          return [a];
        })(),
        maxLength: ['text', 'title'].includes(propertyTypeValue) && maxLengthRaw ? Number(maxLengthRaw) : undefined,
        type: propertyTypeValue,
        contentFormat: (existing?.type ?? data.get('type')) === 'text' && data.get('contentFormat') === 'markdown' ? 'markdown' : undefined,
        options: String(data.get('options') ?? '')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
        formula: String(data.get('formula') ?? ''),
        database: String(data.get('database') ?? ''),
        relation: String(data.get('relation') ?? ''),
        target: String(data.get('target') ?? ''),
        aggregate: String(data.get('aggregate') ?? 'count') as DbProperty['aggregate'],
      };
      if(p.type==='button'&&String(data.get('actionPage')??'')&&String(data.get('actionId')??''))p.action={page:String(data.get('actionPage')??''),id:String(data.get('actionId')??''),label:String(data.get('actionLabel')??'')};
      if (existing) Object.assign(existing, p);
      else db.properties.push(p);
    }).then(() => {
      if (!this.retry() && !this.error()) this.propertyId.set(null);
    });
  }
  protected removeProperty(): void {
    const id = this.propertyId();
    void this.change((db) => {
      if (db.properties.find((p) => p.id === id)?.type === 'title')
        throw Error('The title property is required');
      db.properties = db.properties.filter((p) => p.id !== id);
    });
    this.propertyId.set(null);
  }
  protected moveProperty(direction: number): void {
    const id = this.propertyId();
    void this.change((db) => {
      const i = db.properties.findIndex((p) => p.id === id),
        j = i + direction;
      if (i >= 0 && j >= 0 && j < db.properties.length)
        [db.properties[i], db.properties[j]] = [db.properties[j]!, db.properties[i]!];
    });
  }
  protected shiftMonth(amount: number): void {
    const d = new Date(this.month() + '-01T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + amount);
    this.month.set(d.toISOString().slice(0, 7));
  }
  protected drag(event: DragEvent, row: DbRow, from?: string): void {
    if (this.blocked()) {
      event.preventDefault();
      return;
    }
    event.dataTransfer?.setData(
      'application/x-mindspace-row',
      JSON.stringify({ path: this.path(), id: row.id, from }),
    );
  }
  protected drop(event: DragEvent, group: string): void {
    event.preventDefault();
    if (this.blocked()) return;
    const p = this.db()?.properties.find((p) => p.id === this.view()?.group);
    const multi = p?.type === 'multi-select' || p?.type === 'relation';
    if (!p || (!multi && !['status', 'select', 'text'].includes(p.type))) return;
    try {
      const payload = JSON.parse(event.dataTransfer?.getData('application/x-mindspace-row') ?? '');
      if (payload.path !== this.path()) return;
      // Relation group labels are titles; resolve the target title back to its row id.
      const targetDb = p.type === 'relation' ? this.relatedDb(p) : null;
      const targetId = targetDb && group ? targetDb.rows.find((r) => this.relatedTitle(targetDb, r) === group)?.id : undefined;
      if (p.type === 'relation' && group && !targetId) return;
      const labelOf = (value: unknown): string => {
        if (p.type !== 'relation') return String(value);
        const rel = targetDb?.rows.find((r) => r.id === value);
        return rel && targetDb ? this.relatedTitle(targetDb, rel) : String(value);
      };
      void this.change((db) => {
        const row = db.rows.find((r) => r.id === payload.id);
        if (!row) return;
        if (multi) {
          // Proposed multi-value drag (verify-live \u00a72, still needs one live-UI check):
          // remove the source value and add the target, preserving the row's other values.
          // Dropping on the no-value column therefore removes the source value.
          const current = Array.isArray(row.values[p.id]) ? (row.values[p.id] as unknown[]).map(String) : [];
          let next = typeof payload.from === 'string' && payload.from ? current.filter((v) => labelOf(v) !== payload.from) : [...current];
          const wanted = p.type === 'relation' ? targetId : group;
          if (wanted && !next.includes(wanted)) next = [...next, wanted];
          row.values[p.id] = next;
        } else {
          row.values[p.id] = group;
        }
        row.updated = new Date().toISOString();
      });
    } catch {
      /* ignore external drags */
    }
  }
  protected summary(p: DbProperty): string {
    const values = this.rows()
      .map((r) => this.cell(r, p.id).value)
      .filter((v) => typeof v === 'number') as number[];
    return values.length
      ? `Σ ${this.summaryText(values.reduce((a, b) => a + b, 0))}`
      : `${this.rows().filter((r) => this.display(r, p)).length} filled`;
  }
  protected exportCsv(): void {
    this.closeMenus();
    const db = this.db();
    if (!db) return;
    const blob = new Blob([csvExport(db, (r, p) => this.cell(r, p), this.rows())], {
      type: 'text/csv;charset=utf-8',
    });
    void exportFile(blob,db.name+'.csv').catch(e=>this.error.set((e as Error).message));
  }
  protected async importCsv(event: Event): Promise<void> {
    this.closeMenus();
    const input = event.target as HTMLInputElement,
      file = input.files?.[0];
    input.value = '';
    if (!file || this.readonly() || !this.vault.writable() || this.retry()) return;
    const path = this.loadedPath,
      workspace = this.loadedVault;
    try {
      if (file.size > 4_000_000) throw Error('CSV exceeds 4 MB');
      const rows = parseCsv(await file.text()),
        headers = rows.shift();
      await this.pendingSave;
      if (path !== this.loadedPath || workspace !== this.vault.name()) return;
      if (this.blocked()) throw Error('Resolve the pending save before importing CSV.');
      if (!headers?.length) throw Error('CSV is empty');
      validateCsvTable(headers, rows);
      await this.change((db) => {
        const mapping = headers.map((name) => {
          let p = db.properties.find((p) => p.name === name);
          if (!p) {
            p = { id: uid(), name, type: 'text' };
            db.properties.push(p);
          }
          return p;
        });
        for (const values of rows) {
          const row = newRow(db);
          mapping.forEach((p, i) => {
            if (!calculated(p)) row.values[p.id] = parseCell(p, values[i] ?? '');
          });
          db.rows.push(row);
        }
      });
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
  protected setMarked(id: string, on: boolean): void {
    const ids = on ? [...new Set([...this.marked(), id])] : this.marked().filter((item) => item !== id);
    this.marked.set(ids);
    this.markAnchor.set(id);
    this.copyStatus.set(ids.length + ' selected');
    this.savePageStateNow();
  }
  protected tableKeys(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input,textarea,select,[contenteditable="true"]')) return;
    if (event.key === 'Enter' && (this.markAnchor() || this.marked().length) && !target?.closest('button,a,[role="button"]')) {
      const id = this.rows().some((r) => r.id === this.markAnchor()) ? this.markAnchor() : this.marked().find((mid) => this.rows().some((r) => r.id === mid));
      if (id) { event.preventDefault(); this.openRow(id); }
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const next = moveRowSelection(this.rows().map((row) => row.id), this.marked(), this.markAnchor(), event.key, event.shiftKey);
    this.marked.set(next.ids);
    this.markAnchor.set(next.anchor);
    this.copyStatus.set(next.ids.length + ' selected');
    this.savePageStateNow();
    const focusedId = event.shiftKey ? (event.key === 'ArrowDown' ? next.ids.at(-1) : next.ids[0]) : next.ids[0];
    const rowIndex = this.rows().findIndex((r) => r.id === focusedId);
    const row = rowIndex >= 0 ? this.rows()[rowIndex] : undefined;
    if (row) {
      this.ensureTableRowVisible(rowIndex);
      const focusButton = (): boolean => {
        const label = 'Open record ' + this.title(row);
        const button = [...this.host.nativeElement.querySelectorAll<HTMLElement>('button[aria-label^="Open record "]')].find((b) => b.getAttribute('aria-label') === label);
        if (!button) return false;
        button.scrollIntoView({ block: 'nearest' });
        button.focus();
        return true;
      };
      if (!focusButton()) setTimeout(focusButton, 0);
    }
  }
  protected async copySelected(): Promise<void> {
    const visible = new Set(this.rows().map((row) => row.id));
    const chosen = this.gridEngine() === 'community' ? this.communityGrid()?.selectedIds() ?? [] : this.marked();
    const ids = chosen.filter((id) => visible.has(id));
    if (!ids.length) {
      this.copyStatus.set('Select a record first');
      return;
    }
    const props = this.properties();
    const text = selectionText(
      props.map((property) => property.name),
      ids.map((id) => {
        const row = this.rows().find((item) => item.id === id)!;
        return props.map((property) => this.display(row, property));
      }),
    );
    try {
      await navigator.clipboard.writeText(text);
      this.copyStatus.set('Copied ' + ids.length + ' records');
    } catch {
      this.copyStatus.set('Could not copy the selection.');
    }
  }
  @HostListener('keydown', ['$event']) protected keys(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      for (const menu of this.host.nativeElement.querySelectorAll<HTMLDetailsElement>(
        '.db-more[open],details[data-view-settings][open]',
      ))
        menu.open = false;
      this.closeRow();
      this.propertyId.set(null);
    }
    if (event.key !== 'Tab') return;
    const dialog = this.host.nativeElement.querySelector<HTMLElement>('[role="dialog"]');
    if (!dialog) return;
    const items = [
      ...dialog.querySelectorAll<HTMLElement>(
        'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)',
      ),
    ];
    const first = items[0],
      last = items.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
  @HostListener('document:mindspace-close-database', ['$event'])
  protected dismissFromBack(event: Event): void {
    if (!event.defaultPrevented && this.closeTransient()) event.preventDefault();
  }

  closeTransient(): boolean {
    if (this.selectedId() || this.propertyId() !== null) {
      this.selectedId.set('');
      this.propertyId.set(null);
      return true;
    }
    return false;
  }
}
