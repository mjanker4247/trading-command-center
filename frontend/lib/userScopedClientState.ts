import type { QueryClient } from "@tanstack/react-query";
import { clearLastPortfolioId } from "./portfolioSelection";
import { resetPortfolioPrefetchState } from "./prefetchPortfolioData";

type SessionLike = { user?: { id?: string | null; email?: string | null } | null } | null | undefined;

export function sessionUserKey(session: SessionLike): string | null {
  const user = session?.user;
  const id = user?.id?.trim();
  if (id) return `id:${id}`;

  const email = user?.email?.trim().toLowerCase();
  return email ? `email:${email}` : null;
}

export function resetUserScopedClientState(queryClient: QueryClient): void {
  resetPortfolioPrefetchState();
  clearLastPortfolioId();
  void queryClient.cancelQueries();
  queryClient.clear();
}
