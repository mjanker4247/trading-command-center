# Creative: Pluggable news pipeline & dynamic settings

**Task:** pluggable-news-pipeline  
**Date:** 2026-11-10 (Europe/Berlin)  
**Phases:** C1 Config storage · C2 v1 provider set · C3 Custom secrets · C4 Portfolio response contract

---

## 📌 CREATIVE PHASE START: C1 — Config storage

### 1️⃣ PROBLEM

Need durable enable/priority/limit/endpoint config for news providers without inventing a second secrets store or overloading Kalman `AppSettings`.

**Requirements:** Queryable per provider; Alembic-friendly; admin-updatable; supports many custom sources; works with existing Postgres.

**Constraints:** YAGNI; reuse `api_keys` for secrets; no SQLite; no `.env` as runtime source of truth.

### 2️⃣ OPTIONS

- **A: Dedicated `news_provider_configs` table** — one row per provider (builtin + custom).
- **B: JSON/JSONB blob on `settings`** — single row map of provider_id → config.
- **C: Extend `api_keys` only** — encode toggles into `capabilities` / new columns on keys.

### 3️⃣ ANALYSIS

| Criterion | A table | B JSON blob | C api_keys-only |
|---|---|---|---|
| Custom N sources | ⭐⭐⭐⭐⭐ | ⭐⭐⭐ | ⭐ (keys ≠ RSS) |
| Partial updates / indexes | ⭐⭐⭐⭐⭐ | ⭐⭐ | ⭐⭐ |
| Matches AgentFloor ORM style | ⭐⭐⭐⭐⭐ | ⭐⭐⭐ | ⭐⭐ |
| Secret separation | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐ | ⭐ (conflates) |
| YAGNI / migrate cost | ⭐⭐⭐ | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐ |

**Insights:** Blob is tempting for speed but fights CRUD for custom sources and unique constraints. Stuffing news toggles into `api_keys` breaks yfinance (no key) and RSS. Table mirrors `llm_provider_catalog`-style first-class rows.

### 4️⃣ DECISION

**Selected: Option A — `news_provider_configs` table**

**Rationale:** Clean CRUD for custom REST/RSS; builtins as seeded rows; secrets stay in `api_keys` via optional `api_key_provider` FK/string link.

### 5️⃣ IMPLEMENTATION NOTES

- Alembic migration seeds: `finnhub` (enabled, priority 10), `yfinance` (disabled in v1 — see C2), `alpha_vantage` (disabled).
- Unique(`provider_id`); custom ids `custom_<slug>`.
- `extra` JSONB for non-secret headers template / JSON list path / RSS field hints.
- Do **not** put raw tokens in `extra`.

**VERIFICATION:** [x] Problem [x] Options [x] Decision [x] Impl notes

---

📌 CREATIVE PHASE END: C1

---

## 📌 CREATIVE PHASE START: C2 — v1 portfolio provider set

### 1️⃣ PROBLEM

Which providers feed portfolio NewsPanel in the first shippable slice?

**Requirements:** Reliable articles for holdings; Settings toggles real; custom REST/RSS demonstrable; avoid dual-path flakiness.

**Constraints:** Finnhub already powers panel; yfinance news historically brittle (floor tests exist); TA path stays separate until Phase 5.

### 2️⃣ OPTIONS

- **A: Finnhub + custom only** — builtins beyond Finnhub registered but disabled/hidden until Phase 2b.
- **B: Finnhub + yfinance + AV + custom** — full matrix in v1 UI.
- **C: Finnhub only (no custom)** — abstraction only, custom deferred.

### 3️⃣ ANALYSIS

| Criterion | A FH+custom | B Full matrix | C FH-only |
|---|---|---|---|
| Delivers brief’s custom sources | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐⭐ | ⭐ |
| Reliability / support load | ⭐⭐⭐⭐⭐ | ⭐⭐ | ⭐⭐⭐⭐⭐ |
| Proves aggregator value | ⭐⭐⭐⭐ | ⭐⭐⭐⭐⭐ | ⭐⭐ |
| Settings UX clarity | ⭐⭐⭐⭐⭐ | ⭐⭐⭐ | ⭐⭐⭐⭐ |
| YAGNI | ⭐⭐⭐⭐ | ⭐⭐ | ⭐⭐⭐ |

**Insights:** Full matrix duplicates TA vendors into portfolio without product need and inherits yfinance breakage into the UI. Custom REST/RSS is the actual new capability. Seed AV/yfinance rows disabled for later enable without another migration.

### 4️⃣ DECISION

**Selected: Option A — Finnhub + custom REST/RSS in v1**

**Rationale:** Ships multi-source aggregator where it matters (custom), keeps Finnhub as default quality path, seeds other builtins disabled for Phase 2b/5.

### 5️⃣ IMPLEMENTATION NOTES

