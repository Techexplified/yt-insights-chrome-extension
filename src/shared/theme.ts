import { useCallback, useEffect, useState } from "react";

export type Theme = "light" | "dark";

const STORAGE_KEY = "yti-theme";

const darkQuery = () => window.matchMedia("(prefers-color-scheme: dark)");
const systemTheme = (): Theme => (darkQuery().matches ? "dark" : "light");
const isTheme = (v: unknown): v is Theme => v === "light" || v === "dark";

/**
 * Light/dark theme for the panel.
 * - Until the user picks one, the panel follows the system theme (and updates if it changes).
 * - Once the user clicks the toggle, their choice is saved in chrome.storage.local, so it is
 *   remembered and shared between the popup and the panel on YouTube.
 */
export const useTheme = () => {
  const [system, setSystem] = useState<Theme>(systemTheme);
  const [saved, setSaved] = useState<Theme | null>(null);

  // Follow the system theme while the user has not chosen one.
  useEffect(() => {
    const mq = darkQuery();
    const onChange = () => setSystem(mq.matches ? "dark" : "light");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Load the saved choice, and keep it in sync with other open copies of the panel.
  useEffect(() => {
    const area = typeof chrome !== "undefined" ? chrome.storage?.local : undefined;
    if (!area) return;
    let alive = true;

    area
      .get(STORAGE_KEY)
      .then((res) => {
        if (alive && isTheme(res[STORAGE_KEY])) setSaved(res[STORAGE_KEY]);
      })
      .catch(() => {
        /* storage unavailable: keep following the system theme */
      });

    const onChanged = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string,
    ) => {
      if (areaName !== "local" || !changes[STORAGE_KEY]) return;
      const next = changes[STORAGE_KEY].newValue;
      setSaved(isTheme(next) ? next : null);
    };
    chrome.storage.onChanged.addListener(onChanged);

    return () => {
      alive = false;
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, []);

  const theme: Theme = saved ?? system;

  const toggle = useCallback(() => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setSaved(next);
    try {
      void chrome.storage?.local?.set({ [STORAGE_KEY]: next });
    } catch {
      /* not saved, but the theme still changes for this session */
    }
  }, [theme]);

  return { theme, toggle };
};
