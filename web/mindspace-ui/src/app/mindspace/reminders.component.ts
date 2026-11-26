import { Component, HostListener, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from './auth.service';
import { VaultService } from './vault.service';
import { RemindersService } from './reminders.service';
import { localInput, type ReminderView } from './lib/reminders';
import { parseFrontmatter } from './lib/frontmatter';
import { parseDatabase, isDatabasePath } from './lib/database';

@Component({
  selector: 'app-reminders',
  imports: [FormsModule],
  template: `
    @if (auth.account() && vault.kind() === 'server') {
      <button
        type="button"
        class="reminder-launch"
        [attr.aria-expanded]="opened()"
        (click)="opened.set(!opened()); refresh()"
      >
        {{ path() ? 'Remind me' : 'Reminders' }}
        @if (!path() && service.due().length) {
          ({{ service.due().length }})
        }
      </button>
      @if (opened()) {
        <section class="reminder-panel" aria-label="Reminders">
          <header>
            <strong>{{ path() ? 'Page reminders' : 'Reminder inbox' }}</strong><button
              type="button"
              (click)="opened.set(false)"
              aria-label="Close reminders"
            >
              ×
            </button>
          </header>
          @if (service.error()) {
            <p role="alert">{{ service.error() }}</p>
          }
          <button type="button" (click)="service.enable()">Enable device notifications</button>
          <small>{{ service.delivery() }}</small>
          @for (item of items(); track item.reminder.id) {
            <article>
              <button type="button" (click)="service.open(item)">{{ item.reminder.title }}</button>
              <small>{{ item.reminder.repeat }} · {{ item.reminder.timeZone }}</small>
              @if (item.warning) {
                <small role="alert">{{ item.warning }}</small>
              }
              @if (item.occurrences[0]; as at) {
                <small>{{ format(at) }} {{ due(at) ? '— Due' : '' }}</small>
              }
              @if (item.reminder.property) {
                <small>Date property: {{ item.reminder.property }}</small>
              }
              @if (due(item.occurrences[0])) {
                <button type="button" (click)="service.dismiss(item)">Mark read</button>
              }
              @if (path()) {
                <button type="button" (click)="edit(item)">Edit</button>
              }
              <button type="button" (click)="service.setEnabled(item, item.reminder.enabled === false)">{{ item.reminder.enabled === false ? 'Resume reminder' : 'Pause reminder' }}</button>
              @if (item.reminder.enabled === false) { <small>Paused</small> }
              <button type="button" (click)="service.remove(item)">Delete</button>
            </article>
          } @empty {
            <p>No reminders yet.</p>
          }
          <details data-testid="reminder-history" (toggle)="loadRuns($event)">
            <summary>Reminder history</summary>
            @for (run of service.runs(); track run.occurrence + run.outcome) {
              <p>{{ run.outcome }} {{ run.occurrence }}</p>
            } @empty {
              <p>No reminder runs yet.</p>
            }
          </details>
          @if (path()) {
            <form (ngSubmit)="save()">
              <label
                >Reminder<input
                  name="title"
                  [(ngModel)]="title"
                  required
                  maxlength="200"
                  placeholder="What should you remember?"
              /></label>
              <label
                >Date source<select name="property" [(ngModel)]="property">
                  <option value="">Choose date and time</option>
                  @for (p of properties(); track p.id) {
                    <option [value]="p.id">{{ p.name }}</option>
                  }
                </select></label
              >
              <label
                >{{ property ? 'Start date / local time (date follows property)' : 'Date and time'
                }}<input type="datetime-local" name="date" [(ngModel)]="date" required
              /></label>
              <label
                >Time zone<input name="zone" [(ngModel)]="zone" required placeholder="Asia/Kolkata"
              /></label>
              <label
                >Notify<select name="offset" [(ngModel)]="offset">
                  <option [ngValue]="0">At the time</option>
                  <option [ngValue]="10">10 minutes before</option>
                  <option [ngValue]="60">1 hour before</option>
                  <option [ngValue]="1440">1 day before</option>
                  <option [ngValue]="10080">1 week before</option>
                </select></label
              >
              <label
                >Repeat<select name="repeat" [(ngModel)]="repeat">
                  @for (r of repeats; track r) {
                    <option [value]="r">{{ r === 'none' ? 'One time' : r }}</option>
                  }
                </select></label
              >
              @if (error()) {
                <p role="alert">{{ error() }}</p>
              }
              <button type="submit" [disabled]="saving()">
                {{ editing ? 'Update reminder' : 'Add reminder' }}
              </button>
              @if (editing) {
                <button type="button" (click)="reset()">Cancel edit</button>
              }
            </form>
          }
          <small
            >Web notifications require Mindspace to stay open. Android schedules the next 64
            notifications across vaults; reopen regularly to refresh dates and recurring
            schedules.</small
          >
        </section>
      }
    }
  `,
  styles: [
    `
      :host {
        display: block;
        position: relative;
      }
      button,
      input,
      select {
        font: inherit;
      }
      button {
        cursor: pointer;
        min-height: 34px;
        border: 1px solid var(--line);
        border-radius: 5px;
        background: var(--panel);
        color: var(--ink);
        padding: 6px 10px;
      }
      .reminder-launch {
        color: var(--muted);
        background: transparent;
        border: 0;
      }
      .reminder-panel {
        position: fixed;
        inset: 10% 8% auto auto;
        z-index: 2000;
        background: var(--panel);
        color: var(--ink);
        border: 1px solid var(--line);
        border-radius: 12px;
        padding: 16px;
        width: min(420px, 90vw);
        max-height: 80dvh;
        overflow: auto;
        box-shadow: 0 10px 40px #0006;
      }
      header {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      form,
      label,
      article {
        display: grid;
        gap: 6px;
      }
      form {
        gap: 12px;
        margin-top: 16px;
      }
      article {
        border-bottom: 1px solid var(--line);
        padding: 12px 0;
      }
      small {
        display: block;
        opacity: 0.8;
        margin: 6px 0;
      }
      input,
      select {
        box-sizing: border-box;
        min-width: 0;
        width: 100%;
        padding: 8px;
        color: inherit;
        background: var(--panel);
        border: 1px solid var(--line);
        border-radius: 5px;
      }
      @media (max-width: 767px) {
        .reminder-launch {
          font-size: 12px;
          padding: 4px;
        }
        .reminder-panel {
          inset: auto 3vw 3dvh;
          width: 94vw;
          box-sizing: border-box;
          max-height: 85dvh;
        }
      }
    `,
  ],
})
export class RemindersComponent {
  readonly path = input('');
  readonly rowId = input<string | null>(null);
  protected readonly auth = inject(AuthService);
  protected readonly vault = inject(VaultService);
  protected readonly service = inject(RemindersService);
  protected readonly opened = signal(false);
  protected readonly error = signal('');
  protected readonly saving = signal(false);
  protected readonly repeats = ['none', 'daily', 'weekly', 'monthly', 'yearly'];
  constructor() {
    effect(() => {
      this.path();
      this.rowId();
      this.reset();
      this.opened.set(false);
    });
  }
  protected async loadRuns(event: Event): Promise<void> {
    if (!(event.target as HTMLDetailsElement).open) return;
    try { await this.service.loadRuns(); } catch (e) { this.error.set((e as Error).message); }
  }
  protected readonly items = computed(() =>
    this.service
      .items()
      .filter(
        (i) =>
          !this.path() ||
          (i.vault === this.vault.name() &&
            i.reminder.path === this.path() &&
            (i.reminder.rowId ?? null) === this.rowId()),
      ),
  );
  protected readonly properties = computed(() => {
    const text = this.vault.text(this.path());
    if (isDatabasePath(this.path())) {
      try {
        return this.rowId()
          ? parseDatabase(text)
              .properties.filter((p) => p.type === 'date')
              .map((p) => ({ id: p.id, name: p.name }))
          : [];
      } catch {
        return [];
      }
    }
    return Object.entries(parseFrontmatter(text).data)
      .filter(([, v]) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v))
      .map(([key]) => ({ id: key, name: key }));
  });
  protected title = '';
  protected date = localInput(new Date(Date.now() + 3600000));
  protected zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  protected repeat = 'none';
  protected property = '';
  protected offset = 0;
  protected editing = '';
  private revision?: number;
  @HostListener('document:keydown.escape') protected close(): void {
    this.opened.set(false);
  }
  protected format(at: string): string {
    return new Date(at).toLocaleString();
  }
  protected due(at?: string): boolean {
    return !!at && Date.parse(at) <= this.service.clock();
  }
  protected refresh(): void {
    if (this.opened()) void this.service.refresh();
  }
  protected edit(item: ReminderView): void {
    const r = item.reminder;
    this.editing = r.id;
    this.revision = r.revision;
    this.title = r.title;
    this.date = r.localDateTime;
    this.zone = r.timeZone;
    this.repeat = r.repeat;
    this.property = r.property ?? '';
    this.offset = r.offsetMinutes;
  }
  protected reset(): void {
    this.editing = '';
    this.revision = undefined;
    this.title = '';
    this.error.set('');
  }
  protected async save(): Promise<void> {
    this.saving.set(true);
    this.error.set('');
    const target = { vault: this.vault.name(), path: this.path(), rowId: this.rowId() };
    try {
      await this.vault.flushEditors(target.path);
      if (
        this.vault.name() !== target.vault ||
        this.path() !== target.path ||
        this.rowId() !== target.rowId
      )
        throw Error('The page changed. Set the reminder again on the page you want.');
      if (this.vault.saveState() === 'error' || this.vault.conflict())
        throw Error('Save the page and resolve conflicts before setting a reminder.');
      if (this.rowId() && !this.property) throw Error('Choose a database date property.');
      await this.service.save(
        {
          path: this.path(),
          title: this.title,
          localDateTime: this.date,
          timeZone: this.zone,
          repeat: this.repeat,
          property: this.property || null,
          rowId: this.rowId(),
          offsetMinutes: this.offset,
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
