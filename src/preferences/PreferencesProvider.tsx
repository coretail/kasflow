import { useEffect, useState, type ReactNode } from "react";
import {
  PreferencesContext,
  preferencesKey,
  readPreferences,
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
    try {
      localStorage.setItem(preferencesKey, JSON.stringify(preferences));
    } catch {
      // Display preferences still work for the current session.
    }
  }, [preferences]);

  return (
    <PreferencesContext.Provider
      value={{
        ...preferences,
        setTheme: (theme) =>
          setPreferences((current) => ({ ...current, theme })),
        toggleAmounts: () =>
          setPreferences((current) => ({
            ...current,
            hideAmounts: !current.hideAmounts,
          })),
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}
