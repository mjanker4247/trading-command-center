# S&P 500 sector weights as member market-cap shares (not float-adjusted index weights).
# As of 2026-12-10. Source: History of Market GICS roster
# https://historyofmarket.com/api/sp500/sectors.json (CC BY 4.0). Update quarterly.
SP500_SECTOR_WEIGHTS: dict[str, float] = {
    "Technology": 0.3321,
    "Financials": 0.1307,
    "Healthcare": 0.1040,
    "Consumer Discretionary": 0.1032,
    "Communication Services": 0.0973,
    "Industrials": 0.0828,
    "Consumer Staples": 0.0585,
    "Energy": 0.0346,
    "Utilities": 0.0207,
    "Real Estate": 0.0189,
    "Materials": 0.0172,
}

# Representative sector leaders used when a sector is underweight.
# Top three follow the 2026-12-10 cap-share roster; the rest stay as the
# next names already used here, in the same cap order.
SECTOR_LEADERS: dict[str, list[str]] = {
    "Healthcare": ["LLY", "UNH", "JNJ", "ABBV", "MRK"],
    "Financials": ["BRK-B", "JPM", "V", "BAC", "WFC"],
    "Energy": ["XOM", "CVX", "COP", "SLB", "EOG"],
    "Utilities": ["NEE", "SO", "DUK", "AEP", "SRE"],
    "Materials": ["LIN", "SHW", "ECL", "APD", "NEM"],
    "Real Estate": ["PLD", "AMT", "EQIX", "CCI", "SPG"],
    "Consumer Staples": ["WMT", "COST", "PG", "KO", "PEP"],
    "Industrials": ["GE", "CAT", "RTX", "HON", "UPS"],
    "Communication Services": ["GOOGL", "META", "NFLX", "DIS", "T"],
    "Consumer Discretionary": ["AMZN", "TSLA", "HD", "MCD", "NKE"],
    "Technology": ["NVDA", "AAPL", "MSFT", "AVGO", "ORCL"],
}

# yfinance / Finnhub label → GICS sector keys used above.
SECTOR_ALIASES: dict[str, str] = {
    "Financial Services": "Financials",
    "Consumer Cyclical": "Consumer Discretionary",
    "Consumer Defensive": "Consumer Staples",
    "Basic Materials": "Materials",
    "Communication": "Communication Services",
}


def normalize_sector(sector: str | None) -> str | None:
    if not sector:
        return None
    cleaned = sector.strip()
    if not cleaned:
        return None
    return SECTOR_ALIASES.get(cleaned, cleaned)
