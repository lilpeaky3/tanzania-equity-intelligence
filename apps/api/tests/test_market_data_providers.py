from contextlib import nullcontext
from datetime import date, datetime, timezone
from decimal import Decimal

import pytest
import httpx
from pydantic import ValidationError

from app.domains.governance.evidence import SourceRightsStatus
from app.domains.market_data.models import (
    EquityDailyBar,
    MarketDataSource,
    MarketDataSourceType,
)
from app.domains.market_data.providers import (
    DailyBarBatch,
    DailyBarQuery,
    MarketDataProviderNotFound,
    MarketDataProviderRegistry,
    fetch_authorized_daily_bars,
)
from app.domains.market_data.validation import MarketDataInputError

NOW = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)


class FakeProvider:
    source_code = "DSE_OFFICIAL"

    def __init__(self, records, response_source_code=None):
        self.records = records
        self.response_source_code = response_source_code or self.source_code
        self.calls = 0

    def fetch_daily_bars(self, query):
        self.calls += 1
        return DailyBarBatch(
            source_code=self.response_source_code,
            fetched_at=NOW,
            request_reference="fixture-request-001",
            records=tuple(self.records),
        )


def make_source(**overrides):
    values = {
        "source_code": "DSE_OFFICIAL",
        "display_name": "DSE (synthetic test fixture only)",
        "source_type": MarketDataSourceType.EXCHANGE,
        "rights_status": SourceRightsStatus.PERMITTED,
        "terms_version": "test-fixture-only",
        "terms_url": "https://example.org/terms",
        "rights_reviewed_at": NOW,
        "agreement_reference": "TEST-AGREEMENT",
        "rights_approved_by": "test reviewer",
        "rights_expires_at": datetime(2099, 1, 1, tzinfo=timezone.utc),
        "permitted_uses": ("academic_research",),
    }
    values.update(overrides)
    return MarketDataSource(**values)


def make_bar(source, **overrides):
    values = {
        "instrument_code": "TEST",
        "trade_date": date(2026, 12, 4),
        "open_price": Decimal("100"),
        "high_price": Decimal("110"),
        "low_price": Decimal("90"),
        "close_price": Decimal("105"),
        "volume": Decimal("10"),
        "turnover": Decimal("1050"),
        "deal_count": 1,
        "currency_code": "TZS",
        "source_id": source.id,
        "source_record_reference": "synthetic-fixture/001",
        "captured_at": NOW,
    }
    values.update(overrides)
    return EquityDailyBar(**values)


def make_query():
    return DailyBarQuery(
        instrument_code="TEST",
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 7),
    )


def test_registry_resolves_only_explicitly_registered_source():
    registry = MarketDataProviderRegistry()
    provider = FakeProvider([])
    registry.register(provider)
    assert registry.get("DSE_OFFICIAL") is provider
    assert registry.source_codes == ("DSE_OFFICIAL",)
    with pytest.raises(MarketDataProviderNotFound):
        registry.get("UNREGISTERED_SOURCE")


def test_registry_rejects_duplicate_source_provider():
    registry = MarketDataProviderRegistry()
    registry.register(FakeProvider([]))
    with pytest.raises(ValueError, match="already registered"):
        registry.register(FakeProvider([]))


def test_authorized_fetch_preserves_provider_and_request_provenance():
    source = make_source()
    provider = FakeProvider([make_bar(source)])
    registry = MarketDataProviderRegistry()
    registry.register(provider)
    batch = fetch_authorized_daily_bars(
        registry, make_query(), source, use_case="academic_research"
    )
    assert batch.source_code == "DSE_OFFICIAL"
    assert batch.request_reference == "fixture-request-001"
    assert batch.records[0].close_price == Decimal("105")
    assert provider.calls == 1


def test_dse_http_adapter_requires_explicit_credentials():
    from app.application.market_data.dse_provider import (
        DSEMarketDataProvider,
        DSEProviderConfigurationError,
    )

    provider = DSEMarketDataProvider(
        base_url="",
        api_key="",
        source=make_source(),
    )
    assert provider.is_configured() is False
    with pytest.raises(DSEProviderConfigurationError, match="TEI_DSE"):
        provider.fetch_daily_bars(make_query())


