import {
  AfterViewInit,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import type { DbProperty, DbResolvedFormat, DbTableLayout } from './lib/database';
import type { FormulaValue } from './lib/formula';
import { calculated } from './lib/database';
import { formatFormula } from './lib/formula';
/** Community adapter: the database schema/evaluator remains authoritative. */
@Component({
  selector: 'app-ag-database-grid',
  template: `<div #grid class="community-grid" data-testid="community-grid"></div>`,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .community-grid {
      height: 560px;
      width: 100%;
      min-width: 0;
    }
  `,
})
export class AgDatabaseGridComponent implements AfterViewInit {
  readonly properties = input.required<DbProperty[]>();
  readonly rows = input.required<{ id: string; values: Record<string, FormulaValue> }[]>();
  readonly layout = input<DbTableLayout>({});
  readonly cellFormats = input<Record<string, Record<string, DbResolvedFormat>>>({});
  readonly rowFormats = input<Record<string, DbResolvedFormat>>({});
  readonly readonly = input(false);
  readonly cellChange = output<{ row: string; property: string; value: string }>();
  readonly layoutChange = output<Partial<DbTableLayout>>();
  readonly rowOpen = output<string>();
  readonly selectionChange = output<string[]>();
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('grid');
  private api?: import('ag-grid-community').GridApi;
  private module?: typeof import('ag-grid-community');
  private generation = 0;
  private destroyed = false;
  private restoring = false;
  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.generation++;
      this.api?.destroy();
    });
    effect(() => {
      this.properties();
      this.rows();
      this.layout();
      this.cellFormats();
      this.rowFormats();
      this.readonly();
      untracked(() => {
        if (this.module) this.render();
      });
    });
  }
  async ngAfterViewInit() {
    this.module = await import('ag-grid-community');
    if (this.destroyed) return;
    this.module.ModuleRegistry.registerModules([this.module.AllCommunityModule]);
    this.render();
  }
  private render() {
    if (!this.module || this.destroyed) return;
    const previous = this.api?.getState();
    this.restoring = true;
    this.api?.destroy();
    const generation = ++this.generation,
      m = this.module,
      l = this.layout(),
      cellFormats = this.cellFormats(),
      rowFormats = this.rowFormats();
    this.api = m.createGrid(this.host().nativeElement, {
      onSelectionChanged: e => { if (!this.restoring && generation === this.generation) this.selectionChange.emit(this.visibleSelection(e.api)); },
      onFilterChanged: e => { if (!this.restoring && generation === this.generation) this.selectionChange.emit(this.visibleSelection(e.api)); },
      theme: m.themeQuartz.withParams({
        fontFamily: 'inherit',
        fontSize: 14,
        accentColor: '#2383e2',
        backgroundColor:
          document.documentElement.dataset['theme'] === 'dark' ? '#191919' : '#ffffff',
        foregroundColor:
          document.documentElement.dataset['theme'] === 'dark' ? '#ededed' : '#37352f',
      }),
      rowData: this.rows(),
      getRowId: (p) => p.data.id,
      rowSelection: { mode: 'multiRow', checkboxes: true, headerCheckbox: false, enableClickSelection: false },
      selectionColumnDef: { width: 48, minWidth: 48, maxWidth: 48, pinned: 'left' },
      defaultColDef: {
        sortable: true,
        filter: true,
        resizable: true,
        wrapHeaderText: true,
        autoHeaderHeight: true,
        wrapText: l.wrap !== false,
        autoHeight: l.wrap !== false,
        minWidth: 100,
        maxWidth: 600,
      },
      columnDefs: [
        {
          colId: '_open',
          headerName: '',
          width: 60,
          minWidth: 60,
          maxWidth: 60,
          pinned: 'left',
          sortable: false,
          filter: false,
          cellRenderer: (p: { data: { id: string } }) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = '↗';
            button.ariaLabel = 'Open record';
            button.style.minHeight = '36px';
            button.onclick = () => this.rowOpen.emit(p.data.id);
            return button;
          },
        },
        ...this.properties().map((p) => ({
          colId: p.id,
          headerName: p.name,
          width: l.widths?.[p.id] ?? (p.type === 'title' ? 260 : 180),
          pinned: l.pinned?.includes(p.id) ? ('left' as const) : undefined,
          valueGetter: (ctx: import('ag-grid-community').ValueGetterParams) =>
            ctx.data?.values[p.id],
          valueFormatter: (ctx: import('ag-grid-community').ValueFormatterParams) =>
            formatFormula(ctx.value ?? null),
          cellStyle: (params: { data?: { id: string } }) => {
            const f = params.data?.id
              ? (cellFormats[params.data.id]?.[p.id] ?? rowFormats[params.data.id])
              : undefined;
            return f
              ? {
                  backgroundColor: `var(--tag-${f.tone})`,
                  ...(f.bold ? { fontWeight: 700 } : {}),
                }
              : null;
          },
          editable:
            !this.readonly() &&
            !calculated(p) &&
            !['relation', 'multi-select', 'document', 'button'].includes(p.type),
          cellEditor:
            p.type === 'select' || p.type === 'status' ? 'agSelectCellEditor' : 'agTextCellEditor',
          cellEditorParams: { values: ['', ...(p.options ?? [])] },
          valueSetter: (ctx: import('ag-grid-community').ValueSetterParams) => {
            this.cellChange.emit({
              row: ctx.data.id,
              property: p.id,
              value: String(ctx.newValue ?? ''),
            });
            return false;
          },
        })),
      ],
      getRowStyle: (params: { data?: { id: string } }) => {
        const f = params.data?.id ? rowFormats[params.data.id] : undefined;
        return f ? { backgroundColor: `var(--tag-${f.tone})` } : undefined;
      },
      rowHeight: l.density === 'compact' ? 32 : l.density === 'tall' ? 64 : 44,
      getRowHeight: (p) => (p.data ? l.rowHeights?.[p.data.id] : undefined),
      animateRows: false,
      suppressColumnMoveAnimation: true,
      initialState: previous
        ? { ...previous, columnSizing: undefined, columnPinning: undefined, columnOrder: undefined }
        : undefined,
      onColumnResized: (e) => {
        if (
          !e.finished ||
          this.restoring ||
          generation !== this.generation ||
          e.source === 'gridInitializing'
        )
          return;
        this.layoutChange.emit({
          widths: Object.fromEntries(
            e.api
              .getColumns()!
              .filter((c) => this.dataColumn(c.getColId()))
              .map((c) => [c.getColId(), c.getActualWidth()]),
          ),
        });
      },
      onColumnMoved: (e) => {
        if (!e.finished || this.restoring) return;
        this.layoutChange.emit({
          order: e.api
            .getAllGridColumns()
            .map((c) => c.getColId())
            .filter((id) => this.dataColumn(id)),
        });
      },
      onColumnPinned: (e) => {
        if (this.restoring) return;
        this.layoutChange.emit({
          pinned: e.api
            .getAllGridColumns()
            .filter((c) => c.isPinned() && this.dataColumn(c.getColId()))
            .map((c) => c.getColId()),
        });
      },
    });
    this.restoring = false;
  }
  selectedIds(): string[] {
    return this.api ? this.visibleSelection(this.api) : [];
  }
  private visibleSelection(api: import('ag-grid-community').GridApi): string[] {
    const ids: string[] = [];
    api.forEachNodeAfterFilterAndSort(node => { if (node.isSelected() && node.data?.id) ids.push(node.data.id); });
    return ids;
  }
  private dataColumn(id: string): boolean {
    return id !== '_open' && !id.startsWith('ag-');
  }
}
