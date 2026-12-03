import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeNextTheme,
  normalizeStoredTheme,
  resolveTheme,
} from "./theme.js";

describe("theme helpers", () => {
  it("normalizes stored theme values", () => {
    assert.equal(normalizeStoredTheme("light"), "light");
    assert.equal(normalizeStoredTheme("dark"), "dark");
    assert.equal(normalizeStoredTheme("system"), null);
    assert.equal(normalizeStoredTheme(""), null);
    assert.equal(normalizeStoredTheme(null), null);
    assert.equal(normalizeStoredTheme(undefined), null);
  });

  it("resolves effective theme from override or OS preference", () => {
    assert.equal(resolveTheme(null, false), "light");
    assert.equal(resolveTheme(null, true), "dark");
    assert.equal(resolveTheme("dark", false), "dark");
    assert.equal(resolveTheme("light", true), "light");
    assert.equal(resolveTheme("invalid", true), "dark");
  });

  it("follows two-state toggle lifecycle and reverts to system default", () => {
    // System is light: toggling pins "dark"
    const step1 = computeNextTheme(null, false);
    assert.deepEqual(step1, {
      stored: "dark",
      resolved: "dark",
      colorScheme: "dark",
    });

    // OS changes to dark while "dark" is pinned: next toggle switches to "light" (pinned)
    const step2 = computeNextTheme(step1.stored, true);
    assert.deepEqual(step2, {
      stored: "light",
      resolved: "light",
      colorScheme: "light",
    });

    // OS switches back to light while "dark" was pinned: toggling returns to system ("light dark")
    const step3 = computeNextTheme("dark", false);
    assert.deepEqual(step3, {
      stored: null,
      resolved: "light",
      colorScheme: "light dark",
    });

    // System is dark, no override: toggling pins "light"; toggling again reverts to system
    const darkOs1 = computeNextTheme(null, true);
    assert.deepEqual(darkOs1, {
      stored: "light",
      resolved: "light",
      colorScheme: "light",
    });
    const darkOs2 = computeNextTheme(darkOs1.stored, true);
    assert.deepEqual(darkOs2, {
      stored: null,
      resolved: "dark",
      colorScheme: "light dark",
    });
  });
});
