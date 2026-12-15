import { createContext, useContext } from "react";

export type Theme = "system" | "light" | "dark";

export const preferencesKey = "kasflow:appearance";
export const themeKey = "kasflow:appearance:theme";
export const hideAmountsKey = "kasflow:appearance:hideAmounts";

export interface Preferences {
  theme: Theme;
  hideAmounts: boolean;
}

export const defaultPreferences: Preferences = {
  theme: "system",
  hideAmounts: false,
};

export const PreferencesContext = createContext<
  | (Preferences & {
      setTheme: (theme: Theme) => void;
      toggleAmounts: () => void;
    })
  | null
>(null);

export function usePreferences() {
  const preferences = useContext(PreferencesContext);
  if (!preferences) throw new Error("PreferencesProvider is required");
  return preferences;
}

function readLegacyPreferences(): Partial<Preferences> | null {
  try {
    const stored = localStorage.getItem(preferencesKey);
    return stored === null ? null : JSON.parse(stored);
  } catch {
    return null;
  }
}

export function readPreferences(
  fallback: Preferences = defaultPreferences,
): Preferences {
  try {
    const storedTheme = localStorage.getItem(themeKey);
    const storedPrivacy = localStorage.getItem(hideAmountsKey);
    const legacy =
      storedTheme === null || storedPrivacy === null
        ? readLegacyPreferences()
        : null;
    const theme = storedTheme ?? legacy?.theme;
    return {
      theme: theme === "light" || theme === "dark" ? theme : "system",
      hideAmounts:
        storedPrivacy === null
          ? legacy?.hideAmounts === true
          : storedPrivacy === "true",
    };
  } catch {
    return fallback;
  }
}

export function writePreference(key: string, value: Theme | boolean): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Display preferences still work for the current session.
  }
}
