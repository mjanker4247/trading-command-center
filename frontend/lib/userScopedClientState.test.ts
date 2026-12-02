import { test } from "node:test";
import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { resetUserScopedClientState, sessionUserKey } from "./userScopedClientState";

test("sessionUserKey waits for loading sessions", () => {
  assert.equal(sessionUserKey(null, "loading"), null);
});

test("sessionUserKey prefers stable user id then email", () => {
  assert.equal(sessionUserKey({ user: { id: "user-1", email: "a@example.com" } }, "authenticated"), "user-1");
  assert.equal(sessionUserKey({ user: { email: "a@example.com" } }, "authenticated"), "a@example.com");
  assert.equal(sessionUserKey(null, "unauthenticated"), "anonymous");
});

test("resetUserScopedClientState clears cached private query data", () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(["portfolios"], [{ id: "private-portfolio" }]);
  queryClient.setQueryData(["apiKeys"], [{ provider: "openai" }]);

  resetUserScopedClientState(queryClient);

  assert.equal(queryClient.getQueryData(["portfolios"]), undefined);
  assert.equal(queryClient.getQueryData(["apiKeys"]), undefined);
});
