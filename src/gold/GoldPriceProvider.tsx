import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  createGoldPriceCacheRepository,
  type GoldPriceCacheRepository,
} from "../data/gold-price-cache";
import { useJakartaToday } from "../useJakartaToday";
import {
  GoldPriceContext,
  type GoldPriceCacheState,
  type GoldPriceRefreshStatus,
} from "./gold-price-context";
import {
  msUntilNextGoldPriceCheck,
  refreshGoldPrices,
  type GoldPriceRefreshResult,
} from "./price-refresh";

let sharedRepository: GoldPriceCacheRepository | undefined;

export default function GoldPriceProvider({
  children,
  repository,
}: {
  children: ReactNode;
  repository?: GoldPriceCacheRepository;
}) {
  const [repo] = useState(
    () => repository ?? (sharedRepository ??= createGoldPriceCacheRepository()),
  );
  const [state, setState] = useState<GoldPriceCacheState>({
    status: "loading",
  });
  const [refreshStatus, setRefreshStatus] =
    useState<GoldPriceRefreshStatus>("idle");
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const today = useJakartaToday();
  const mountedRef = useRef(false);
  const refreshPromiseRef = useRef<Promise<GoldPriceRefreshResult> | null>(
    null,
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = repo.observe(
      (snapshot) => {
        if (active) setState({ status: "ready", snapshot });
      },
      (error) => {
        if (active) setState({ status: "error", error });
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [repo]);

  const refresh = useCallback((): Promise<GoldPriceRefreshResult> => {
    if (refreshPromiseRef.current) return refreshPromiseRef.current;
    setRefreshStatus("refreshing");
    const promise = refreshGoldPrices({ repository: repo })
      .then((result) => {
        if (mountedRef.current) {
          setRefreshStatus(result.status);
          setRefreshError(result.status === "failed" ? result.reason : null);
        }
        return result;
      })
      .finally(() => {
        if (refreshPromiseRef.current === promise) {
          refreshPromiseRef.current = null;
        }
      });
    refreshPromiseRef.current = promise;
    return promise;
  }, [repo]);

  useEffect(() => {
    void refresh();
  }, [today, refresh]);

  useEffect(() => {
    const onOnline = () => {
      void refresh();
    };
    const onOffline = () => {
      if (mountedRef.current) setRefreshStatus("offline");
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [refresh]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function schedule() {
      timer = setTimeout(() => {
        if (!active) return;
        void refresh();
        schedule();
      }, msUntilNextGoldPriceCheck(new Date()));
    }
    schedule();
    return () => {
      active = false;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [refresh]);

  const value = useMemo(
    () => ({ state, refreshStatus, refreshError, refresh }),
    [state, refreshStatus, refreshError, refresh],
  );

  return (
    <GoldPriceContext.Provider value={value}>
      {children}
    </GoldPriceContext.Provider>
  );
}
