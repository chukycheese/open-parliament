function inferType(def) {
  if (def?.type) return def.type;
  if (typeof def?.default === "number") return "int";
  if (typeof def?.default === "boolean") return "bool";
  return "string";
}

function toAllowedSet(allowed) {
  if (!allowed) return null;
  return allowed instanceof Set ? allowed : new Set(allowed);
}

/**
 * Parse URL query parameters against a declarative filter schema with safe defaults.
 */
export function parseFilterParams(search, schema) {
  const params =
    search instanceof URLSearchParams
      ? search
      : new URLSearchParams(String(search || "").replace(/^\?/, ""));

  const result = {};
  for (const [key, def] of Object.entries(schema ?? {})) {
    const raw = params.get(key);
    if (raw === null) {
      result[key] = def.default;
      continue;
    }

    const type = inferType(def);
    if (type === "int") {
      const parsed = Number.parseInt(raw, 10);
      const valid =
        Number.isFinite(parsed) &&
        String(parsed) === raw.trim() &&
        (def.min == null || parsed >= def.min) &&
        (def.max == null || parsed <= def.max);
      result[key] = valid ? parsed : def.default;
      continue;
    }

    if (type === "bool") {
      if (raw === "1" || raw === "true") result[key] = true;
      else if (raw === "0" || raw === "false") result[key] = false;
      else result[key] = def.default;
      continue;
    }

    const allowedSet = toAllowedSet(def.allowed);
    if (allowedSet && !allowedSet.has(raw)) {
      result[key] = def.default;
    } else {
      result[key] = raw;
    }
  }
  return result;
}

/**
 * Build a minimal query string (omitting keys equal to defaults) while preserving unmanaged params.
 */
export function buildFilterQueryString(state, schema, existingSearch = "") {
  const params =
    existingSearch instanceof URLSearchParams
      ? new URLSearchParams(existingSearch.toString())
      : new URLSearchParams(String(existingSearch || "").replace(/^\?/, ""));

  for (const [key, def] of Object.entries(schema ?? {})) {
    const val = state?.[key];
    const type = inferType(def);
    const isDefault =
      val === undefined ||
      val === null ||
      val === def.default ||
      (type === "string" && String(val) === String(def.default ?? ""));

    if (isDefault) {
      params.delete(key);
    } else if (type === "bool") {
      params.set(key, val ? "1" : "0");
    } else {
      params.set(key, String(val));
    }
  }
  return params.toString();
}

/**
 * Synchronize filter state into window.location using history.replaceState without reloading.
 */
export function syncUrlParams(state, schema) {
  if (typeof window === "undefined") return;
  const search = buildFilterQueryString(state, schema, window.location.search);
  const nextUrl = `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl !== currentUrl) {
    window.history.replaceState(window.history.state, "", nextUrl);
  }
}
