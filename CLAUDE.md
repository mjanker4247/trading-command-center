# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

AgentFloor is a web UI wrapping the [TradingAgents](https://github.com/TauricResearch/TradingAgents) Python multi-agent LLM framework. It is **research-only** — no order execution. The stack is FastAPI + async SQLAlchemy 2 + PostgreSQL (backend) and Next.js 16 App Router + NextAuth v4 + TanStack Query v5 + Tailwind CSS v4 (frontend).

---

## Commands

### Backend

```bash
# From monorepo root — TradingAgents is a git submodule
git submodule update --init --recursive

cd backend

# Install (uv manages the virtualenv automatically; path-deps vendor/TradingAgents)
pip install uv && uv sync --group dev --extra markov-hmm

# Run dev server
python -m uvicorn main:app --reload

# Run all tests (requires running Postgres; see docker-compose.dev.yml for the db service)
python -m pytest

# Run a single test file / test
python -m pytest tests/test_auth.py
python -m pytest tests/test_auth.py::test_register_first_user_is_admin

# Database migrations
DATABASE_URL=postgresql://agentfloor:agentfloor@localhost:5433/agentfloor alembic upgrade head
DATABASE_URL=postgresql://agentfloor:agentfloor@localhost:5433/agentfloor alembic revision --autogenerate -m "description"
```

### Frontend

```bash
cd frontend

npm install
npm run dev      # http://localhost:3000
npm run build    # production build (outputs standalone via next.config.mjs output: "standalone")
npm run lint
npx tsc --noEmit # type-check without emitting
```

### Local login

Default local admin (created by `./scripts/dev-stack.sh seed-user`):

| Email | Password | Role |
|---|---|---|
| `dev@example.com` | `devpassword` | admin |

Open http://localhost:3000/login. Details: [docs/local-development.md](docs/local-development.md).

### Full stack (Docker)

```bash
# Copy and fill in secrets first
cp .env.example .env

docker compose -f docker-compose.dev.yml up --build        # starts db, backend, frontend, nginx
docker compose -f docker-compose.dev.yml up db             # just postgres (for local backend dev)
```

Local Postgres from `docker compose -f docker-compose.dev.yml up db` is mapped to **port 5433** (not 5432) to avoid conflicts.

---

## Architecture

### Backend (`backend/`)

`main.py` mounts routers and manages the APScheduler lifespan:

| Prefix | Router | Purpose |
|---|---|---|
| `/auth` | `auth.py` | Register, login, Google OAuth, invite tokens |
| (none) | `runs.py` | Run CRUD, report, compare, performance, outcome |
| `/api-keys` | `api_keys.py` | Encrypted provider key storage |
| `/users` | `users.py` | Profile, team admin |
| `/llm-providers` | `llm_providers.py` | Static model lists + live local server queries (Ollama/vLLM/IONOS) |
| (none) | `watchlist.py` | Watchlist CRUD, schedule management, manual run trigger, scheduler diagnostics (`GET /watchlist/scheduler/jobs`) |
| (none) | `portfolio.py` | Portfolio CRUD, CSV snapshot upload, holding-level add/edit/delete, live price enrichment, CSV export, AI insight generation/listing, Markowitz/Black-Litterman allocation (`GET/POST /portfolio/{id}/optimize`), batch run queuing, Finnhub earnings/fundamentals/news data |
| `/regime` | `regime.py` | Markov regime detection — `GET /regime/{ticker}` returns current regime (Bull/Sideways/Bear), signal, Sharpe, max drawdown, and 3×3 transition matrix |
| (none) | `wave.py` | Elliott Wave + Fibonacci analysis — `GET /wave/{ticker}` (compact summary), `POST /wave/{ticker}/analyze` (full chart payload), `GET /portfolio/{id}/wave` (batch for all holdings) |
| (none) | `market.py` | Market-wide data — `GET /market/trending`, `GET /market/movers`. Sources Yahoo Finance trending list + Finnhub quotes. Requires Finnhub key; returns empty gracefully without one. |
| (none) | `tickers.py` | Batch ticker metadata — `GET /tickers/metadata?symbols=AAPL,MSFT`. Returns company name, sector, logo, exchange, market cap, etc. from Finnhub with a DB cache (`ticker_metadata` table, TTL-based). Up to 50 symbols per request. Also `GET /tickers/{ticker}/valuation` — yfinance-first fair-value corridors (EPS/OCF/FCF median multiples), research-only. |

**Priced-in indicator (frontend):** Pure engines in `frontend/lib/pricedInEngine.ts` — macro `(impliedRate−currentRate)/stepSize` and earnings `(ATM call+put)/S0` (Brenner–Subrahmanyam mean absolute move) vs hist average move. Facade fixtures in `pricedIn.ts`. `PricedInBadge` on Earnings, Confluence, TickerDrawer header, and valuation page. Thresholds ≥80 fully / ≥40 partial / else unpriced (info blue). Fixture inputs until live options/rates feeds.

CORS is restricted to `settings.frontend_url`.

**Markov regime analysis:** `services/markov_service.py` fits a 3-state (Bull/Sideways/Bear) Gaussian HMM on 2 years of daily returns via `hmmlearn` (optional dependency — install with `pip install -e ".[markov-hmm]"`). Returns current regime, directional signal (`bull_prob − bear_prob`, range −1 to +1), walk-forward Sharpe, max drawdown, and the 3×3 transition probability matrix. Results are cached in-process for 1 hour. The endpoint is authenticated (`Depends(get_current_user)`).

**Portfolio allocation (PyPortfolioOpt):** `services/allocation_service.py` optimizes **tradable** holdings (stocks + whole ETFs) with mean-variance (max Sharpe / min volatility) or Black-Litterman via `pyportfolioopt`. Ledoit-Wolf covariance, optional AI-verdict absolute views, `DiscreteAllocation` for integer share targets + BUY/SELL/HOLD. Optional look-through concentration: `etf_lookthrough.py` builds mapping matrix `M` from yfinance FundsData top holdings and injects CVXPY `M @ w ≤ max_concentration` (default 10%) so cluster risk is capped without unpacking ETFs into Σ. Endpoints: `GET/POST /portfolio/{id}/optimize`. Feature flag `enable_portfolio_optimizer` (admin Strategy settings). Research-only — no order execution. See [docs/portfolio-allocation.md](docs/portfolio-allocation.md).

**Auth flow:** `POST /auth/register` — first user gets `admin` role automatically. Subsequent registrations require a valid invite token. `POST /auth/login` returns a JWT. All other routes use `get_current_user` (dependency in `app/dependencies.py`) which validates the Bearer token and loads the `User` row. `POST /auth/invite` generates a signed invite token and emails the link; when SMTP is not configured (empty `settings.smtp_host` in DB) the invite URL is returned in the response body (`invite_url` field) so the admin can copy-paste it.

**Run lifecycle:**
1. `POST /runs` creates a `Run` row and immediately calls `start_run()` from `job_manager.py`.
2. `job_manager.py` wraps `execute_run()` in an `asyncio.Task` and stores it by `run_id`.
3. `trading_agent_runner.py` runs Tauric `stream_run()` in a thread (`asyncio.to_thread`) because TradingAgents is synchronous. Live progress comes from state-chunk deltas (`tauric_live_progress.LiveProgressTracker`, same idea as the CLI live view), not LangChain `on_chain_*` callbacks (those do not surface nested analyst subgraphs reliably). Events go into a `SyncQueue` → asyncio drain → persist `AgentEvent` + WebSocket broadcast. On completion, `record_decision` + `run_rating(final_state)` feed `tauric_run_adapter.py`, which maps the 5-tier rating to AgentFloor `buy`/`sell`/`hold`, parses entry/stop/target from trader/PM markdown, and stores the state dict as `Report.raw_report`.
4. `DELETE /runs/{run_id}` calls `abort_run()` which cancels the asyncio task, triggering `CancelledError` in the runner, which sets status to `aborted`.
5. `GET /runs/{run_id}/report` returns the `Report` row created at completion.
6. On completion, `outcome_service.py` lazily fetches closing prices from Finnhub (`/stock/candle`) at +7d/+14d/+30d/+90d and persists a `RunOutcome` row.

**Elliott Wave analysis (`backend/elliott_wave/`):** Self-contained package vendored into the repo. Entry point is `services/wave_service.py` which wraps the package in async helpers. Architecture: `AnalysisOrchestrator` (top-level) → `SwingDetector` (ZigZag pivots) + `ElliottEngine` (wave labelling) + `FibonacciEngine` (retracement/extension levels) + `SignalEngine` (trade region scoring) + `ChartPayloadService` (Plotly-ready JSON). Results are cached in-process for 4 hours keyed by `ticker:period:interval:profile`. Four analysis profiles: `full_confluence`, `elliott_focused`, `fib_only`, `swing_only`. The `GET /wave/{ticker}` endpoint returns a compact summary (scenario, direction, trade zone, confidence) suitable for badges; `POST /wave/{ticker}/analyze` returns the full chart payload for the `WavePanel` Plotly chart. The portfolio batch endpoint (`GET /portfolio/{id}/wave`) runs summaries concurrently for all holdings via `asyncio.gather` with a semaphore(5) cap.

**Watchlist & Scheduler:** `watchlist.py` router manages per-user watchlists (one per user, auto-created on first access). Each `WatchlistItem` stores ticker, LLM config, and an optional cron expression. `services/scheduler.py` wraps APScheduler 4.x `AsyncScheduler`. On startup it calls `start_in_background()` (required — `__aenter__` alone leaves the scheduler in `RunState.stopped`) then `_reload_jobs()` to register all enabled items. After every watchlist mutation the router calls `reload_jobs()` so changes take effect without restart. Additionally, a system-level daily job (`daily_portfolio_insights`, weekdays 09:15 UTC) calls `_fire_daily_portfolio_insights()`, which picks the first configured LLM provider key and generates a `PortfolioInsight` for every portfolio that has holdings and no insight in the last 12 hours.

**WebSocket:** `ws_manager` (singleton in `websocket_manager.py`) maintains `dict[run_id, list[WebSocket]]`. The WS endpoint at `/ws/runs/{run_id}` loops on `receive_text()` to keep the connection alive; clients send `"ping"` every 30 s.

**Encryption:** API keys are stored encrypted. `services/encryption.py` derives a `Fernet` key from the 64-hex-char `ENCRYPTION_KEY` setting.

**Config:** Process env is in `app/config.py` via pydantic-settings. Env var names: `DATABASE_URL`, `JWT_SECRET`, `ENCRYPTION_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `FRONTEND_URL`. SMTP transport (`smtp_host` / port / user / encrypted password / from / `smtp_start_tls`) is DB-backed on the `settings` singleton — admin `GET/PUT /settings/smtp`, UI **Settings → Email Notifications**. House Traefik compose joins external Docker network `mail` so the backend can reach `smtp-relay:25` (no auth, STARTTLS off). For local inference: `OLLAMA_HOST` (default `http://localhost:11434`) and `VLLM_BASE_URL` (default `http://localhost:8080`) are read via `getattr(settings, ..., default)` — add them to `config.py` if you need to override the defaults.

**TradingAgents version:** TauricResearch `tradingagents` **0.7.x** (pinned submodule tag `v0.7.1`), vendored as git submodule at `vendor/TradingAgents` and path-depended from `backend/pyproject.toml` (`[tool.uv.sources]`). Config is a plain `DEFAULT_CONFIG` dict (not `TradingAgentsConfig`). `propagate()` / `stream_run()` return state plus a 5-tier rating string; AgentFloor keeps its 3-tier API via `services/tauric_run_adapter.py`. Provider wiring (`resolve_provider_runtime`) maps AgentFloor ids onto Tauric clients: `vllm`/`litellm` → `openai_compatible` + `backend_url`; upstream packages without a native `ionos` registry entry also use `openai_compatible` with the IONOS OpenAI base URL + `OPENAI_COMPATIBLE_API_KEY`. Upstream also adds a signed-in `chatgpt` provider (not exposed in AgentFloor UI — needs interactive plan login, not Settings API keys). Legacy `"technical"` analyst selections are still normalised to `"market"` by `app/utils/tradingagents_analysts.py`. Node names from Tauric Title Case are aliased for the live pipeline (`Sentiment Analyst` → `social_analyst`, `Portfolio Manager` → `risk_judge`). Run data vendors are yfinance/SEC/FRED (no Finnhub inside the package); AgentFloor Finnhub remains for portfolio prices and outcomes only. Optional env: `TRADINGAGENTS_RESULTS_DIR`, `TRADINGAGENTS_CACHE_DIR`, `TRADINGAGENTS_MEMORY_LOG_PATH` (Docker sets these under `/data/tradingagents`).

**0.7 known deltas vs AgentFloor:** (1) Tauric in-package memory/backtest settlement scores from the first close *after* the decision date (and across long market closures); AgentFloor `outcome_service` still uses Finnhub closes on calendar +7/+14/+30/+90d — do not treat those grids as the same metric. (2) `REVIEW` ratings map to AgentFloor `hold` for the 3-tier API. (3) `ionos` stays on the `openai_compatible` fallback until upstream registers it natively.

**Tests:** All tests share one event loop (`asyncio_default_test_loop_scope = "session"` in pyproject.toml). The `clean_db` session-scoped autouse fixture in `conftest.py` TRUNCATEs all tables before each test session: `users, runs, agent_events, reports, api_keys, run_outcomes, watchlists, watchlist_items, portfolios, portfolio_snapshots, portfolio_holdings, portfolio_insights`.

### Frontend (`frontend/`)

**Theming:** `next-themes` with a `ThemeToggle` button in the top nav. Semantic CSS tokens defined in `app/globals.css` via Tailwind v4 `@theme` blocks (`--color-background`, `--color-foreground`, etc.). All components use token-based classes (`bg-background`, `text-foreground`) so light/dark switch applies globally without per-component logic. The legacy `tailwind.config.ts` content array pattern is replaced by the PostCSS plugin (`@tailwindcss/postcss`).

**Auth:** NextAuth v4 with `CredentialsProvider` (calls `POST /auth/login` on the backend) and optional `GoogleProvider`. Session strategy is JWT with `maxAge: 24h` (matches backend JWT TTL — prevents stale sessions from causing infinite loading). `middleware.ts` protects all routes except `/login`, `/register`, `/api/auth/**`.

**API client:** `lib/api.ts` exports typed async functions. All calls go through `fetchWithAuth`, which reads the session token from NextAuth and sets `Authorization: Bearer <token>`; on a 401 response it calls `signOut({ callbackUrl: '/login' })` so expired sessions never leave the user on an infinite loading screen. `NEXT_PUBLIC_API_URL` points to the backend (defaults to `http://localhost:8000`).

**WebSocket:** `lib/websocket.ts` exports `useAgentStream(runId, onEvent)`. It connects to `ws://<API_HOST>/ws/runs/{runId}`, sends a ping every 30 s, and auto-reconnects after 2 s on non-1000 close codes.

**Page routing:**
- `/` → redirect to `/runs`
- `/runs` — run history with ticker/status/verdict filters and a stats bar
- `/runs/new` — launch a new run (analyst selection, LLM config, depth)
- `/runs/[id]/live` — live monitor with WebSocket event feed + pipeline status
- `/runs/[id]` — results viewer (verdict, per-analyst tabs, bull/bear debate, outcome price grid, download menu)
- `/runs/compare` — side-by-side comparison of two runs. Entry points: (1) check up to two completed runs on the history page — a banner with "Compare 2 runs →" appears; (2) click "Compare →" on any run detail page — the compare page shows a run picker when only `?a=<id>` is in the URL. Full comparison loads at `?a=<id>&b=<id>`.
- `/runs/performance` — accuracy stats (7d/14d/30d/90d) and outcomes table across all completed runs
- `/watchlist` — ticker watchlist with visual schedule builder; per-item manual run trigger
- `/portfolio` — portfolio manager with primary tabs: **Holdings** (CSV upload, live prices via Finnhub, unrealized P&L, inline row editing, CSV export; stats bar with best/worst performer and stale count; per-row "Watch" button to add to watchlist; expandable ▸ fundamentals strip per holding), **AI Insights** (generate / view AI-powered portfolio briefings — health score, action items, risk alerts, sector exposure), **Allocation** (Markowitz / Black-Litterman target weights vs current holdings via PyPortfolioOpt — research-only), **Earnings** (upcoming earnings calendar for portfolio tickers, 60-day window), and **News** (merged company news feed). Multiple portfolios per user; each portfolio holds versioned snapshots.
- `/settings` — API key management (Finnhub for portfolio prices + outcome tracking; LLM providers including IONOS) + **Email Notifications** SMTP form (admin) + team admin (admin-only). Invite URL is shown inline when SMTP host is empty.
- `/wave/[ticker]` — Elliott Wave + Fibonacci analysis page for a single ticker. Renders the `WavePanel` Plotly chart, `WaveConfirmation` badge, scenario/trade-region panels, and a projection overlay.
- `/tickers/[ticker]/valuation-technicals` — Valuation & Technical Confluence (fair-value corridors via recharts, price technicals via lightweight-charts, forecast CAGR slider, dual event/growth priced-in cards). Deep-linked from Signal Confluence on `/runs/[id]` (`?from=run&runId=`). Research estimates only — not trade advice.

**Export (`lib/export/`):** Three client-side utilities used by `DownloadMenu`:
- `buildMarkdown(run, report)` — assembles a `.md` string covering all report fields (verdict, analyst reports, debate, plan, final decision). Missing fields are silently omitted.
- `parseMdForPdf(text)` — line-by-line Markdown → `MdSegment[]` (h1/h2/h3/bullet/paragraph/blank). Used by `ReportPdf.tsx` to render text inside `@react-pdf/renderer` (which does not accept HTML).
- `ReportDocument` — `@react-pdf/renderer` Document component. Cover page + one section per report field, each starting a new page via `<View break>`. Shared fixed header (AgentFloor | TICKER — date) on every page. Dynamically imported in `DownloadMenu` so the ~400 KB bundle is not loaded until first PDF click.

**Data fetching:** TanStack Query v5 (`useQuery` / `useMutation`). `QueryClient` and `SessionProvider` are set up in `app/providers.tsx`, which wraps `app/layout.tsx`.

**Components (`components/runs/`):** `TraderDecision`, `AnalystReports`, `BullBearDebate`, `DownloadMenu` (JSON/Markdown/PDF dropdown), `ComparisonPanel` (side-by-side run columns with agreement badge), `OutcomeCard` (price grid at +7/14/30/90d, sourced from Finnhub), `PipelinePanel`, `AgentFeed`, `AgentSidebar`, `RunTable` (accepts optional `selectedIds`/`onSelectionChange` for checkbox multi-select; caps at 2 with FIFO replacement; only completed runs are selectable), `RunFilters`, `RunForm` (default provider: `openai`), `StatsBar`, `MarkovConfirmation` (shown on the holdings row — compares AI verdict with Markov regime and renders an agreement/conflict/neutral badge; neutral when verdict is hold or regime is Sideways), `WaveConfirmation` (compact Elliott/Fib badge shown next to ticker — calls `GET /wave/{ticker}` and renders scenario + trade zone).

**Components (`components/wave/`):** `WavePanel` (Plotly chart with OHLCV, swing pivots, wave labels, Fibonacci levels, projection overlay; profile selector), `OverviewBanner` (top-scenario + direction summary), `ScenarioPanel` (ranked scenario list), `TradeRegionsPanel` (entry zones), `ToolOutcomesPanel`, `WaveBadge` (inline pill for use in tables), `WaveConfirmation`, `AnalysisChart`.

**Components (`components/portfolio/`):** `PortfolioSwitcher` (dropdown with create/delete), `PortfolioHeader` (totals bar with upload/export buttons), `UploadDrawer` (drag-drop CSV zone), `HoldingsTable` (inline-editable table — click Edit to modify ticker/shares/avg cost in place, ✕ to delete a row, "+ Add row" to insert a new holding; current price/market value/P&L are read-only; filter bar with search input, signal dropdown, PEG dropdown (undervalued/fair/overvalued/no data), and Regime pill-toggle filter (Bull/Sideways/Bear); per-row "Watch" inline button adds ticker to watchlist with provider/model/depth picker; per-row regime badge shows current regime, signal, and Sharpe — only rendered when regime data is present; ▸ expand toggle (inline with ticker name) shows a fundamentals strip and, when regime data exists, a collapsible 3×3 Markov transition matrix; fundamentals are passed from parent via `fundamentals?: Record<string, FundamentalsData>`; regime data via `regime?: Record<string, RegimeData>`), `InsightsDashboard` (AI insights tab — sidebar history list, generate form with provider/model picker, SVG health-score ring, action item cards, risk alert cards, CSS-bar sector chart, strengths/weaknesses panels; auto-polls every 2 s while an insight is `pending`/`running`), `AllocationPanel` (Allocation tab — objective picker, min/max position caps, optional BL verdict views, current vs target weight table with share deltas), `PortfolioStatsBar` (summary bar above holdings — best/worst performer by unrealized P&L %, buy/sell signal counts, undervalued by PEG count, regime distribution (Bull/Sideways/Bear counts) and average Markov signal across holdings, stale/unanalyzed count, "Analyze All Stale" shortcut button), `EarningsPanel` (Earnings tab — table of upcoming earnings for portfolio tickers via `GET /portfolio/{id}/earnings`; stale tickers highlighted yellow; EPS beat/miss colored green/red; days-away urgency coloring; queries cached 30 min frontend-side), `NewsPanel` (News tab — merged company news for all holdings via `GET /portfolio/{id}/news`; per-ticker color badges, thumbnails, source, relative timestamps; queries cached 15 min frontend-side). The `price_unavailable_reason` field is `"no_finnhub_key"` when no Finnhub key is stored.

**Portfolio data model:** `Portfolio` → `PortfolioSnapshot` → `PortfolioHolding` (cascade delete). Each upload creates a new snapshot. Holding-level endpoints (`POST/PATCH/DELETE /portfolio/{id}/holdings/{holding_id}`) mutate the latest snapshot and keep `row_count` in sync. Prices are fetched concurrently via `asyncio.gather` and cached in-process for 1 hour.

**Portfolio Insights:** `Portfolio` also has a one-to-many `insights` relationship to `PortfolioInsight` (cascade delete). Each `PortfolioInsight` row has `status` (`pending`→`running`→`completed`/`failed`), `trigger` (`manual`/`scheduled`), LLM provider/model, and JSONB output fields: `health_score` (1–10 int), `overall_stance` (`bullish`/`bearish`/`neutral`/`mixed`), `summary`, `action_items`, `risk_alerts`, `sector_analysis`, `strengths`, `weaknesses`, and `holdings_snapshot` (prices/P&L captured at generation time). The `portfolio_insight_runner.py` service: fetches live prices (reuses Finnhub cache), fetches sector data from Finnhub `/stock/profile2` (24 h in-process cache), collects last run verdicts from the DB, optionally injects Markov regime + Markowitz allocation context into the prompt, builds a structured JSON prompt, calls the provider API directly via httpx (OpenAI → `api.openai.com`; Anthropic → `api.anthropic.com`; Google → `generativelanguage.googleapis.com`; Ollama/vLLM → local base URL), and parses/persists the result. Concurrency guard: only one insight per portfolio can be `pending` or `running` at a time (returns 409 if attempted). Endpoints: `POST /portfolio/{id}/insights/generate` (202), `GET /portfolio/{id}/insights/latest`, `GET /portfolio/{id}/insights`, `GET /portfolio/{id}/insights/{insight_id}`.

**Portfolio supplementary endpoints (all on `/portfolio/{portfolio_id}/`):**
- `GET/POST /optimize` — Markowitz / Black-Litterman allocation for current holdings (`objective`, `min_pos`, `max_pos`, `use_verdict_views`, `lookback_days`). 404 when `enable_portfolio_optimizer` is false.
- `POST /runs/batch` — queues analysis `Run` rows for holdings whose last analysis is older than `staleness_days` (default 7) or never analyzed. Accepts `llm_provider`, `llm_model`, `depth`. Returns `{ queued: [...tickers], skipped: [...tickers], message }`.
- `GET /earnings?days_ahead=30` — fetches upcoming earnings from Finnhub `/calendar/earnings` for all holding tickers concurrently; returns events sorted by date. In-process cache: 6 hours per ticker.
- `GET /fundamentals` — fetches key metrics from Finnhub `/stock/metric?metric=all` for all holding tickers concurrently; returns `{ ticker: { pe_ratio, beta, week52_high, week52_low, dividend_yield, eps_ttm, market_cap } }`. In-process cache: 6 hours per ticker.
- `GET /news?days=7` — fetches company news from Finnhub `/company-news` for all holding tickers concurrently; merges and sorts by `datetime` descending; limited to 40 articles. In-process cache: 1 hour per ticker.

Earnings, fundamentals, and news require a Finnhub key and return empty results gracefully if none is configured. `/optimize` uses Finnhub (or yfinance fallback) prices plus yfinance history and does not require Finnhub to run.

### Deployment

`docker-compose.prod.yml` runs four services: `db` (postgres:16), `backend`, `frontend`, `nginx`. Default images are `ghcr.io/mjanker4247/agentfloor-backend:latest` and `ghcr.io/mjanker4247/agentfloor-frontend:latest` (`BACKEND_IMAGE` / `FRONTEND_IMAGE` override). `docker-compose.dev.yml` builds the app locally and also includes Adminer. The backend waits for the `db` healthcheck before starting and runs `alembic upgrade head` from `backend/start.sh`. Nginx reverse-proxies `/api/` → backend, `/ws/` → backend (with WebSocket upgrade headers), and everything else → frontend.

House deploy (this folder, [https://agent.ululuu.de](https://agent.ululuu.de)): gitignored `docker-compose.yml` builds locally, joins external Docker network `proxy`, and does not publish a host port. Traefik HTTPS middlewares are `default-security-headers@file,gzip@file` (app login — do not add `chain-oauth`). Rebuild with `docker compose up -d --build`. Committed template `docker-compose.traefik.yml` is the same shape with `${TRAEFIK_HOST}` and attaches `backend` to external network `mail` for `smtp-relay:25`. The bare prod stack listens on HTTP port 80.