def test_dse_http_adapter_normalizes_and_provenance_checks_a_response():
    from app.application.market_data.dse_provider import DSEMarketDataProvider

    source = make_source()

    def handler(request):
        assert request.url.params["instrument_code"] == "TEST"
        assert request.headers["authorization"] == "Bearer test-token"
        return httpx.Response(
            200,
            json={
                "records": [{
                    "tradeDate": "2026-12-04",
                    "symbol": "TEST",
                    "open": "100",
                    "high": "110",
                    "low": "90",
                    "close": "105",
                    "volume": "10",
                    "turnover": "1050",
                    "deals": 1,
                    "currency": "TZS",
                    "id": "dse/row/001",
                }]
            },
        )

    transport = httpx.MockTransport(handler)
    provider = DSEMarketDataProvider(
        base_url="https://licensed-dse.example",
        api_key="test-token",
        source=source,
        retries=0,
        transport=transport,
    )
    batch = provider.fetch_daily_bars(make_query())

    assert batch.source_code == "DSE_OFFICIAL"
    assert batch.records[0].instrument_code == "TEST"
    assert batch.records[0].close_price == Decimal("105")
    assert batch.records[0].source_record_reference == "dse/row/001"
    assert provider.last_raw_payload["records"][0]["id"] == "dse/row/001"


def test_dse_http_adapter_rejects_malformed_response():
    from app.application.market_data.dse_provider import (
        DSEMarketDataProvider,
        DSEProviderResponseError,
    )

    source = make_source()

    def handler(request):
        return httpx.Response(200, json={"records": [{"symbol": "TEST"}]})

    provider = DSEMarketDataProvider(
        base_url="https://licensed-dse.example",
        api_key="test-token",
        source=source,
        retries=0,
        transport=httpx.MockTransport(handler),
    )
    with pytest.raises(DSEProviderResponseError, match="normalized validation"):
        provider.fetch_daily_bars(make_query())


def test_unapproved_source_is_blocked_before_provider_is_contacted():
    source = make_source(
        rights_status=SourceRightsStatus.UNASSESSED,
        terms_version=None,
        terms_url=None,
        rights_reviewed_at=None,
        permitted_uses=(),
    )
    provider = FakeProvider([make_bar(source)])
    registry = MarketDataProviderRegistry()
    registry.register(provider)
    with pytest.raises(MarketDataInputError, match="must be assessed and permitted"):
        fetch_authorized_daily_bars(
            registry, make_query(), source, use_case="academic_research"
        )
    assert provider.calls == 0


def test_use_case_must_be_permitted_before_provider_is_contacted():
    source = make_source()
    provider = FakeProvider([])
    registry = MarketDataProviderRegistry()
    registry.register(provider)
    with pytest.raises(MarketDataInputError, match="does not include"):
        fetch_authorized_daily_bars(
            registry, make_query(), source, use_case="commercial_distribution"
        )
    assert provider.calls == 0


@pytest.mark.parametrize(
    "changes, message",
    [
        ({"instrument_code": "OTHER"}, "different instrument"),
        ({"trade_date": date(2026, 11, 30)}, "outside the requested date range"),
    ],
)
def test_provider_cannot_return_unrequested_records(changes, message):
    source = make_source()
    provider = FakeProvider([make_bar(source, **changes)])
    registry = MarketDataProviderRegistry()
    registry.register(provider)
    with pytest.raises(ValueError, match=message):
        fetch_authorized_daily_bars(
            registry, make_query(), source, use_case="academic_research"
        )


def test_provider_response_must_match_registered_source_code():
    source = make_source()
    provider = FakeProvider([make_bar(source)], response_source_code="OTHER_SOURCE")
    registry = MarketDataProviderRegistry()
    registry.register(provider)
    with pytest.raises(ValueError, match="does not match registered source"):
        fetch_authorized_daily_bars(
            registry, make_query(), source, use_case="academic_research"
        )
    assert provider.calls == 1


def test_batch_rejects_naive_fetch_timestamp():
    with pytest.raises(ValidationError, match="timezone"):
        DailyBarBatch(
            source_code="DSE_OFFICIAL",
            fetched_at=datetime(2026, 12, 7, 12, 0),
            request_reference="fixture",
            records=(),
        )



