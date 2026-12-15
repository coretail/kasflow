import { useSyncExternalStore } from "react";
import { msUntilNextJakartaMidnight, todayInJakarta } from "./domain/calendar";

/**
 * Shared reactive Asia/Jakarta date for the whole app.
 *
 * A single module-level timer fires just after the next Jakarta midnight;
 * visibilitychange, focus and pageshow re-check the date when the app
 * becomes active again, which covers sleeping devices and background tabs
 * whose timers were throttled. Listeners and the timer exist only while at
 * least one component subscribes, so unmounting (including StrictMode's
 * double effect) never leaks them. The result depends only on the instant
 * and the Asia/Jakarta calendar, never on the device timezone. Components
 * keep their own draft dates; this hook only updates reference values such
 * as period anchors, date maxima and profile balances.
 */

const listeners = new Set<() => void>();
let cachedToday = todayInJakarta(new Date());
let timer: ReturnType<typeof setTimeout> | undefined;
let listening = false;

function refreshToday(): boolean {
  const next = todayInJakarta(new Date());
  if (next === cachedToday) return false;
  cachedToday = next;
  return true;
}

function notify() {
  for (const listener of listeners) listener();
}

function clearTimer() {
  if (timer !== undefined) {
    clearTimeout(timer);
    timer = undefined;
  }
}

function schedule() {
  clearTimer();
  // Fire just after the boundary so the new Jakarta date is in effect.
  timer = setTimeout(
    onTimer,
    Math.min(msUntilNextJakartaMidnight(new Date()) + 100, 2_147_483_647),
  );
}

function onTimer() {
  timer = undefined;
  const changed = refreshToday();
  if (listeners.size > 0) schedule();
  if (changed) notify();
}

function onWake() {
  const changed = refreshToday();
  if (listeners.size > 0) schedule();
  if (changed) notify();
}

function startListening() {
  if (listening) return;
  listening = true;
  document.addEventListener("visibilitychange", onWake);
  window.addEventListener("focus", onWake);
  window.addEventListener("pageshow", onWake);
  schedule();
}

function stopListening() {
  if (!listening) return;
  listening = false;
  document.removeEventListener("visibilitychange", onWake);
  window.removeEventListener("focus", onWake);
  window.removeEventListener("pageshow", onWake);
  clearTimer();
}

function subscribe(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  // The cached date may be stale (for example while a throttled timer has
  // not fired yet); refreshing here lets useSyncExternalStore pick up the
  // current date on mount and notifies existing subscribers on a change.
  const changed = refreshToday();
  if (listeners.size === 1) startListening();
  if (changed) notify();
  return () => {
    listeners.delete(onStoreChange);
    if (listeners.size === 0) stopListening();
  };
}

export function useJakartaToday(): string {
  return useSyncExternalStore(
    subscribe,
    () => cachedToday,
    () => cachedToday,
  );
}
