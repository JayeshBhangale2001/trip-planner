import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './lib/platform';

interface SecureStorePlugin {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
}

const SecureStore = registerPlugin<SecureStorePlugin>('SecureStore');

/** Android Keystore via the SecureStore plugin. The browser keeps the same localStorage keys as the desktop app. */
export async function secureGet(key: string): Promise<string | null> {
  if (!isNativeApp()) return localStorage.getItem(key);
  try {
    const result = await SecureStore.get({ key });
    return result.value ?? null;
  } catch {
    return null;
  }
}

export async function secureSet(key: string, value: string): Promise<void> {
  if (!isNativeApp()) {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
    return;
  }
  if (!value) {
    await secureRemove(key);
    return;
  }
  await SecureStore.set({ key, value });
}

export async function secureRemove(key: string): Promise<void> {
  if (!isNativeApp()) {
    localStorage.removeItem(key);
    return;
  }
  try {
    await SecureStore.remove({ key });
  } catch {
    /* the key was already gone */
  }
}
