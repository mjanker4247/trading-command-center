import { test } from "node:test";
import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { getLastPortfolioId, setLastPortfolioId } from "./portfolioSelection";
import { resetUserScopedClientState, sessionUserKey } from "./userScopedClientState";

type TestGlobal = typeof globalThis & { window?: { localStorage: Storage } };

function installLocalStorage(): () => void {
  const globalRef = globalThis as TestGlobal;
  const previousWindow = globalRef.window;
  const values = new Map<string, string>();
  const localStorage: Storage = {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };

  Object.defineProperty(globalRef, "window", {
    configurable: true,
    value: { localStorage },
  });

  return () => {
    if (previousWindow === undefined) {
      Reflect.deleteProperty(globalRef, "window");
    } else {
      Object.defineProperty(globalRef, "window", {
        configurable: true,
        value: previousWindow,
      });
    }
  };
}

test("sessionUserKey prefers stable user id and falls back to normalized email", () => {
  assert.equal(sessionUserKey({ user: { id: " user-1 ", email: "A@EXAMPLE.COM" } }), "id:user-1");
  assert.equal(sessionUserKey({ user: { email: " A@EXAMPLE.COM " } }), "email:a@example.com");
  assert.equal(sessionUserKey(null), null);
});

test("resetUserScopedClientState clears cached queries and selected portfolio", () => {
  const restoreStorage = installLocalStorage();
  try {
    const queryClient = new QueryClient();
    queryClient.setQueryData(["portfolio-current", "p1"], { value: "private" });
    setLastPortfolioId("p1");

    resetUserScopedClientState(queryClient);

    assert.equal(queryClient.getQueryData(["portfolio-current", "p1"]), undefined);
    assert.equal(getLastPortfolioId(), null);
  } finally {
    restoreStorage();
  }
});
