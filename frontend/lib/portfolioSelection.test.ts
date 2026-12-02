import { test } from "node:test";
import assert from "node:assert/strict";
import { clearLastPortfolioId, getLastPortfolioId, resolvePortfolioId, setLastPortfolioId } from "./portfolioSelection";

const portfolios = [{ id: "a" }, { id: "b" }];

test("resolvePortfolioId returns null for empty list", () => {
  assert.equal(resolvePortfolioId([], "a"), null);
});

test("resolvePortfolioId prefers valid preferred id", () => {
  assert.equal(resolvePortfolioId(portfolios, "b"), "b");
});

test("resolvePortfolioId falls back to first portfolio when preferred is stale", () => {
  assert.equal(resolvePortfolioId(portfolios, "missing"), "a");
});

test("resolvePortfolioId falls back to first portfolio when preferred is null", () => {
  assert.equal(resolvePortfolioId(portfolios, null), "a");
});

test("clearLastPortfolioId removes persisted portfolio selection", () => {
  const store = new Map<string, string>();
  const previousWindow = globalThis.window;
  const previousLocalStorage = globalThis.localStorage;
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  (globalThis as typeof globalThis & { window: unknown }).window = {
    localStorage,
  };
  (globalThis as typeof globalThis & { localStorage: unknown }).localStorage = localStorage;
  try {
    setLastPortfolioId("portfolio-a");
    assert.equal(getLastPortfolioId(), "portfolio-a");
    clearLastPortfolioId();
    assert.equal(getLastPortfolioId(), null);
  } finally {
    (globalThis as typeof globalThis & { window: unknown }).window = previousWindow;
    (globalThis as typeof globalThis & { localStorage: unknown }).localStorage = previousLocalStorage;
  }
});
