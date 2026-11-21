import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { formulaClockNow } from './lib/formula';
/** One app clock; waking a suspended tab catches up without writing document content. */
@Injectable({ providedIn: 'root' })
export class CalculationClockService {
  readonly minute = signal(formulaClockNow().toISOString());
  constructor() {
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      this.minute.set(formulaClockNow().toISOString());
      clearTimeout(timer);
      timer = setTimeout(update, 60000 - (Date.now() % 60000) + 5);
    };
    const visible = () => {
      if (document.visibilityState === 'visible') update();
    };
    update();
    document.addEventListener('visibilitychange', visible);
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visible);
    });
  }
}
