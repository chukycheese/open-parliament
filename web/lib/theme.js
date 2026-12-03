export const THEME_STORAGE_KEY = "theme";

export const VALID_THEMES = new Set(["light", "dark"]);

/**
 * Normalize a stored theme preference, returning null for missing or invalid values.
 */
export function normalizeStoredTheme(value) {
  return VALID_THEMES.has(value) ? value : null;
}

/**
 * Resolve the effective theme ("light" or "dark") from stored override and OS preference.
 */
export function resolveTheme(stored, prefersDark) {
  return normalizeStoredTheme(stored) ?? (prefersDark ? "dark" : "light");
}

/**
 * Compute the next two-state toggle result:
 * - Toggling to match the current OS preference clears the stored override ("light dark").
 * - Toggling away from the current OS preference pins the explicit override.
 */
export function computeNextTheme(stored, prefersDark) {
  const current = resolveTheme(stored, prefersDark);
  const target = current === "dark" ? "light" : "dark";
  const systemTheme = prefersDark ? "dark" : "light";

  if (target === systemTheme) {
    return { stored: null, resolved: target, colorScheme: "light dark" };
  }
  return { stored: target, resolved: target, colorScheme: target };
}

/**
 * Apply the stored override (or system default when null) to <html> and <meta name="color-scheme">.
 */
export function applyThemeToDocument(stored) {
  if (typeof document === "undefined") return;
  const valid = normalizeStoredTheme(stored);
  if (valid) {
    document.documentElement.setAttribute("data-theme", valid);
  } else {
    document.documentElement.removeAttribute("data-theme");
  }
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.content = valid ?? "light dark";
  }
}

export function readStoredTheme() {
  try {
    return normalizeStoredTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeStoredTheme(stored) {
  const valid = normalizeStoredTheme(stored);
  try {
    if (valid) {
      window.localStorage.setItem(THEME_STORAGE_KEY, valid);
    } else {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors when site data is blocked.
  }
}
