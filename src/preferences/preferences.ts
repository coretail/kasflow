import { createContext, useContext } from "react";

export type Theme = "system" | "light" | "dark";

export const preferencesKey = "kasflow:appearance";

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

export function readPreferences(): Preferences {
  try {
    const stored = localStorage.getItem(preferencesKey);
    if (!stored) return defaultPreferences;
    const value: Partial<Preferences> | null = JSON.parse(stored);

    return {
      theme:
        value?.theme === "light" || value?.theme === "dark"
          ? value.theme
          : "system",
      hideAmounts: value?.hideAmounts === true,
    };
  } catch {
    return defaultPreferences;
  }
}
