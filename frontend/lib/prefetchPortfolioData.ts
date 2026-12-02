import type { QueryClient, QueryKey } from "@tanstack/react-query";
import {
  listPortfolios,
  getPortfolioCurrent,
  getPortfolioFundamentals,
  getPortfolioRegime,
  getPortfolioWave,
  getPortfolioTrimSignals,
  getBehavioralAlerts,
  getAppSettings,
  getPortfolioNews,
  getPortfolioEarnings,
  getMarketTrending,
  getMarketMovers,
  getMarketSectors,
} from "@/lib/api";
import {
  portfolioQueryKeys,
  marketQueryKeys,
  MARKET_STALE_TIMES,
  PORTFOLIO_NEWS_DAYS,
  PORTFOLIO_EARNINGS_DAYS_AHEAD,
} from "@/lib/portfolioQueries";
import { getLastPortfolioId, resolvePortfolioId } from "@/lib/portfolioSelection";

let prefetchInFlight: Promise<void> | null = null;
let prefetchGeneration = 0;

export function resetPortfolioPrefetchState(): void {
  prefetchGeneration += 1;
  prefetchInFlight = null;
}

async function cacheIfCurrent<T>(
  queryClient: QueryClient,
  generation: number,
  queryKey: QueryKey,
  queryFn: () => Promise<T>
): Promise<T | undefined> {
  if (generation !== prefetchGeneration) return undefined;
  try {
    const data = await queryFn();
    if (generation === prefetchGeneration) {
      queryClient.setQueryData(queryKey, data);
      return data;
    }
  } catch {
    // Prefetch is opportunistic; page-level queries surface errors.
  }
  return undefined;
}

export async function prefetchMarketData(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.prefetchQuery({
      queryKey: marketQueryKeys.trending,
      queryFn: getMarketTrending,
      staleTime: MARKET_STALE_TIMES.trending,
    }),
    queryClient.prefetchQuery({
      queryKey: marketQueryKeys.movers,
      queryFn: getMarketMovers,
      staleTime: MARKET_STALE_TIMES.movers,
    }),
    queryClient.prefetchQuery({
      queryKey: marketQueryKeys.sectors,
      queryFn: getMarketSectors,
      staleTime: MARKET_STALE_TIMES.sectors,
    }),
  ]);
}

export async function prefetchPortfolioTabData(
  queryClient: QueryClient,
  portfolioId: string,
  options: { includeEarnings?: boolean } = {}
): Promise<void> {
  const generation = prefetchGeneration;
  const includeEarnings = options.includeEarnings !== false;
  const prefetches: Array<Promise<void>> = [
    cacheIfCurrent(
      queryClient,
      generation,
      portfolioQueryKeys.news(portfolioId),
      () => getPortfolioNews(portfolioId, PORTFOLIO_NEWS_DAYS)
    ).then(() => undefined),
    prefetchMarketData(queryClient),
  ];

  if (includeEarnings) {
    prefetches.push(
      cacheIfCurrent(
        queryClient,
        generation,
        portfolioQueryKeys.earnings(portfolioId),
        () => getPortfolioEarnings(portfolioId, PORTFOLIO_EARNINGS_DAYS_AHEAD)
      ).then(() => undefined)
    );
  }

  await Promise.all(prefetches);
}

export async function prefetchPortfolioData(queryClient: QueryClient): Promise<void> {
  if (prefetchInFlight) return prefetchInFlight;

  const generation = prefetchGeneration;
  prefetchInFlight = runPrefetch(queryClient, generation).finally(() => {
    if (generation === prefetchGeneration) prefetchInFlight = null;
  });
  return prefetchInFlight;
}

/** Post-login warmup: market data first, then portfolio cache when available. */
export async function prefetchAppData(queryClient: QueryClient): Promise<void> {
  void prefetchMarketData(queryClient);
  return prefetchPortfolioData(queryClient);
}

async function runPrefetch(queryClient: QueryClient, generation: number): Promise<void> {
  const portfolios = await cacheIfCurrent(
    queryClient,
    generation,
    portfolioQueryKeys.list,
    listPortfolios
  ) ?? [];
  if (generation !== prefetchGeneration) return;

  const portfolioId = resolvePortfolioId(portfolios, getLastPortfolioId());
  if (!portfolioId) {
    await prefetchMarketData(queryClient);
    return;
  }

  let markovEnabled = true;
  let waveEnabled = true;
  try {
    const settings = await cacheIfCurrent(queryClient, generation, ["app-settings"], getAppSettings);
    if (settings) {
      markovEnabled = settings.enableMarkovRegime !== false;
      waveEnabled = settings.enableElliottWave !== false;
    }
  } catch {
    // Prefetch enrichment with defaults when settings are unavailable.
  }
  if (generation !== prefetchGeneration) return;

  const prefetches: Array<Promise<void>> = [
    cacheIfCurrent(
      queryClient,
      generation,
      portfolioQueryKeys.current(portfolioId),
      () => getPortfolioCurrent(portfolioId)
    ).then(() => undefined),
    cacheIfCurrent(
      queryClient,
      generation,
      portfolioQueryKeys.fundamentals(portfolioId),
      () => getPortfolioFundamentals(portfolioId)
    ).then(() => undefined),
    cacheIfCurrent(
      queryClient,
      generation,
      portfolioQueryKeys.behavioralAlerts(portfolioId),
      () => getBehavioralAlerts(portfolioId)
    ).then(() => undefined),
    prefetchPortfolioTabData(queryClient, portfolioId),
  ];

  if (markovEnabled) {
    prefetches.push(
      cacheIfCurrent(
        queryClient,
        generation,
        portfolioQueryKeys.regime(portfolioId),
        () => getPortfolioRegime(portfolioId)
      ).then(() => undefined),
      cacheIfCurrent(
        queryClient,
        generation,
        portfolioQueryKeys.trimSignals(portfolioId),
        () => getPortfolioTrimSignals(portfolioId)
      ).then(() => undefined)
    );
  }

  if (waveEnabled) {
    prefetches.push(
      cacheIfCurrent(
        queryClient,
        generation,
        portfolioQueryKeys.wave(portfolioId),
        () => getPortfolioWave(portfolioId)
      ).then(() => undefined)
    );
  }

  await Promise.all(prefetches);
}
