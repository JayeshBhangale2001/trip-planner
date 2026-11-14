import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { TripListItem, when } from '../core/models';

@Component({
  selector: 'app-trip-list',
  imports: [RouterLink, FormsModule],
  template: `
    <main class="page">
      <p class="kicker">Trips</p>
      <h1>Trip plans</h1>
      <p class="lede">Each trip is the shared record for you and whichever assistant is researching it. Edits you make here stay yours. Notes in a vault stay on this computer.</p>
      @if (error()) { <p class="toast">{{ error() }}</p> }
      <section class="section">
        <h2>New trip</h2>
        <div class="row">
          <label>Title<input name="title" [(ngModel)]="title" /></label>
          <label>Start<input name="start" type="date" [(ngModel)]="start" /></label>
          <label>End<input name="end" type="date" [(ngModel)]="end" /></label>
          <label>Adults<input name="adults" type="number" min="1" [(ngModel)]="adults" /></label>
        </div>
        <p><button class="btn primary" type="button" (click)="create()">Create trip</button></p>
      </section>
      <div class="grid">
        @for (trip of trips(); track trip.id) {
          <a class="card" [routerLink]="['/trips', trip.id]">
            <p class="kicker">{{ trip.status }} · {{ trip.travelStyle }}</p>
            <h2>{{ trip.title }}</h2>
            <div class="meta">
              <span class="pill">{{ when(trip.startDate, trip.endDate) }}</span>
              @if (trip.nights) { <span class="pill">{{ trip.nights }} nights</span> }
              <span class="pill">{{ trip.groupSizeAdults }} adults</span>
              @if (trip.pendingSuggestions) { <span class="pill warn">{{ trip.pendingSuggestions }} suggestions</span> }
            </div>
          </a>
        } @empty {
          <p class="empty">No trips yet.</p>
        }
      </div>
    </main>
  `
})
export class TripListComponent {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  protected readonly trips = signal<TripListItem[]>([]);
  protected readonly error = signal('');
  protected readonly when = when;
  protected title = '';
  protected start = '';
  protected end = '';
  protected adults = 7;

  constructor() { void this.load(); }

  protected async create(): Promise<void> {
    this.error.set('');
    try {
      await this.api.createTrip({
        title: this.title,
        startDate: this.start || undefined,
        endDate: this.end || undefined,
        groupSizeAdults: this.adults
      });
      this.title = '';
      await this.load();
    } catch (err) {
      this.error.set(this.api.message(err));
    }
  }

  private async load(): Promise<void> {
    try {
      this.trips.set(await this.api.trips());
    } catch (err) {
      this.error.set(this.api.message(err));
      if (this.error().toLowerCase().includes('bearer') || this.error().includes('401')) {
        await this.router.navigateByUrl('/login');
      }
    }
  }
}