- UI lists: Finnhub (toggle/limit) + custom cards + “Add custom source”.
- Hidden/disabled seeded: `yfinance`, `alpha_vantage` (show only if `?advanced` or later flag — default **omit from UI** until enabled in code flag `NEWS_SHOW_EXPERIMENTAL_BUILTINS`).
- Aggregator ranking: `(priority ASC, is_reuters DESC, published_at DESC)`.
- Merge #89 helpers into aggregator.

**VERIFICATION:** [x] Problem [x] Options [x] Decision [x] Impl notes

---

📌 CREATIVE PHASE END: C2

---

## 📌 CREATIVE PHASE START: C3 — Custom source secrets

### 1️⃣ PROBLEM

Custom REST may need `Authorization` / API token; RSS rarely needs auth. Must not fork encryption.

**Requirements:** Masked in API; testable; deletable with source; works with existing `encrypt_key`.

**Constraints:** `api_keys.provider` is globally unique string; admin-only writes today.

### 2️⃣ OPTIONS

- **A: Link to `api_keys`** — `news_provider_configs.api_key_provider` = `news_custom_<uuid>`; upsert key via same crypto path.
- **B: Encrypted column on config row** — `encrypted_token` on `news_provider_configs`.
- **C: Headers-only plaintext in `extra`** — no secrets support v1.

### 3️⃣ ANALYSIS

| Criterion | A api_keys link | B column | C none |
|---|---|---|---|
| Reuse crypto / mask / validate patterns | ⭐⭐⭐⭐⭐ | ⭐⭐ | n/a |
| Cascade delete clarity | ⭐⭐⭐ (explicit) | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐⭐ |
| Provider uniqueness fit | ⭐⭐⭐⭐ | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐⭐ |
| YAGNI | ⭐⭐⭐⭐ | ⭐⭐⭐ | ⭐⭐ |

**Insights:** One crypto path beats a second encrypt field. On custom delete, delete linked `api_keys` row if `provider` starts with `news_custom_`.

### 4️⃣ DECISION

**Selected: Option A — `api_keys` link**

**Rationale:** Matches Data Providers; test endpoint can decrypt via existing helpers; no second secret schema.

### 5️⃣ IMPLEMENTATION NOTES

- Column: `api_key_provider: str | None` (nullable FK-by-convention to `api_keys.provider`).
- On `POST .../custom` with token: create `ApiKey(provider=f"news_custom_{id.hex}")`.
- Non-secret header names may live in `extra.headers` (values that look like secrets rejected — tokens only via api_keys).
- RSS: `api_key_provider` null by default.

**VERIFICATION:** [x] Problem [x] Options [x] Decision [x] Impl notes

---

📌 CREATIVE PHASE END: C3

---

## 📌 CREATIVE PHASE START: C4 — Portfolio news response contract

### 1️⃣ PROBLEM

NewsPanel expects `{ headline, summary, url, source, datetime, image, ticker }`. Aggregator wants `StandardizedArticle`. Breaking FE in Phase 2 is unnecessary.

### 2️⃣ OPTIONS

- **A: Adapter at router** — internal StandardizedArticle; HTTP keeps legacy shape (+ optional `provider_id`).
- **B: Break FE now** — rename fields to title/content/published_at.
- **C: Dual payload** — both shapes.

### 3️⃣ ANALYSIS

A wins on YAGNI and ships aggregator without FE churn; add `provider_id` optional for future badge. B couples phases. C is waste.

### 4️⃣ DECISION

**Selected: Option A — legacy wire shape + optional `provider_id`**

### 5️⃣ IMPLEMENTATION NOTES

```python
{
  "ticker": a.ticker,
  "datetime": int(a.published_at.timestamp()) if a.published_at else 0,
  "headline": a.title,
  "summary": (a.content or "")[:300],
  "url": a.url,
  "source": a.source,
  "image": a.image or "",
  "provider_id": a.provider_id,  # new, optional for UI
}
```

NewsPanel may show provider/source emphasis (Reuters) without requiring provider_id in v1 UI.

**VERIFICATION:** [x] Problem [x] Options [x] Decision [x] Impl notes

---

📌 CREATIVE PHASE END: C4

---

## Locked decisions summary

| ID | Decision |
|---|---|
| C1 | `news_provider_configs` table (not settings JSON blob) |
| C2 | v1 = Finnhub + custom REST/RSS; seed AV/yfinance disabled/hidden |
| C3 | Custom secrets via linked `api_keys` (`news_custom_<id>`) |
| C4 | Keep NewsPanel wire shape; map from StandardizedArticle; add optional `provider_id` |

**Next:** `/build` — Phase 1 schema + Phase 2 Finnhub provider + aggregator + custom stubs; Phase 3–4 UI/endpoints; Phase 0 merge #89 when convenient.
