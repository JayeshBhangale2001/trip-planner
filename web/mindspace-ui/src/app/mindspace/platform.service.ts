import { Injectable, effect, signal } from '@angular/core';
import { isMobileLayout, isNativeApp } from './lib/platform';
import {
  readThemeChoice,
  resolveTheme,
  systemPrefersDark,
  type ResolvedTheme,
} from './lib/theme';

@Injectable({ providedIn: 'root' })
export class PlatformService {
  readonly mobile = signal(isMobileLayout());
  /** Live OS colour-scheme preference; shells resolve their theme choice against it. */
  readonly systemDark = signal(systemPrefersDark());

  constructor() {
    if (typeof window === 'undefined') return;
    this.publish();
    const query = window.matchMedia('(max-width: 767px)');
    query.addEventListener('change', () => this.publish());
    const schemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
    this.systemDark.set(schemeQuery.matches);
    schemeQuery.addEventListener('change', (event) => this.systemDark.set(event.matches));
    // Re-apply on OS changes only: explicit choices are applied by the shells
    // that own them, and both sides resolve from the same stored choice.
    effect(() => {
      const resolved = resolveTheme(readThemeChoice(), this.systemDark());
      document.documentElement.dataset['theme'] = resolved;
      document.documentElement.style.colorScheme = resolved;
      void this.setStatusBarTheme(resolved);
    });
    window.addEventListener('resize', () => this.publish());
    this.bindKeyboard();
    if (isNativeApp()) void this.nativeChrome();
  }

  private publish(): void {
    const mobile = isMobileLayout();
    this.mobile.set(mobile);
    document.documentElement.classList.toggle('mobile-shell', mobile);
  }

  private bindKeyboard(): void {
    const apply = (): void => {
      const viewport = window.visualViewport;
      const inset = viewport ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
      document.documentElement.style.setProperty('--keyboard-inset', `${Math.round(inset)}px`);
      document.documentElement.classList.toggle('keyboard-open', inset > 80);
    };
    window.visualViewport?.addEventListener('resize', apply);
    window.visualViewport?.addEventListener('scroll', apply);
    window.addEventListener('resize', apply);
    apply();
  }

  private async nativeChrome(): Promise<void> {
    try {
      const [{ Keyboard, KeyboardResize }, { StatusBar }] = await Promise.all([
        import('@capacitor/keyboard'),
        import('@capacitor/status-bar')
      ]);
      await Keyboard.setResizeMode({ mode: KeyboardResize.Native });
      await Keyboard.addListener('keyboardWillShow', (info) => {
        document.documentElement.style.setProperty('--keyboard-inset', `${info.keyboardHeight}px`);
        document.documentElement.classList.add('keyboard-open');
      });
      await Keyboard.addListener('keyboardWillHide', () => {
        document.documentElement.style.setProperty('--keyboard-inset', '0px');
        document.documentElement.classList.remove('keyboard-open');
      });
      await StatusBar.setOverlaysWebView({ overlay: true });
    } catch {
      /* the browser build has no native status bar */
    }
  }

  /** Capacitor status bar follows the resolved shell theme (N7). No-op in browsers. */
  async setStatusBarTheme(theme: ResolvedTheme): Promise<void> {
    if (typeof window === 'undefined' || !isNativeApp()) return;
    try {
      const { StatusBar, Style } = await import('@capacitor/status-bar');
      const light = theme === 'light';
      await StatusBar.setStyle({ style: light ? Style.Light : Style.Dark });
      await StatusBar.setBackgroundColor({ color: light ? '#ffffff' : '#191919' });
    } catch {
      /* the browser build has no native status bar */
    }
  }
}
