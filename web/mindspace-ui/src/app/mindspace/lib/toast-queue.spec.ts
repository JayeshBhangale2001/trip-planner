import { describe, expect, it } from 'vitest';
import {
  createToastQueue,
  dismissVisibleToast,
  enqueueToast,
  pauseToastTimer,
  resumeToastTimer,
  startToastTimer,
  TOAST_VISIBLE_MS,
  toastBudgetMs,
  toastTimerExpired,
  type ToastItem,
} from './toast-queue';

const t = (id: number, text: string, persistent = false): ToastItem => ({ id, text, persistent });

describe('toast queue', () => {
  it('shows one toast at a time and queues the rest in order', () => {
    let q = createToastQueue();
    q = enqueueToast(q, t(1, 'Saved to your vault.'));
    q = enqueueToast(q, t(2, 'Second'));
    q = enqueueToast(q, t(3, 'Third'));
    expect(q.visible?.text).toBe('Saved to your vault.');
    expect(q.waiting.map((w) => w.text)).toEqual(['Second', 'Third']);
    q = dismissVisibleToast(q, 1);
    expect(q.visible?.text).toBe('Second');
    q = dismissVisibleToast(q, 2);
    expect(q.visible?.text).toBe('Third');
    q = dismissVisibleToast(q);
    expect(q.visible).toBeNull();
    expect(q.waiting).toEqual([]);
  });

  it('ignores dismissal of a toast that is not visible', () => {
    let q = createToastQueue();
    q = enqueueToast(q, t(1, 'One'));
    q = enqueueToast(q, t(2, 'Two'));
    const after = dismissVisibleToast(q, 2);
    expect(after.visible?.id).toBe(1);
    expect(after.waiting.map((w) => w.id)).toEqual([2]);
  });

  it('keeps normal toasts for at least 10 seconds', () => {
    expect(TOAST_VISIBLE_MS).toBeGreaterThanOrEqual(10_000);
    expect(toastBudgetMs(t(1, 'x'))).toBe(TOAST_VISIBLE_MS);
  });

  it('never auto-dismisses persistent error toasts', () => {
    const budget = toastBudgetMs(t(1, 'Save failed', true));
    expect(budget).toBe(Infinity);
    const timer = startToastTimer(0, budget);
    expect(toastTimerExpired(timer, 60 * 60_000)).toBe(false);
  });

  it('pauses the timer while hovered/focused and resumes with the remaining time', () => {
    let timer = startToastTimer(0, TOAST_VISIBLE_MS);
    timer = pauseToastTimer(timer, 4_000); // 6s left
    timer = resumeToastTimer(timer, 100_000); // paused for 96s of wall time
    expect(toastTimerExpired(timer, 105_999)).toBe(false);
    expect(toastTimerExpired(timer, 106_000)).toBe(true);
  });

  it('does not expire while paused', () => {
    let timer = startToastTimer(0, TOAST_VISIBLE_MS);
    timer = pauseToastTimer(timer, 9_000);
    expect(toastTimerExpired(timer, 10_000_000)).toBe(false);
  });
});
