import {
  CalendarClock,
  Coins,
  Eye,
  EyeOff,
  House,
  List,
  Plus,
  Settings,
  Wallet,
} from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import StorageStatus from "./data/StorageStatus";
import {
  getNavigationNotice,
  safeReturnTo,
  subscribeNavigationNotice,
  syncNavigationNotice,
} from "./navigation";
import { usePreferences } from "./preferences/preferences";

const menu = [
  { to: "/", label: "Beranda", Icon: House },
  { to: "/riwayat", label: "Riwayat", Icon: List },
  { to: "/baru", label: "Tambah catatan", shortLabel: "Tambah", Icon: Plus },
  { to: "/tagihan", label: "Tagihan", Icon: CalendarClock },
  { to: "/emas", label: "Tabungan emas", Icon: Coins, desktopOnly: true },
  {
    to: "/pengaturan",
    label: "Pengaturan",
    shortLabel: "Atur",
    Icon: Settings,
  },
];

export default function AppShell() {
  const { hideAmounts, toggleAmounts } = usePreferences();
  const { pathname, state } = useLocation();
  const stateNotice = typeof state?.notice === "string" ? state.notice : "";
  const routeNotice = useSyncExternalStore(
    subscribeNavigationNotice,
    getNavigationNotice,
    getNavigationNotice,
  );
  const previousPath = useRef(pathname);
  const main = useRef<HTMLElement>(null);
  const notice =
    stateNotice || (routeNotice?.path === pathname ? routeNotice.text : "");

  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    main.current?.focus();
    window.scrollTo(0, 0);
    syncNavigationNotice(pathname);
  }, [pathname]);

  return (
    <div className="app-shell">
      <a
        className="skip-link"
        href="#konten"
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
        }}
      >
        Lewati ke konten
      </a>
      <header className="app-header">
        <div className="header-inner">
          <div className="brand">
            <Wallet size={23} aria-hidden="true" />
            <span>KasFlow</span>
          </div>
          <button
            type="button"
            className="control"
            aria-pressed={hideAmounts}
            onClick={toggleAmounts}
          >
            {hideAmounts ? (
              <EyeOff size={18} aria-hidden="true" />
            ) : (
              <Eye size={18} aria-hidden="true" />
            )}
            Sembunyikan nominal
          </button>
        </div>
      </header>
      <nav aria-label="Navigasi utama" className="app-nav">
        {menu.map(({ to, label, shortLabel, Icon, desktopOnly }) => (
          <NavLink
            key={to}
            to={to}
            state={
              to === "/baru"
                ? { returnTo: safeReturnTo(pathname, "/") }
                : undefined
            }
            end={to === "/"}
            aria-label={label}
            className={`nav-link ${desktopOnly ? "nav-desktop-only" : ""} ${to === "/baru" ? "nav-create" : ""}`}
          >
            <Icon size={21} aria-hidden="true" />
            {shortLabel ? (
              <>
                <span className="nav-short-label">{shortLabel}</span>
                <span className="nav-long-label">{label}</span>
              </>
            ) : (
              label
            )}
          </NavLink>
        ))}
      </nav>
      <main
        id="konten"
        className="app-main"
        tabIndex={-1}
        ref={main}
        aria-labelledby="page-title"
      >
        <StorageStatus />
        {notice && (
          <p className="cash-notice" role="status">
            {notice}
          </p>
        )}
        <Outlet />
      </main>
    </div>
  );
}
