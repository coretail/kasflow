const allowedReturnRoutes = [
  /^\/(?:|pengaturan|mulai)$/,
  /^\/emas(?:\/[A-Za-z0-9_-]+(?:\/ubah)?)?$/,
  /^\/riwayat(?:\/[A-Za-z0-9_-]+(?:\/ubah)?)?$/,
  /^\/tagihan(?:\/[A-Za-z0-9_-]+(?:\/(?:ubah|bayar|pembayaran\/[A-Za-z0-9_-]+(?:\/ubah)?))?)?$/,
];
export interface NavigationNotice {
  path: string;
  text: string;
}

let navigationNotice: NavigationNotice | undefined;
const noticeListeners = new Set<() => void>();

function emitNotice() {
  for (const listener of noticeListeners) listener();
}

export function safeReturnTo(value: unknown, fallback = "/"): string {
  if (typeof value !== "string") return fallback;
  return allowedReturnRoutes.some((route) => route.test(value))
    ? value
    : fallback;
}

export function subscribeNavigationNotice(listener: () => void) {
  noticeListeners.add(listener);
  return () => {
    noticeListeners.delete(listener);
  };
}

export function getNavigationNotice(): NavigationNotice | undefined {
  return navigationNotice;
}

export function setPendingNotice(path: string, text: string) {
  navigationNotice = { path, text };
  emitNotice();
}

export function syncNavigationNotice(pathname: string) {
  if (!navigationNotice) return;
  if (navigationNotice.path === pathname) return;
  if (
    navigationNotice.path !== "/" &&
    pathname.startsWith(`${navigationNotice.path}/`)
  )
    return;
  navigationNotice = undefined;
  emitNotice();
}
