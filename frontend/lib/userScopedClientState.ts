"use client";

import type { QueryClient } from "@tanstack/react-query";
import { clearLastPortfolioId } from "./portfolioSelection";
import { resetPortfolioPrefetchState } from "./prefetchPortfolioData";

type SessionStatus = "authenticated" | "loading" | "unauthenticated";
type SessionLike = {
  user?: {
    id?: string | null;
    email?: string | null;
  } | null;
} | null | undefined;

export function sessionUserKey(session: SessionLike, status: SessionStatus): string | null {
  if (status === "loading") return null;
  if (status !== "authenticated") return "anonymous";
  return session?.user?.id ?? session?.user?.email ?? "authenticated";
}

export function resetUserScopedClientState(queryClient: QueryClient): void {
  resetPortfolioPrefetchState();
  clearLastPortfolioId();
  void queryClient.cancelQueries();
  queryClient.clear();
}
