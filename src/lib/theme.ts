import { useLayoutEffect } from "react";

export type ThemePref = "light" | "dark" | "system";

const KEY = "breadboard.theme";

export function getThemePref(): ThemePref {
  const v = localStorage.getItem(KEY);
  return v === "light" || v === "dark" ? v : "system";
}

export function resolveTheme(
  pref: ThemePref,
  systemDark: boolean,
): "light" | "dark" {
  return pref === "system" ? (systemDark ? "dark" : "light") : pref;
}

/** How many pages on screen are only ever light. */
let lightOnly = 0;

function apply(pref: ThemePref): void {
  const systemDark =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.classList.toggle(
    "dark",
    !lightOnly && resolveTheme(pref, systemDark) === "dark",
  );
  // A phone's browser bar follows the page: its dark colour is only for the dark theme.
  document
    .querySelector('meta[name="theme-color"][media*="dark"]')
    ?.setAttribute("content", lightOnly ? "#ffffff" : "#0e0e0e");
}

export function setThemePref(pref: ThemePref): void {
  if (pref === "system") localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, pref);
  apply(pref);
}

/** Keeps the page light while it is shown, whatever the visitor's theme, and gives them theirs back after. */
export function useLightOnly(): void {
  useLayoutEffect(() => {
    lightOnly += 1;
    apply(getThemePref());
    return () => {
      lightOnly -= 1;
      apply(getThemePref());
    };
  }, []);
}

/** Apply on boot and track OS changes while pref is "system". */
export function initTheme(): () => void {
  apply(getThemePref());
  if (typeof window.matchMedia !== "function") return () => {};
  const mql = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => {
    if (getThemePref() === "system") apply("system");
  };
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}
