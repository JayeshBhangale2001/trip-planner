import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './lib/platform';
import { currentApiBase, DEFAULT_SERVER_URL } from './lib/server-config';

interface SmsSyncPlugin {
  configure(options: { ingestUrl: string; deviceToken: string; vault?: string }): Promise<Record<string, unknown>>;
  enable(options?: Record<string, never>): Promise<Record<string, unknown>>;
  disable(options?: Record<string, never>): Promise<Record<string, unknown>>;
  status(options?: Record<string, never>): Promise<Record<string, unknown>>;
  countRecent(options: { days: number }): Promise<Record<string, unknown>>;
  importRecent(options: { days: number }): Promise<Record<string, unknown>>;
  syncNow(options?: Record<string, never>): Promise<Record<string, unknown>>;
}

const SmsSync = registerPlugin<SmsSyncPlugin>('SmsSync');

export const SMS_SYNC_PLUGIN = 'sms-sync';
export const SMS_SYNC_METHODS = ['configure', 'enable', 'disable', 'status', 'count-recent', 'import-recent', 'sync-now'] as const;

/**
 * Granular native dispatcher behind the generic invoke-native action.
 * Only the sms-sync plugin is wired to a native bridge today; other plugins
 * fail loudly here instead of silently pretending native work happened.
 * The ingest URL is host-completed from the configured API base so app JSON
 * can never choose an arbitrary endpoint or hold the server URL.
 */
export async function invokeSmsSync(
  method: string,
  payload: Record<string, unknown> = {},
): Promise<unknown> {
  if (!isNativeApp()) throw Error('SMS capture needs the Mindspace Android app.');
  const days = typeof payload['days'] === 'number' ? (payload['days'] as number) : 30;
  switch (method) {
    case 'configure': {
      const deviceToken = typeof payload['deviceToken'] === 'string' ? (payload['deviceToken'] as string).trim() : '';
      if (!deviceToken) throw Error('Paste the device token first, then save it on this phone.');
      const vault = typeof payload['vault'] === 'string' && (payload['vault'] as string).trim() ? (payload['vault'] as string).trim() : 'Wallet SMS';
      const base = currentApiBase() || DEFAULT_SERVER_URL;
      return SmsSync.configure({ ingestUrl: `${base}/api/sms-ingest`, deviceToken, vault });
    }
    case 'enable':
      return SmsSync.enable({});
    case 'disable':
      return SmsSync.disable({});
    case 'status':
      return SmsSync.status({});
    case 'count-recent':
      return SmsSync.countRecent({ days });
    case 'import-recent':
      return SmsSync.importRecent({ days });
    case 'sync-now':
      return SmsSync.syncNow({});
    default:
      throw Error(`Unknown SMS sync method "${method}".`);
  }
}

export async function invokeNativePlugin(
  plugin: string,
  method: string,
  payload: Record<string, unknown> = {},
): Promise<unknown> {
  if (plugin !== SMS_SYNC_PLUGIN) throw Error(`Native plugin "${plugin}" is not available in this app.`);
  return invokeSmsSync(method, payload);
}
