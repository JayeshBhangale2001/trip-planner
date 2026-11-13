import { Component, OnDestroy, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { ApiService } from '../core/api.service';
import { LiveService } from '../core/live.service';
import { Day, Quote, RouteOption, STATUSES, Stop, TripDetail, TripLink, inr, when } from '../core/models';

interface LinkGroup {
  title: string;
  links: TripLink[];
}

@Component({
  selector: 'app-trip-detail',
  imports: [FormsModule],
  templateUrl: './trip-detail.component.html'
})
export class TripDetailComponent implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly live = inject(LiveService);
  protected readonly trip = signal<TripDetail | null>(null);
  protected readonly tab = signal('overview');
  protected readonly toast = signal('');
  protected readonly error = signal('');
  protected readonly statuses = STATUSES;
  protected readonly inr = inr;
  protected readonly when = when;
  protected noteTitle = '';
  protected noteBody = '';

  constructor() {
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    void this.open(id);
  }

  ngOnDestroy(): void {
    void this.live.stop();
  }

  protected async saveTrip(body: Record<string, unknown>): Promise<void> {
    const trip = this.trip();
    if (!trip) return;
    await this.run(() => this.api.patchTrip(trip.id, trip.version, body));
  }

  protected async saveDay(day: Day, title: string): Promise<void> {
    const trip = this.trip();
    if (!trip || title === day.title) return;
    await this.run(() => this.api.saveDay(trip.id, trip.version, { dayNumber: day.dayNumber, title }));
  }

  protected async saveDayNotes(day: Day, notes: string): Promise<void> {
    const trip = this.trip();
    if (!trip || notes === (day.notes ?? '')) return;
    await this.run(() => this.api.saveDay(trip.id, trip.version, { dayNumber: day.dayNumber, notes }));
  }

  protected async saveStop(stop: Stop, body: Record<string, unknown>): Promise<void> {
    await this.run(() => this.api.patchStop(stop.id, body));
  }

  protected async addStop(day: Day, name: string): Promise<void> {
    const trimmed = name.trim();
    if (!trimmed) return;
    await this.run(() => this.api.addStop(day.id, trimmed));
  }

  protected async removeStop(stop: Stop): Promise<void> {
    if (!confirm(`Remove “${stop.name}”?`)) return;
    await this.run(() => this.api.deleteStop(stop.id));
  }

  protected async moveStop(day: Day, stop: Stop, delta: number): Promise<void> {
    const ordered = [...day.stops].sort((a, b) => a.seq - b.seq);
    const index = ordered.findIndex(item => item.id === stop.id);
    const next = index + delta;
    if (index < 0 || next < 0 || next >= ordered.length) return;
    const [moved] = ordered.splice(index, 1);
    ordered.splice(next, 0, moved);
    await this.run(() => this.api.reorderStops(day.id, ordered.map(item => item.id)));
  }

  protected async removePlace(id: string, name: string): Promise<void> {
    if (!confirm(`Remove “${name}”?`)) return;
    await this.run(() => this.api.deletePlace(id));
  }

  protected async removeNote(id: string, title: string): Promise<void> {
    if (!confirm(`Remove “${title}”?`)) return;
    await this.run(() => this.api.deleteNote(id));
  }

  protected async addNote(): Promise<void> {
    const trip = this.trip();
    if (!trip || !this.noteBody.trim()) return;
    const title = this.noteTitle.trim() || 'Note';
    const body = this.noteBody.trim();
    this.noteTitle = '';
    this.noteBody = '';
    await this.run(() => this.api.addNote(trip.id, { title, bodyMd: body, kind: 'research' }));
  }

  protected async saveNote(noteId: string, bodyMd: string): Promise<void> {
    const trip = this.trip();
    if (!trip) return;
    await this.run(() => this.api.patchNote(trip.id, noteId, bodyMd));
  }

  protected async rebuild(route: RouteOption): Promise<void> {
    const trip = this.trip();
    if (!trip) return;
    await this.run(() => this.api.rebuildMaps(trip.id, route.id));
  }

  protected async accept(id: string): Promise<void> {
    await this.run(() => this.api.accept(id));
  }

  protected async reject(id: string): Promise<void> {
    await this.run(() => this.api.reject(id));
  }

  protected links(kind: string, entityId?: string): TripLink[] {
    return (this.trip()?.links ?? []).filter(link => link.kind === kind && (entityId ? link.entityId === entityId : true));
  }

  protected linkGroups(entityId: string): LinkGroup[] {
    const links = (this.trip()?.links ?? []).filter(link => link.entityId === entityId);
    const buckets = [
      { title: 'Map & photos', kinds: ['map', 'photo', 'photos'] },
      { title: 'Images', kinds: ['image', 'images'] },
      { title: 'History', kinds: ['history'] },
      { title: 'Flights', kinds: ['flight', 'flights', 'booking'] }
    ];
    const used = new Set<string>();
    const groups = buckets.map(bucket => {
      const matched = links.filter(link => bucket.kinds.includes(link.kind));
      matched.forEach(link => used.add(link.id));
      return { title: bucket.title, links: matched };
    }).filter(group => group.links.length > 0);
    const other = links.filter(link => !used.has(link.id));
    if (other.length) {
      groups.push({ title: 'Other', links: other });
    }
    return groups;
  }

  protected md(text: string | null | undefined): string {
    const escaped = (text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
    return escaped.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  }

  protected owned(fields: string[] | undefined, field: string): boolean {
    return !!fields?.includes(field);
  }

  protected quotes(): Quote[] {
    return [...(this.trip()?.quotes ?? [])].sort((a, b) => (a.pricePerPerson ?? 9e12) - (b.pricePerPerson ?? 9e12));
  }

  private async open(id: string): Promise<void> {
    await this.load(id);
    try {
      await this.live.watch(id, (actor, summary) => {
        this.toast.set(`${actor}: ${summary}`);
        void this.load(id);
      });
    } catch {
      this.toast.set('Live updates are unavailable. The page still saves.');
    }
  }

  private async load(id: string): Promise<void> {
    try {
      this.trip.set(await this.api.trip(id));
      this.error.set('');
    } catch (err) {
      this.error.set(this.api.message(err));
    }
  }

  private async run(action: () => Promise<unknown>): Promise<void> {
    const id = this.trip()?.id;
    if (!id) return;
    try {
      await action();
      await this.load(id);
    } catch (err) {
      this.error.set(this.api.message(err));
      await this.load(id);
    }
  }
}
