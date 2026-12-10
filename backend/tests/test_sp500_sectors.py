import pytest

pytestmark = pytest.mark.unit

from app.services.sp500_sectors import normalize_sector, SECTOR_LEADERS, SP500_SECTOR_WEIGHTS


def test_normalize_sector_maps_yfinance_labels():
    assert normalize_sector("Financial Services") == "Financials"
    assert normalize_sector("Consumer Cyclical") == "Consumer Discretionary"
    assert normalize_sector("Consumer Defensive") == "Consumer Staples"
    assert normalize_sector("Basic Materials") == "Materials"


def test_normalize_sector_passthrough_gics_names():
    assert normalize_sector("Technology") == "Technology"
    assert normalize_sector("Healthcare") == "Healthcare"


def test_sector_weights_sum_to_one_and_match_2026_12_10_leaders():
    assert sum(SP500_SECTOR_WEIGHTS.values()) == pytest.approx(1.0, abs=1e-9)
    assert SP500_SECTOR_WEIGHTS["Technology"] == pytest.approx(0.3321)
    assert SECTOR_LEADERS["Technology"][0] == "NVDA"
    assert SECTOR_LEADERS["Financials"][:3] == ["BRK-B", "JPM", "V"]
    assert SECTOR_LEADERS["Healthcare"][0] == "LLY"
    for leaders in SECTOR_LEADERS.values():
        assert len(leaders) >= 3


def test_normalized_sectors_have_sp500_weights_and_leaders():
    for alias, canonical in [
        ("Financial Services", "Financials"),
        ("Consumer Cyclical", "Consumer Discretionary"),
    ]:
        assert normalize_sector(alias) == canonical
        assert canonical in SP500_SECTOR_WEIGHTS
        assert canonical in SECTOR_LEADERS
