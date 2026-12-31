from datetime import date
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.issuer_auth import authenticated_issuer_actor
from app.api.market_data import get_market_store, router
from app.application.issuer_reports.context import ActorContext, Role


class ReadStore:
    def list_quotes(self, codes):
        self.quote_codes = codes
        return [{"instrument_code": code} for code in codes]
    def list_sources(self):
        return [{"source_code":"DSE_OFFICIAL","rights_status":"unassessed"}]
    def list_coverage(self):
        return [{"series_type":"equity_daily_bar","series_code":"TBL","observation_count":12,
                 "rights_status":"unassessed","analytics_eligible":False}]
    def list_analytics_daily_bars(self,*args):
        self.bar_args=args
        return []
    def list_analytics_index_levels(self,*args):
        self.index_args=args
        return []


def make_client(actor, store):
    app=FastAPI()
    app.include_router(router)
    app.dependency_overrides[authenticated_issuer_actor]=lambda: actor
    app.dependency_overrides[get_market_store]=lambda: store
    return TestClient(app)


def actor(*roles):
    return ActorContext(
        actor_id="00000000-0000-4000-8000-000000000001",
        roles=frozenset(roles), correlation_id="market-read-test",
    )


def test_market_coverage_requires_authenticated_global_reader_role():
    store=ReadStore()
    client=make_client(actor(),store)
    response=client.get("/api/v1/market-data/coverage")
    assert response.status_code==403
    client=make_client(actor(Role.READER),store)
    response=client.get("/api/v1/market-data/coverage")
    assert response.status_code==200
    assert response.json()["coverage"][0]["analytics_eligible"] is False


def test_analytics_endpoint_uses_bounded_query_and_rights_filtered_store_method():
    store=ReadStore()
    client=make_client(actor(Role.ANALYST),store)
    response=client.get(
        "/api/v1/market-data/equity-daily-bars",
        params={"instrument_code":"TBL","start_date":"2026-01-01","end_date":"2026-12-31","limit":100},
    )
    assert response.status_code==200
    assert response.json()["count"]==0
    assert response.json()["rights_filter"]=="permitted analytics sources only"
    assert store.bar_args==( "TBL", date(2026,1,1), date(2026,12,31), 100 )


def test_analytics_endpoint_rejects_inverted_date_range():
    client=make_client(actor(Role.READER),ReadStore())
    response=client.get(
        "/api/v1/market-data/index-daily-levels",
        params={"index_code":"TSE","start_date":"2026-12-31","end_date":"2026-01-01"},
    )
    assert response.status_code==422


def test_market_quotes_fetches_once_and_reports_matching_count():
    store = ReadStore()
    client = make_client(actor(Role.READER), store)
    response = client.get(
        "/api/v1/market-data/quotes",
        params={"instrument_codes": "TBL,NMB"},
    )
    assert response.status_code == 200
    assert response.json()["count"] == 2
    assert [quote["instrument_code"] for quote in response.json()["quotes"]] == ["TBL", "NMB"]
    assert store.quote_codes == ("TBL", "NMB")


def test_market_sources_endpoint_returns_rights_metadata_only():
    client=make_client(actor(Role.DATA_ADMIN),ReadStore())
    response=client.get("/api/v1/market-data/sources")
    assert response.status_code==200
    assert response.json()["sources"][0]["rights_status"]=="unassessed"
