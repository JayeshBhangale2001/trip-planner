import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AccessToken, CreatedToken, Me, TripDetail, TripListItem } from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  me(): Promise<Me> {
    return firstValueFrom(this.http.get<Me>('/api/v1/me'));
  }

  trips(): Promise<TripListItem[]> {
    return firstValueFrom(this.http.get<TripListItem[]>('/api/v1/trips'));
  }

  trip(id: string): Promise<TripDetail> {
    return firstValueFrom(this.http.get<TripDetail>(`/api/v1/trips/${id}`));
  }

  createTrip(body: { title: string; summary?: string; startDate?: string; endDate?: string; groupSizeAdults?: number }): Promise<unknown> {
    return firstValueFrom(this.http.post('/api/v1/trips', { travelStyle: 'package', status: 'planning', ...body }));
  }

  patchTrip(id: string, version: number, body: Record<string, unknown>): Promise<unknown> {
    return firstValueFrom(this.http.patch(`/api/v1/trips/${id}`, body, { headers: this.match(version) }));
  }

  saveDay(tripId: string, version: number, body: Record<string, unknown>): Promise<unknown> {
    return firstValueFrom(this.http.post(`/api/v1/trips/${tripId}/days`, body, { headers: this.match(version) }));
  }

  addStop(dayId: string, name: string): Promise<unknown> {
    return firstValueFrom(this.http.post(`/api/v1/days/${dayId}/stops`, { name }));
  }

  patchStop(id: string, body: Record<string, unknown>): Promise<unknown> {
    return firstValueFrom(this.http.patch(`/api/v1/stops/${id}`, body));
  }

  deleteStop(id: string): Promise<unknown> {
    return firstValueFrom(this.http.delete(`/api/v1/stops/${id}`));
  }

  reorderStops(dayId: string, stopIds: string[]): Promise<unknown> {
    return firstValueFrom(this.http.post(`/api/v1/days/${dayId}/stops/reorder`, { stopIds }));
  }

  deletePlace(id: string): Promise<unknown> {
    return firstValueFrom(this.http.delete(`/api/v1/places/${id}`));
  }

  addNote(tripId: string, body: { title: string; bodyMd: string; kind: string }): Promise<unknown> {
    return firstValueFrom(this.http.post(`/api/v1/trips/${tripId}/notes`, body));
  }

  patchNote(tripId: string, noteId: string, bodyMd: string): Promise<unknown> {
    return firstValueFrom(this.http.patch(`/api/v1/notes/${noteId}?tripId=${tripId}`, { bodyMd }));
  }

  deleteNote(id: string): Promise<unknown> {
    return firstValueFrom(this.http.delete(`/api/v1/notes/${id}`));
  }

  rebuildMaps(tripId: string, routeId: string): Promise<unknown> {
    return firstValueFrom(this.http.post(`/api/v1/trips/${tripId}/routes/${routeId}/map-links`, {}));
  }

  accept(id: string): Promise<unknown> {
    return firstValueFrom(this.http.post(`/api/v1/suggestions/${id}/accept`, {}));
  }

  reject(id: string): Promise<unknown> {
    return firstValueFrom(this.http.post(`/api/v1/suggestions/${id}/reject`, {}));
  }

  tokens(): Promise<AccessToken[]> {
    return firstValueFrom(this.http.get<AccessToken[]>('/api/v1/me/tokens'));
  }

  mint(name: string): Promise<CreatedToken> {
    return firstValueFrom(this.http.post<CreatedToken>('/api/v1/me/tokens', { name }));
  }

  revoke(id: string): Promise<unknown> {
    return firstValueFrom(this.http.delete(`/api/v1/me/tokens/${id}`));
  }

  message(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const title = error.error?.title ?? error.error?.summary;
      return typeof title === 'string' ? title : `Request failed (${error.status}).`;
    }
    return 'Something went wrong.';
  }

  private match(version: number): HttpHeaders {
    return new HttpHeaders({ 'If-Match': `v${version}` });
  }
}
