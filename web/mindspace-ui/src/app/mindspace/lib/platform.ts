export const MOBILE_MAX_WIDTH = 767;

interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = (window as Window & { Capacitor?: CapacitorBridge }).Capacitor;
  if (bridge?.isNativePlatform?.()) return true;
  return bridge?.getPlatform?.() === 'android' || bridge?.getPlatform?.() === 'ios';
}

/** Phone layout for a narrow window or the installed Android app, whatever its width. */
export function isMobileLayout(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeApp()) return true;
  return window.matchMedia(`(max-width: ${MOBILE_MAX_WIDTH}px)`).matches;
}
