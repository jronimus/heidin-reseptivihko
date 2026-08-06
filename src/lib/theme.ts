import type { ThemePreference } from "../types";

const storageKey = "heidin-reseptivihko:theme";

export function normalizeThemePreference(value: unknown): ThemePreference {
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}

export function resolveTheme(preference: ThemePreference, systemDark: boolean): "light" | "dark" {
  return preference === "system" ? (systemDark ? "dark" : "light") : preference;
}

export function storedThemePreference(): ThemePreference {
  try { return normalizeThemePreference(window.localStorage.getItem(storageKey)); }
  catch { return "system"; }
}

export function applyTheme(preference: ThemePreference): void {
  const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  const resolved = resolveTheme(preference, systemDark);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute("content", resolved === "dark" ? "#181514" : "#6d2f36");
  try { window.localStorage.setItem(storageKey, preference); } catch { /* The database remains the source of truth. */ }
}

export function watchTheme(preference: ThemePreference): () => void {
  applyTheme(preference);
  if (preference !== "system" || !window.matchMedia) return () => undefined;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const update = () => applyTheme("system");
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}
