/**
 * Queued toasts (popups such as "Saved to your vault.").
 *
 * One toast is visible at a time; later ones wait in a FIFO queue instead of
 * replacing the visible toast mid-read or stacking over app navigation.
 * A normal toast stays for at least {@link TOAST_VISIBLE_MS} and can be
 * paused while the person hovers, focuses or touches it. Persistent toasts
 * (errors the person must act on) never auto-dismiss: they stay until the
 * person closes them, so a failed save is never silently lost.
 */

export const TOAST_VISIBLE_MS = 10_000;

export interface ToastItem {
  id: number;
  text: string;
  /** Persistent toasts (errors) never auto-dismiss. */
  persistent?: boolean;
}

export interface ToastQueueState<T extends ToastItem = ToastItem> {
  visible: T | null;
  waiting: T[];
}

export function createToastQueue<T extends ToastItem = ToastItem>(): ToastQueueState<T> {
  return { visible: null, waiting: [] };
}

/** Show the toast now if nothing is visible, otherwise queue it behind the current one. */
export function enqueueToast<T extends ToastItem>(
  state: ToastQueueState<T>,
  toast: T,
): ToastQueueState<T> {
  if (!state.visible) return { visible: toast, waiting: state.waiting };
  return { visible: state.visible, waiting: [...state.waiting, toast] };
}

/** Remove the visible toast (by id when given) and promote the next queued one. */
export function dismissVisibleToast<T extends ToastItem>(
  state: ToastQueueState<T>,
  id?: number,
): ToastQueueState<T> {
  if (!state.visible) return state;
  if (id !== undefined && state.visible.id !== id) return state;
  const [next, ...waiting] = state.waiting;
  return { visible: next ?? null, waiting };
}

/** Milliseconds a toast may stay before auto-dismissal; Infinity when persistent. */
export function toastBudgetMs(toast: ToastItem): number {
  return toast.persistent ? Infinity : TOAST_VISIBLE_MS;
}

export interface ToastTimer {
  /** Ms left when the timer was (re)started. */
  remaining: number;
  /** Clock time the current running segment started; null while paused. */
  startedAt: number | null;
  budget: number;
}

export function startToastTimer(now: number, budget: number): ToastTimer {
  return { remaining: budget, startedAt: now, budget };
}

export function pauseToastTimer(timer: ToastTimer, now: number): ToastTimer {
  if (timer.startedAt === null) return timer;
  return {
    ...timer,
    remaining: Math.max(0, timer.remaining - (now - timer.startedAt)),
    startedAt: null,
  };
}

export function resumeToastTimer(timer: ToastTimer, now: number): ToastTimer {
  if (timer.startedAt !== null) return timer;
  return { ...timer, startedAt: now };
}

export function toastTimerExpired(timer: ToastTimer, now: number): boolean {
  if (!Number.isFinite(timer.budget)) return false;
  if (timer.startedAt === null) return timer.remaining <= 0;
  return timer.remaining - (now - timer.startedAt) <= 0;
}

export function toastTimerRemaining(timer: ToastTimer, now: number): number {
  if (timer.startedAt === null) return timer.remaining;
  return Math.max(0, timer.remaining - (now - timer.startedAt));
}
