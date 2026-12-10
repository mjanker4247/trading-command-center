# Tasks

## Active Task

**ID:** `pluggable-news-pipeline`  
**Title:** Pluggable news pipeline & dynamic news-source settings  
**Complexity:** Level 3  
**Phase:** Merged to main — next `/reflect` → `/archive`  
**PR:** [#92](https://github.com/mjanker4247/trading-command-center/pull/92) merged `2026-12-10` (Europe/Berlin) → `39748b3`

### Shipped

- `news_provider_configs` (Alembic `r8s9t0u1v2w3`)
- `app/services/news/*` Finnhub + custom REST/RSS aggregator (Reuters prefer)
- `/api/news-providers` CRUD + test
- Settings → News Sources
- NewsPanel multi-source copy

### Remaining (optional)

5. [ ] Phase 5 TA vendor bridge (explicit follow-up)

### Creative locks (honored)

C1 table · C2 Finnhub+custom · C3 api_keys link · C4 legacy wire shape

## Completed (recent)

- [x] **fix-node22-ebadengine** — [archive](archive/archive-fix-node22-ebadengine.md) — #88
- [x] **update-dependencies** — [archive](archive/archive-update-dependencies.md) — #87
- [x] **news-data-unavailable** — [archive](archive/archive-news-data-unavailable.md) — #86

## Deferred / folded

- **include-reuters-news-source** / #89 — closed; ranking in #92 aggregator
