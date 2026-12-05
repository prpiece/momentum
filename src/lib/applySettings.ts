import { useEffect } from "react";
import { quadrantHex } from "../domain/color";
import { setDateOrder, setDayEndHour } from "../domain/dates";
import { parseSettings } from "../domain/settings";
import type { Settings } from "../domain/types";
import { useSettings } from "../stores/settings";

const QUADRANT_PROPS = ["--q-do", "--q-schedule", "--q-delegate", "--q-drop"] as const;
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

export type Appearance = Pick<Settings, "theme" | "accent" | "density" | "motion" | "timeFormat" | "dateFormat" | "dayEndHour" | "contrast" | "smartParse" | "matrixColors">;
const contrastQuery = window.matchMedia("(prefers-contrast: more)");

export function apply(s: Appearance) {
  const root = document.documentElement;
  setDateOrder(s.dateFormat, navigator.language); // popups parse and label dates too
  setDayEndHour(s.dayEndHour);
  root.dataset.contrast = s.contrast === "high" || (s.contrast === "system" && contrastQuery.matches) ? "high" : "normal";
  const theme = s.theme === "system" ? (darkQuery.matches ? "dark" : "light") : s.theme;
  root.dataset.theme = theme;
  // A picked quadrant colour replaces the theme default with that preset's colour for this theme (D85, D198).
  s.matrixColors.forEach((c, i) => {
    if (c) root.style.setProperty(QUADRANT_PROPS[i], quadrantHex(c, theme));
    else root.style.removeProperty(QUADRANT_PROPS[i]);
  });
  root.dataset.density = s.density;
  root.dataset.motion = s.motion;
  root.dataset.accent = s.accent;
}

const APPEARANCE_KEY = "momentum:appearance";

/** Popup windows can't read the database; they follow the main window's appearance via this snapshot. */
export function readAppearance(): Appearance | null {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    // Same boundary parser as the database copy: unknown fields fall back to defaults.
    return raw ? parseSettings(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** Mirrors appearance settings onto <html> and follows the OS theme while set to "system". */
export function useApplySettings() {
  const settings = useSettings((s) => s.settings);
  useEffect(() => {
    apply(settings);
    try {
      const { theme, accent, density, motion, timeFormat, dateFormat, dayEndHour, contrast, smartParse, matrixColors } = settings;
      localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ theme, accent, density, motion, timeFormat, dateFormat, dayEndHour, contrast, smartParse, matrixColors }));
    } catch {
      // Storage unavailable: popups fall back to default appearance.
    }
    const onChange = () => apply(settings);
    if (settings.theme === "system") darkQuery.addEventListener("change", onChange);
    if (settings.contrast === "system") contrastQuery.addEventListener("change", onChange);
    return () => {
      darkQuery.removeEventListener("change", onChange);
      contrastQuery.removeEventListener("change", onChange);
    };
  }, [settings]);
}
