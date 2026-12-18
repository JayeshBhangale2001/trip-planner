import { Component, HostListener, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from './auth.service';
import { VaultService } from './vault.service';
import { AutomationsService } from './automations.service';
import { localInput } from './lib/reminders';
import {
  AUTOMATION_REPEATS,
  actionValueJsonFor,
  automationActionLabel,
  automationTriggerLabel,
  displayActionValue,
  isAutomationWritableType,
  missedPolicyLabel,
  repeatLabel,
  type AutomationRun,
  type AutomationView,
} from './lib/automations';
import { parseDatabase, isDatabasePath, type DbProperty } from './lib/database';

@Component({
  selector: 'app-automations',
  imports: [FormsModule],
  template: `
    @if (auth.account() && vault.kind() === 'server') {
      <button
        type="button"
        class="automation-launch"
        [attr.aria-expanded]="opened()"
        (click)="opened.set(!opened()); refresh()"
      >
        {{ path() ? 'Automate' : 'Automations' }}
      </button>
      @if (opened()) {
        <section class="automation-panel" aria-label="Automations">
          <header>
            <strong>{{ path() ? 'Page automations' : 'Automations' }}</strong><button
              type="button"
              (click)="opened.set(false)"
              aria-label="Close automations"
            >
              ×
            </button>
          </header>
          @if (service.error()) {
            <p role="alert">{{ service.error() }}</p>
          }
          <p class="hint">
            Automations run durable checks when you press Run due now, and are managed here and over MCP.
            They only set one record property inside this vault; they never send messages or external effects.
            Paused rules do nothing.
          </p>
          <button type="button" (click)="runDue()">Run due now</button>
          @if (runNote()) {
            <small>{{ runNote() }}</small>
          }
          @for (item of items(); track item.rule.id) {
            <article>
              <strong>{{ item.rule.name }}</strong>
              <small>{{ automationTriggerLabel(item.rule) }}</small>
              <small>{{ automationActionLabel(item.rule) }}</small>
              @if (item.warning) {
                <small role="alert">{{ item.warning }}</small>
              }
              @if (item.rule.triggerKind === 'schedule') {
                <small>Missed runs: {{ missedLabel(item.rule.missedPolicy) }}</small>
                @if (item.nextOccurrences[0]; as at) {
                  <small>Next run: {{ format(at) }}</small>
                } @else {
                  <small>No upcoming run</small>
                }
              }
              @if (!item.rule.enabled) {
                <small>Paused</small>
              }
              <button type="button" (click)="edit(item)">{{ 'Edit' }}</button>
              <button type="button" (click)="service.setEnabled(item, !item.rule.enabled)">{{ item.rule.enabled ? 'Pause automation' : 'Resume automation' }}</button>
              <button type="button" (click)="service.remove(item)">Delete</button>
            </article>
          } @empty {
            <p>No automations yet.</p>
          }
          <details data-testid="automation-history" (toggle)="loadRuns($event)">
            <summary>Automation history</summary>
            @for (run of service.runs(); track run.id) {
              <p>
                {{ run.status }} · {{ run.occurrence }} · {{ runAttempts(run) }}
                @if (run.lastError) { <small role="alert">{{ run.lastError }}</small> }
                @if (run.nextRetryAt) { <small>Next retry {{ format(run.nextRetryAt) }}</small> }
                @if (canRetry(run)) { <button type="button" (click)="service.retryRun(run)">Retry run</button> }
                @if (canCancel(run)) { <button type="button" (click)="service.cancelRun(run)">Cancel run</button> }
              </p>
            } @empty {
              <p>No automation runs yet.</p>
            }
          </details>
          <form (ngSubmit)="save()">
            <label>Name<input name="name" [(ngModel)]="name" required maxlength="120" placeholder="Daily reset" /></label>
            <label>Trigger<select name="triggerKind" [(ngModel)]="triggerKind">
              <option value="schedule">On a schedule</option>
              <option value="record-change">When a page/database changes</option>
            </select></label>
            <label>Scope page or database<input name="scope" [(ngModel)]="scope" required placeholder="Plan.md" /></label>
            @if (triggerKind === 'schedule') {
              <label>Date and time<input type="datetime-local" name="date" [(ngModel)]="date" required /></label>
              <label>Time zone<input name="zone" [(ngModel)]="zone" required placeholder="Asia/Kolkata" /></label>
              <label>Repeat<select name="repeat" [(ngModel)]="repeat">
                @for (r of repeats; track r) { <option [value]="r">{{ repeatText(r) }}</option> }
              </select></label>
              <label>Offset minutes (positive is earlier)<input type="number" name="offset" [(ngModel)]="offset" required /></label>
              <label>Missed runs<select name="missedPolicy" [(ngModel)]="missedPolicy">
                <option value="latest">{{ missedText('latest') }}</option>
                <option value="skip">{{ missedText('skip') }}</option>
                <option value="all">{{ missedText('all') }}</option>
              </select></label>
            }
            <label>Target database<input name="actionPath" [(ngModel)]="actionPath" required placeholder="Places.database.json" /></label>
            <label>Record<select name="rowId" [(ngModel)]="rowId" required>
              <option value="" disabled>Choose a record</option>
              @for (row of targetRows(); track row.id) { <option [value]="row.id">{{ row.label }}</option> }
            </select></label>
            <label>Property<select name="propertyId" [(ngModel)]="propertyId" required>
              <option value="" disabled>Choose a property</option>
              @for (p of targetProperties(); track p.id) { <option [value]="p.id">{{ p.name }} ({{ p.type }})</option> }
            </select></label>
            <label>Value<input name="value" [(ngModel)]="value" required [placeholder]="valuePlaceholder()" /></label>
            @if (selectedProperty()?.type === 'select' && selectedProperty()?.options?.length) {
              <small>Options: {{ selectedProperty()!.options!.join(', ') }}</small>
            }
            <p class="hint">The change runs through the same transactional command service as manual edits, with deduplication and bounded retries. Editing the trigger starts the cursor from now, so a new rule never fires for the past.</p>
            @if (error()) { <p role="alert">{{ error() }}</p> }
            <button type="submit" [disabled]="saving()">{{ editing ? 'Update automation' : 'Add automation' }}</button>
            @if (editing) { <button type="button" (click)="reset()">Cancel edit</button> }
          </form>
        </section>
      }
    }
  `,
  styles: [
    `
      :host { display: block; position: relative; }
      button, input, select { font: inherit; }
      button { cursor: pointer; min-height: 34px; border: 1px solid var(--line); border-radius: 5px; background: var(--panel); color: var(--ink); padding: 6px 10px; }
      .automation-launch { color: var(--muted); background: transparent; border: 0; }
      .automation-panel { position: fixed; inset: 10% 8% auto auto; z-index: 2000; background: var(--panel); color: var(--ink); border: 1px solid var(--line); border-radius: 12px; padding: 16px; width: min(440px, 90vw); max-height: 80dvh; overflow: auto; box-shadow: 0 10px 40px #0006; }
      header { display: flex; justify-content: space-between; align-items: center; }
      form, label, article { display: grid; gap: 6px; }
      form { gap: 12px; margin-top: 16px; }
      article { border-bottom: 1px solid var(--line); padding: 12px 0; }
      small { display: block; opacity: 0.8; margin: 6px 0; }
      .hint { opacity: 0.75; }
      input, select { box-sizing: border-box; min-width: 0; width: 100%; padding: 8px; color: inherit; background: var(--panel); border: 1px solid var(--line); border-radius: 5px; }
      @media (max-width: 767px) {
        .automation-launch { font-size: 12px; padding: 4px; }
        .automation-panel { inset: auto 3vw 3dvh; width: 94vw; box-sizing: border-box; max-height: 85dvh; }
      }
    `,
  ],
})
export class AutomationsComponent {
  readonly path = input('');
  protected readonly auth = inject(AuthService);
  protected readonly vault = inject(VaultService);
  protected readonly service = inject(AutomationsService);
  protected readonly opened = signal(false);
  protected readonly error = signal('');
  protected readonly saving = signal(false);
  protected readonly runNote = signal('');
  protected readonly repeats = AUTOMATION_REPEATS;
  protected readonly automationTriggerLabel = automationTriggerLabel;
  protected readonly automationActionLabel = automationActionLabel;

  constructor() {
    effect(() => {
      this.path();
      this.reset();
      this.opened.set(false);
    });
  }

  protected readonly items = computed(() =>
    this.service.items().filter((i) => !this.path() || i.rule.path === this.path() || i.rule.actionPath === this.path()),
  );

  protected name = '';
  protected triggerKind: 'schedule' | 'record-change' = 'schedule';
  protected scope = '';
  protected date = localInput(new Date(Date.now() + 3600000));
  protected zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  protected repeat: string = 'daily';
  protected offset = 0;
  protected missedPolicy: 'latest' | 'skip' | 'all' = 'latest';
  protected actionPath = '';
  protected rowId = '';
  protected propertyId = '';
  protected value = '';
  protected editing = '';
  private revision?: number;

  @HostListener('document:keydown.escape') protected close(): void { this.opened.set(false); }

  protected format(at: string): string { return new Date(at).toLocaleString(); }
  protected repeatText(r: string): string { return repeatLabel(r); }
  protected missedText(p: string): string { return missedPolicyLabel(p); }
  protected missedLabel(p: string): string { return missedPolicyLabel(p); }
  protected runAttempts(run: AutomationRun): string { return `${run.attempts} attempt${run.attempts === 1 ? '' : 's'}`; }
  protected canRetry(run: AutomationRun): boolean { return run.status === 'failed' || run.status === 'cancelled'; }
  protected canCancel(run: AutomationRun): boolean { return run.status === 'pending' || run.status === 'failed'; }
  protected refresh(): void { if (this.opened()) void this.service.refresh(); }

  protected async loadRuns(event: Event): Promise<void> {
    if (!(event.target as HTMLDetailsElement).open) return;
    try { await this.service.loadRuns(); } catch (e) { this.error.set((e as Error).message); }
  }

  protected async runDue(): Promise<void> {
    this.runNote.set('');
    try {
      const runs = await this.service.runDue();
      const done = runs.filter((r) => r.status === 'succeeded').length;
      const failed = runs.filter((r) => r.status === 'failed').length;
      this.runNote.set(runs.length ? `Checked due automations: ${done} succeeded, ${failed} failed.` : 'No automations were due.');
    } catch (e) { this.error.set((e as Error).message); }
  }

  // Plain methods, not computed(): actionPath/propertyId are plain ngModel fields, so a computed
  // would not re-run when the typed target path changes. Template change detection re-reads these.
  protected targetDatabase() {
    const target = this.actionPath;
    if (!target || !isDatabasePath(target)) return null;
    try { return parseDatabase(this.vault.text(target)); } catch { return null; }
  }

  protected targetRows() {
    const db = this.targetDatabase();
    if (!db) return [];
    return db.rows.map((r) => {
      const title = r.values['title'] ?? r.values[db.properties[0]?.id ?? ''];
      return { id: r.id, label: typeof title === 'string' && title ? title : r.id };
    });
  }

  protected targetProperties(): DbProperty[] {
    const db = this.targetDatabase();
    if (!db) return [];
    return db.properties.filter((p) => isAutomationWritableType(p.type));
  }

  protected selectedProperty(): DbProperty | null {
    return this.targetProperties().find((p) => p.id === this.propertyId) ?? null;
  }

  protected valuePlaceholder(): string {
    const type = this.selectedProperty()?.type;
    if (type === 'number') return '99';
    if (type === 'checkbox') return 'true or false';
    if (type === 'date') return '2026-12-23';
    if (type === 'select') return this.selectedProperty()?.options?.join(' / ') || 'Choose a value';
    return 'Value to set';
  }

  protected edit(item: AutomationView): void {
    const r = item.rule;
    this.editing = r.id;
    this.revision = r.revision;
    this.name = r.name;
    this.triggerKind = r.triggerKind === 'record-change' ? 'record-change' : 'schedule';
    this.scope = r.path;
    this.date = r.localDateTime;
    this.zone = r.timeZone;
    this.repeat = r.repeat;
    this.offset = r.offsetMinutes;
    this.missedPolicy = r.missedPolicy === 'skip' || r.missedPolicy === 'all' ? r.missedPolicy : 'latest';
    this.actionPath = r.actionPath;
    this.rowId = r.actionRowId;
    this.propertyId = r.actionPropertyId;
    this.value = displayActionValue(r.actionValueJson);
  }

  protected reset(): void {
    this.editing = '';
    this.revision = undefined;
    this.name = '';
    this.triggerKind = 'schedule';
    this.scope = this.path();
    this.actionPath = this.path() && isDatabasePath(this.path()) ? this.path() : '';
    this.rowId = '';
    this.propertyId = '';
    this.value = '';
    this.error.set('');
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    this.error.set('');
    try {
      const scopedPath = this.path();
      if (scopedPath) {
        await this.vault.flushEditors(scopedPath);
        if (this.vault.saveState() === 'error') throw Error('Save the page and resolve conflicts before setting an automation.');
      }
      if (!this.name.trim()) throw Error('Give the automation a name.');
      if (!this.scope.trim()) throw Error('Choose the scope page or database.');
      if (!this.actionPath.trim()) throw Error('Choose the target database.');
      if (!this.rowId) throw Error('Choose a record on the target database.');
      const property = this.selectedProperty();
      if (!property) throw Error('Choose a writable property on the target record. Calculated, relation, file, rich and button properties cannot be automated.');
      const parsed = actionValueJsonFor(this.value, property.type, property.options ?? []);
      if (!parsed.ok) throw Error(parsed.error);
      await this.service.save(
        {
          name: this.name.trim(),
          triggerKind: this.triggerKind,
          path: this.scope.trim(),
          localDateTime: this.triggerKind === 'schedule' ? this.date : '1970-01-01T00:00',
          timeZone: this.triggerKind === 'schedule' ? this.zone : 'UTC',
          repeat: this.triggerKind === 'schedule' ? this.repeat : 'none',
          offsetMinutes: this.triggerKind === 'schedule' ? Number(this.offset) || 0 : 0,
          missedPolicy: this.triggerKind === 'schedule' ? this.missedPolicy : 'latest',
          actionKind: 'set-property',
          actionPath: this.actionPath.trim(),
          actionRowId: this.rowId,
          actionPropertyId: this.propertyId,
          actionValueJson: parsed.json,
        },
        this.editing || undefined,
        this.revision,
      );
      this.reset();
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.saving.set(false);
    }
  }
}
