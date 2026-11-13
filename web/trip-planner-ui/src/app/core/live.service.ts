import { Injectable, inject } from '@angular/core';
import { HubConnection, HubConnectionBuilder } from '@microsoft/signalr';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class LiveService {
  private readonly auth = inject(AuthService);
  private connection: HubConnection | null = null;

  async watch(tripId: string, onChange: (actor: string, summary: string) => void): Promise<void> {
    await this.stop();
    const connection = new HubConnectionBuilder()
      .withUrl('/hubs/trips', { accessTokenFactory: () => this.auth.token() ?? '' })
      .withAutomaticReconnect()
      .build();
    connection.on('entityChanged', (change: { actorName?: string; summary?: string }) => {
      onChange(change.actorName ?? 'Someone', change.summary ?? 'Trip updated');
    });
    await connection.start();
    await connection.invoke('JoinTrip', tripId);
    this.connection = connection;
  }

  async stop(): Promise<void> {
    const current = this.connection;
    this.connection = null;
    if (current) {
      await current.stop();
    }
  }
}
