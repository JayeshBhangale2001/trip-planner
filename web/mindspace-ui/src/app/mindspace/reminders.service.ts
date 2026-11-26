import { Injectable, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { LocalNotifications } from '@capacitor/local-notifications';
import { AuthService } from './auth.service';
import { VaultApi } from './vault-api';
import { VaultService } from './vault.service';
import { isNativeApp } from './lib/platform';
import { currentApiBase } from './lib/server-config';
import {
  dueReminders,
  notificationIds,
  nativeReminderPlan,
  type ReminderInput,
  type ReminderView,
} from './lib/reminders';

@Injectable({ providedIn: 'root' })
export class RemindersService {
  readonly items = signal<ReminderView[]>([]);
  readonly runs = signal<{ occurrence: string; outcome: string }[]>([]);
  readonly error = signal('');
  readonly delivery = signal('Enable notifications on this device, or use the reminder inbox.');
  readonly clock = signal(Date.now());
  readonly due = computed(() => dueReminders(this.items(), this.clock()));
  private readonly auth = inject(AuthService);
  private readonly vault = inject(VaultService);
  private readonly router = inject(Router);
  private readonly api = new VaultApi(this.auth);
  private pendingOpen = '';
  private generation = 0;
  private refreshSequence = 0;
  private nativeQueue: Promise<unknown> = Promise.resolve();
  private readonly shown = new Set<string>();

  constructor() {
    effect(() => {
      const active = this.auth.account() && !!this.auth.token() && this.vault.kind() === 'server';
      this.vault.name();
      const generation = ++this.generation;
      this.items.set([]);
      if (active) void this.refresh(generation);
      else this.syncNative([]);
    });
    const timer = setInterval(() => {
      this.clock.set(Date.now());
      this.notifyWeb();
      void this.refresh();
    }, 60000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    if (isNativeApp())
      void LocalNotifications.addListener('localNotificationReceived', (event) =>
        this.rememberNative(event.extra),
      );
    if (isNativeApp())
      void LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
        this.rememberNative(event.notification.extra);
        this.pendingOpen = String(event.notification.extra?.['reminderId'] ?? '');
        this.openPending();
      });
  }
  async refresh(generation = this.generation): Promise<void> {
    if (!this.auth.account() || this.vault.kind() !== 'server') return;
    const sequence = ++this.refreshSequence;
    try {
      const vaults = await this.api.listVaults();
      const lists = await Promise.all(
        vaults.map(async (v) =>
          (await this.api.reminders(v.name)).map((item) => ({ ...item, vault: v.name })),
        ),
      );
      if (generation !== this.generation || sequence !== this.refreshSequence) return;
      this.items.set(lists.flat());
      this.openPending();
      this.error.set('');
      this.clock.set(Date.now());
      this.syncNative(this.items());
      this.notifyWeb();
    } catch (error) {
      if (generation === this.generation) this.error.set((error as Error).message);
    }
  }
  async save(input: ReminderInput, id?: string, revision?: number): Promise<void> {
    await this.api.saveReminder(this.vault.name(), input, id, revision);
    await this.refresh();
  }
  async loadRuns(): Promise<void> {
    if (!this.auth.account() || this.vault.kind() !== 'server') return;
    this.runs.set(await this.api.reminderRuns(this.vault.name()));
  }
  async setEnabled(item: ReminderView, enabled: boolean): Promise<void> {
    try {
      await this.api.setReminderEnabled(item.vault, item.reminder.id, enabled, item.reminder.revision);
      await this.refresh();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
  async dismiss(item: ReminderView): Promise<void> {
    try {
      await this.api.dismissReminder(item.vault, item.reminder.id, new Date().toISOString());
      await this.refresh();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
  async remove(item: ReminderView): Promise<void> {
    try {
      await this.api.deleteReminder(item.vault, item.reminder.id);
      await this.refresh();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
  open(item: ReminderView): void {
    void this.router.navigateByUrl(
      '/v/' +
        encodeURIComponent(item.vault) +
        '/' +
        item.reminder.path.split('/').map(encodeURIComponent).join('/'),
    );
  }
  async enable(): Promise<void> {
    try {
      if (isNativeApp()) {
        const permission = await LocalNotifications.requestPermissions();
        this.delivery.set(
          permission.display === 'granted'
            ? 'Android notifications enabled. Device timing may be delayed by battery settings.'
            : 'Notifications are blocked in Android settings.',
        );
        this.syncNative(this.items());
      } else if ('Notification' in window) {
        const permission = await Notification.requestPermission();
        this.delivery.set(
          permission === 'granted'
            ? 'Browser notifications enabled while Mindspace is open.'
            : 'Notifications are blocked in browser settings.',
        );
        this.notifyWeb();
      } else this.delivery.set('This browser supports the reminder inbox only.');
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
  private openPending(): void {
    const item = this.items().find((i) => i.reminder.id === this.pendingOpen);
    if (item) {
      this.pendingOpen = '';
      this.open(item);
    }
  }
  private notifyWeb(): void {
    if (isNativeApp() || !('Notification' in window) || Notification.permission !== 'granted')
      return;
    for (const item of dueReminders(this.items())) {
      const at = item.occurrences.filter((at) => Date.parse(at) <= Date.now()).at(-1)!;
      const key = item.reminder.id + ':' + at;
      if (
        this.shown.has(key) ||
        localStorage.getItem('mindspace-reminder:' + item.reminder.id) === at
      )
        continue;
      this.shown.add(key);
      localStorage.setItem('mindspace-reminder:' + item.reminder.id, at);
      const notification = new Notification(item.reminder.title, {
        body: item.reminder.path,
        tag: key,
      });
      notification.onclick = () => {
        window.focus();
        this.open(item);
        notification.close();
      };
    }
  }
  private rememberNative(extra: Record<string, unknown> | undefined): void {
    if (
      extra?.['mindspaceReminder'] &&
      typeof extra['reminderId'] === 'string' &&
      typeof extra['at'] === 'string'
    )
      localStorage.setItem('mindspace-native-reminder:' + extra['reminderId'], extra['at']);
  }
  private syncNative(items: ReminderView[]): void {
    if (!isNativeApp()) return;
    const generation = this.generation,
      server = currentApiBase();
    this.nativeQueue = this.nativeQueue
      .catch(() => {})
      .then(async () => {
        if (generation !== this.generation) return;
        const pending = await LocalNotifications.getPending();
        const ours = pending.notifications
          .filter((n) => n.extra?.['mindspaceReminder'])
          .map((n) => ({
            id: n.id,
            reminderId: String(n.extra?.['reminderId'] ?? ''),
            at: String(n.extra?.['at'] ?? ''),
          }));
        let index: Record<string, { reminderId: string; at: string }> = {};
        try {
          index = JSON.parse(localStorage.getItem('mindspace-native-delivery-index') ?? '{}') ?? {};
        } catch {
          /* Recover from cleared/old device state. */
        }
        const granted =
          items.length && (await LocalNotifications.checkPermissions()).display === 'granted';
        if (granted) {
          const delivered = await LocalNotifications.getDeliveredNotifications();
          const currentKeys = new Set(
            items.flatMap((item) => item.occurrences.map((at) => item.reminder.id + ':' + at)),
          );
          // Android's delivered notification API exposes IDs, not Capacitor's custom extra payload.
          for (const notification of delivered.notifications) {
            const entry = index[String(notification.id)];
            if (entry && currentKeys.has(entry.reminderId + ':' + entry.at))
              this.rememberNative({ mindspaceReminder: true, ...entry });
          }
        }
        const seen = new Map(
          items.map((item) => [
            item.reminder.id,
            localStorage.getItem('mindspace-native-reminder:' + item.reminder.id) ?? '',
          ]),
        );
        const plan = nativeReminderPlan(granted ? items : [], ours, seen);
        if (plan.cancel.length)
          await LocalNotifications.cancel({
            notifications: plan.cancel.map((n) => ({ id: n.id })),
          });
        if (!granted) return;
        const events = plan.events;
        const ids = notificationIds(
          events.map((e) => e.key),
          plan.keep.map((p) => p.id),
        );
        if (generation !== this.generation || server !== currentApiBase()) return;
        if (events.length)
          await LocalNotifications.schedule({
            notifications: events.map((e) => ({
              id: ids.get(e.key)!,
              title: e.item.reminder.title,
              body: e.item.reminder.path,
              schedule:
                Date.parse(e.at) > Date.now()
                  ? { at: new Date(e.at), allowWhileIdle: true }
                  : undefined,
              extra: {
                mindspaceReminder: true,
                at: e.at,
                reminderId: e.item.reminder.id,
                vault: e.item.vault,
                path: e.item.reminder.path,
              },
            })),
          });
        for (const e of events)
          index[String(ids.get(e.key)!)] = { reminderId: e.item.reminder.id, at: e.at };
        index = Object.fromEntries(
          Object.entries(index)
            .filter(([, value]) => value && typeof value.at === 'string')
            .sort((a, b) => Date.parse(b[1].at) - Date.parse(a[1].at))
            .slice(0, 128),
        );
        localStorage.setItem('mindspace-native-delivery-index', JSON.stringify(index));
        for (const e of events)
          if (Date.parse(e.at) <= Date.now())
            this.rememberNative({
              mindspaceReminder: true,
              reminderId: e.item.reminder.id,
              at: e.at,
            });
      })
      .catch(() =>
        this.error.set('Could not schedule Android notifications. Check notification permissions.'),
      );
  }
}
