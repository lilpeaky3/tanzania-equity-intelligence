"""The browser's DSE file check and the real importer must agree on every shared case."""
from datetime import UTC, datetime
import json
from pathlib import Path

import pytest

from app.application.market_data.csv_import import (
    EQUITY_COLUMNS, INDEX_COLUMNS, MarketSeriesType, import_dse_csv,
)
from app.domains.market_data.models import MarketDataSource, MarketDataSourceType

from test_synthetic_market_data_import_benchmark import SyntheticBenchmarkStore

SHARED = json.loads(
    (Path(__file__).parents[2] / "web/src/features/data-sources/dse-file-cases.json").read_text("utf-8")
)


class Store(SyntheticBenchmarkStore):
    def add_index_levels(self, rows, batch_id):
        self.accepted.extend(rows)


def test_columns_match_the_importer():
    assert set(SHARED["columns"]["equity_daily_bar"]) == EQUITY_COLUMNS
    assert set(SHARED["columns"]["index_daily_level"]) == INDEX_COLUMNS


@pytest.mark.parametrize("case", SHARED["cases"], ids=lambda case: case["name"])
def test_importer_agrees_with_the_browser_check(case):
    store = Store()
    store.source = MarketDataSource(
        source_code="DSE_OFFICIAL", display_name="DSE", source_type=MarketDataSourceType.EXCHANGE
    )
    result = import_dse_csv(
        store,
        source_code="DSE_OFFICIAL",
        series_type=MarketSeriesType(case["kind"]),
        filename="sample.csv",
        content=case["csv"].encode("utf-8"),
        imported_by="test",
        imported_at=datetime(2027, 1, 5, tzinfo=UTC),
    )
    assert (len(result.accepted), len(result.quarantined), result.duplicates) == (
        case["good"], case["problems"], case["repeated"],
    )
