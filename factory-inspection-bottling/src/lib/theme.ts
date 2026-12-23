// Light/dark theme. The choice is kept on this device; "system" follows the OS.
export type ThemeChoice = "light" | "dark" | "system";
const KEY = "factorycheck-theme";
const media = () => window.matchMedia?.("(prefers-color-scheme: dark)");

export function themeChoice(): ThemeChoice {
  const saved = localStorage.getItem(KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
}

export function resolvedTheme(choice = themeChoice()): "light" | "dark" {
  return choice === "system" ? (media()?.matches ? "dark" : "light") : choice;
}

export function applyTheme(choice = themeChoice()) {
  document.documentElement.dataset.theme = resolvedTheme(choice);
}

export function setThemeChoice(choice: ThemeChoice) {
  if (choice === "system") localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, choice);
  applyTheme(choice);
}

// Follow OS changes while the user has not picked a theme.
export function watchSystemTheme() {
  const m = media();
  const listener = () => themeChoice() === "system" && applyTheme();
  m?.addEventListener("change", listener);
  return () => m?.removeEventListener("change", listener);
}
