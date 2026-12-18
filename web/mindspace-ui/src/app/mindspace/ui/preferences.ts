import { useSyncExternalStore } from 'react';
export type UiDensity = 'comfortable' | 'compact';
const key = 'mindspace-ui-density';
const event = 'mindspace-ui-preferences';
let current: UiDensity = 'comfortable';
function snapshot(): UiDensity {
  try {
    current = localStorage.getItem(key) === 'compact' ? 'compact' : 'comfortable';
  } catch {
    /* Session preference still works without storage. */
  }
  return current;
}
function subscribe(listener: () => void) {
  window.addEventListener('storage', listener);
  window.addEventListener(event, listener);
  return () => {
    window.removeEventListener('storage', listener);
    window.removeEventListener(event, listener);
  };
}
export function setUiDensity(value: UiDensity) {
  current = value;
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Keep the session preference. */
  }
  window.dispatchEvent(new Event(event));
}
export function useUiDensity() {
  return useSyncExternalStore(subscribe, snapshot, () => 'comfortable' as UiDensity);
}
function themeSnapshot(): 'light' | 'dark' {
  return document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light';
}
function subscribeTheme(listener: () => void) {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}
export function useHostTheme() {
  return useSyncExternalStore(subscribeTheme, themeSnapshot, () => 'light' as const);
}
