import { Injectable, signal } from '@angular/core';
import { isMobileLayout, isNativeApp } from './lib/platform';

@Injectable({ providedIn: 'root' })
export class PlatformService {
  readonly mobile = signal(isMobileLayout());

  constructor() {
    if (typeof window === 'undefined') return;
    this.publish();
    const query = window.matchMedia('(max-width: 767px)');
    query.addEventListener('change', () => this.publish());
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
      const [{ Keyboard, KeyboardResize }, { StatusBar, Style }] = await Promise.all([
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
      const light = document.documentElement.dataset['theme'] === 'light';
      await StatusBar.setOverlaysWebView({ overlay: true });
      await StatusBar.setStyle({ style: light ? Style.Light : Style.Dark });
      await StatusBar.setBackgroundColor({ color: light ? '#ffffff' : '#161616' });
    } catch {
      /* the browser build has no native status bar */
    }
  }
}