def test_provider_cannot_return_duplicate_daily_bars_for_same_trade_date():
    source = make_source()
    duplicate = make_bar(source, close_price=Decimal("106"))
    provider = FakeProvider([make_bar(source), duplicate])
    registry = MarketDataProviderRegistry()
    registry.register(provider)

    with pytest.raises(ValueError, match="duplicate daily bars"):
        fetch_authorized_daily_bars(
            registry, make_query(), source, use_case="academic_research"
        )


def test_provider_cannot_return_bar_linked_to_another_registered_source():
    source = make_source()
    other_source = make_source(source_code="OTHER_SOURCE")
    provider = FakeProvider([make_bar(other_source)])
    registry = MarketDataProviderRegistry()
    registry.register(provider)

    with pytest.raises(ValueError, match="different source"):
        fetch_authorized_daily_bars(
            registry, make_query(), source, use_case="academic_research"
        )


def test_live_ingestion_deduplicates_equal_records_within_one_batch():
    from app.application.market_data.ingestion import MarketDataIngestionService

    source = make_source(permitted_uses=("analytics",))
    first = make_bar(source)
    second = make_bar(source)

    class InMemoryStore:
        def __init__(self):
            self.imports = []
            self.conflicts = []
            self.bars = []

        def transaction(self):
            return nullcontext()

        def begin_ingestion_run(self, **kwargs):
            pass

        def record_raw_response(self, **kwargs):
            pass

        def begin_import(self, batch):
            self.imports.append(batch)

        def get_daily_bar(self, source_id, instrument_code, trade_date):
            return None

        def record_conflict(self, **kwargs):
            self.conflicts.append(kwargs)

        def upsert_quote(self, source_id, quote):
            pass

        def add_daily_bars(self, rows, batch_id):
            self.bars.extend(rows)

        def complete_import(self, batch):
            self.imports[-1] = batch

        def complete_ingestion_run(self, **kwargs):
            pass

    class Provider:
        last_raw_payload = None

        def fetch_daily_bars(self, query):
            return DailyBarBatch(
                source_code="DSE_OFFICIAL",
                fetched_at=NOW,
                request_reference="fixture-request",
                records=(first, second),
            )

    store = InMemoryStore()
    result = MarketDataIngestionService(store, Provider(), source).run(
        instrument_code="TEST",
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 7),
    )

    assert len(store.bars) == 1
    assert result["duplicates"] == 1
    assert result["conflicts"] == 0


@pytest.mark.parametrize(
    ("changes", "duplicates", "conflicts"),
    [({}, 1, 0), ({"close_price": Decimal("0.01")}, 0, 1)],
)
def test_refetched_bar_conflicts_only_when_market_values_change(changes, duplicates, conflicts):
    from datetime import timedelta

    from app.application.market_data.ingestion import MarketDataIngestionService

    source = make_source(permitted_uses=("analytics",))
    bar = make_bar(source)
    # What PostgreSQL returns for the same bar captured by yesterday's run.
    stored = {
        name: getattr(bar, name)
        for name in (
            "instrument_code", "trade_date", "open_price", "high_price", "low_price",
            "close_price", "volume", "turnover", "deal_count", "currency_code",
            "source_record_reference", "adjustment_basis", "adjustment_method",
        )
    }
    stored["adjustment_basis"] = str(stored["adjustment_basis"])
    stored["open_price"] = bar.open_price + Decimal("0.0000")  # same value, database scale
    stored["captured_at"] = bar.captured_at - timedelta(days=1)
    stored.update(changes)

    class Store:
        def transaction(self):
            return nullcontext()

        def get_daily_bar(self, source_id, instrument_code, trade_date):
            return stored

        def __getattr__(self, name):
            return lambda *args, **kwargs: None

    class Provider:
        last_raw_payload = None

        def fetch_daily_bars(self, query):
            return DailyBarBatch(
                source_code="DSE_OFFICIAL", fetched_at=NOW,
                request_reference="fixture-refetch", records=(bar,),
            )

    result = MarketDataIngestionService(Store(), Provider(), source).run(
        instrument_code="TEST", start_date=date(2026, 12, 1), end_date=date(2026, 12, 7),
    )
    assert (result["accepted"], result["duplicates"], result["conflicts"]) == (0, duplicates, conflicts)
