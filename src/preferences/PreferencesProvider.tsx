import { useEffect, useState, type ReactNode } from "react";
import {
  PreferencesContext,
  hideAmountsKey,
  preferencesKey,
  readPreferences,
  themeKey,
  writePreference,
} from "./preferences";

export default function PreferencesProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [preferences, setPreferences] = useState(readPreferences);

  useEffect(() => {
    document.documentElement.dataset.theme = preferences.theme;
  }, [preferences.theme]);

  useEffect(() => {
    function syncPreferences(key: string | null) {
      if (key === themeKey) {
        setPreferences((current) => ({
          ...current,
          theme: readPreferences(current).theme,
        }));
      } else if (key === hideAmountsKey) {
        setPreferences((current) => ({
          ...current,
          hideAmounts: readPreferences(current).hideAmounts,
        }));
      } else if (key === preferencesKey || key === null) {
        setPreferences((current) => readPreferences(current));
      }
    }

    const onStorage = (event: StorageEvent) => syncPreferences(event.key);
    window.addEventListener("storage", onStorage);
    syncPreferences(null);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return (
    <PreferencesContext.Provider
      value={{
        ...preferences,
        setTheme: (theme) => {
          writePreference(themeKey, theme);
          setPreferences((current) => ({ ...current, theme }));
        },
        toggleAmounts: () => {
          const hideAmounts = !preferences.hideAmounts;
          writePreference(hideAmountsKey, hideAmounts);
          setPreferences((current) => ({
            ...current,
            hideAmounts,
          }));
        },
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}
