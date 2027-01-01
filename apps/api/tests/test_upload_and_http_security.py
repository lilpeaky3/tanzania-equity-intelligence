"""Upload limits, fail-closed storage, cross-issuer access and response headers."""
import base64
from datetime import UTC, datetime
import logging
import os
from pathlib import Path
import subprocess
import sys
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient
import httpx
import pytest

from app.api import issuer_reports
from app.api.issuer_auth import authenticated_issuer_actor
from app.api.issuer_reports import get_workflow_service
from app.application.issuer_reports.context import ActorContext, InvalidInputError, Role
from app.application.issuer_reports.in_memory import InMemoryEvidenceObjectStore, InMemoryWorkflowStore
from app.application.issuer_reports.malware_scanning import ClamAVScanner, EvidenceRejected, MalwareScanError
from app.application.issuer_reports.services import IssuerReportService, _verify_media
from app.application.issuer_reports.supabase_storage import SupabasePrivateEvidenceStore
from app.application.rate_limit import LIMITS, RateLimiter
from app.application.request_limits import (
    DEFAULT_EVIDENCE_BYTES, LARGEST_EVIDENCE_BYTES, body_limit, max_base64_length, max_evidence_bytes,
)
from app.main import app

PDF = b"%PDF-1.7\nsynthetic"
VERCEL_BODY_LIMIT = 4_500_000


class Objects(InMemoryEvidenceObjectStore):
    failure: Exception | None = None

    def put(self, key, content):
        if self.failure:
            raise self.failure
        super().put(key, content)


@pytest.fixture
def site(monkeypatch):
    """The real app with in-memory storage and a caller whose roles each test sets."""
    objects = Objects()
    service = IssuerReportService(InMemoryWorkflowStore(), objects)
    caller = {"actor": ActorContext(str(uuid4()), frozenset({Role.ANALYST}), "t")}
    monkeypatch.setattr(app.state, "rate_limiter", RateLimiter(""))
    monkeypatch.setitem(app.dependency_overrides, authenticated_issuer_actor, lambda: caller["actor"])
    monkeypatch.setitem(app.dependency_overrides, get_workflow_service, lambda: service)
    client = TestClient(app)
    report = client.post("/api/v1/issuer-reports", json={
        "issuer_code": "TBL", "title": "Synthetic", "period_type": "annual", "period_start": "2025-01-01",
        "period_end": "2025-12-31", "consolidation_scope": "consolidated", "reporting_currency": "TZS",
    }).json()["id"]

    def upload(content=PDF, **changes):
        return client.post(f"/api/v1/issuer-reports/{report}/evidence/upload", json={
            "source_name": "Synthetic", "title": "Synthetic", "media_type": "application/pdf",
            "content_base64": base64.b64encode(content).decode(), "retrieved_at": datetime.now(UTC).isoformat(),
            **changes,
        })

    return type("Site", (), {"client": client, "caller": caller, "objects": objects,
                             "report": report, "upload": staticmethod(upload)})


def test_default_limit_fits_the_hosting_platform_and_bad_settings_do_not_widen_it(monkeypatch):
    monkeypatch.delenv("TEI_MAX_EVIDENCE_BYTES", raising=False)
    assert body_limit(f"/api/v1/issuer-reports/{uuid4()}/evidence/upload") < VERCEL_BODY_LIMIT
    for raw, expected in {"": DEFAULT_EVIDENCE_BYTES, "0": DEFAULT_EVIDENCE_BYTES, "-5": DEFAULT_EVIDENCE_BYTES,
                          "lots": DEFAULT_EVIDENCE_BYTES, "1000": 1000, "9" * 12: LARGEST_EVIDENCE_BYTES}.items():
        monkeypatch.setenv("TEI_MAX_EVIDENCE_BYTES", raw)
        assert max_evidence_bytes() == expected


def test_a_normal_file_is_still_accepted(site):
    response = site.upload()
    assert response.status_code == 201
    assert response.json()["byte_size"] == len(PDF)


def test_a_large_file_is_refused_before_it_is_decoded(site, monkeypatch):
    monkeypatch.setenv("TEI_MAX_EVIDENCE_BYTES", "1000")
    with patch.object(issuer_reports.base64, "b64decode") as decode:
        assert site.upload(PDF + b"x" * 1000).status_code == 413  # Passes the body limit, not the file limit.
        decode.assert_not_called()
    assert max_base64_length(1000) == len(base64.b64encode(b"x" * 1000))


@pytest.mark.parametrize("declared", [True, False])
def test_an_oversized_body_is_refused_while_it_arrives(declared):
    def chunks():
        for _ in range(200):
            yield b"x" * 65536

    response = TestClient(app).post(
        f"/api/v1/issuer-reports/{uuid4()}/evidence/upload",
        content=b"x" * 6_000_000 if declared else chunks(),
        headers={"content-type": "application/json"},
    )
    assert response.status_code == 413
    assert response.json() == {"detail": "The request is too large."}


@pytest.mark.parametrize("failure", [
    RuntimeError("Private evidence storage operation failed (403) at 10.0.0.7"),
    MalwareScanError("scanner.internal:3310 unavailable"),
])
def test_storage_and_scanner_faults_save_nothing_and_reveal_nothing(site, failure, caplog):
    site.objects.failure = failure
    response = site.upload()
    assert response.status_code == 503
    assert response.json()["detail"] == "Evidence uploads are unavailable. The file was not saved."
    assert site.client.get(f"/api/v1/issuer-reports/{site.report}").json()["evidence"] == []
    assert type(failure).__name__ in caplog.text


def test_malware_is_a_final_answer_not_a_retry(site):
    site.objects.failure = EvidenceRejected("Eicar-Test-Signature")
    response = site.upload()
    assert response.status_code == 422 and "Eicar" not in response.text


def test_uploads_are_limited_per_person_and_by_free_slots(site, monkeypatch):
    monkeypatch.setitem(LIMITS, "evidence-upload-user", (2, 60))
    assert [site.upload(PDF + bytes([65 + i])).status_code for i in range(3)] == [201, 201, 429]
    assert int(site.upload().headers["retry-after"]) > 0
    site.caller["actor"] = ActorContext(str(uuid4()), frozenset({Role.ANALYST}), "t")
    with issuer_reports._upload_slots, issuer_reports._upload_slots:
        busy = site.upload()
    assert busy.status_code == 503 and busy.headers["retry-after"] == "5"
    assert site.upload().status_code == 201


@pytest.mark.parametrize("content", [b"MZ\x90", b"PK\x03\x04", b"a,b\n1,\x002", b"%PDF-1.7"])
def test_a_program_or_archive_is_not_csv(content):
    with pytest.raises(InvalidInputError):
        _verify_media(content, "text/csv")


def test_another_issuers_evidence_is_out_of_reach(site):
    site.upload()
    site.caller["actor"] = ActorContext(str(uuid4()), frozenset(), "t", (("NMB", Role.ANALYST),))
    assert site.client.get("/api/v1/issuer-reports").json() == []
    assert site.client.get(f"/api/v1/issuer-reports/{site.report}").status_code == 403
    assert site.upload(PDF + b"2").status_code == 403


def test_a_reader_cannot_write_and_an_analyst_cannot_import_prices(site):
    site.caller["actor"] = ActorContext(str(uuid4()), frozenset({Role.READER}), "t")
    assert site.upload().status_code == 403
    site.caller["actor"] = ActorContext(str(uuid4()), frozenset({Role.ANALYST}), "t")
    from app.api.market_data import get_market_store
    app.dependency_overrides[get_market_store] = object
    try:
        response = site.client.post(
            "/api/v1/market-data/imports/csv?source_code=DSE_OFFICIAL&series_type=equity_daily_bar&filename=a.csv",
            content=b"x", headers={"content-type": "text/csv"},
        )
    finally:
        del app.dependency_overrides[get_market_store]
    assert response.status_code == 403


@pytest.mark.parametrize("path", ["/api/v1/issuer-reports", "/api/v1/market-data/sources"])
def test_expired_and_missing_sessions_are_refused(path, monkeypatch):
    for name in ("SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"):
        monkeypatch.setenv(name, "https://project.supabase.co")

    class Expired:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def get(self, url, **options):
            assert url.endswith("/auth/v1/user"), "Roles must not be read for an invalid session."
            return httpx.Response(401)

    client = TestClient(app)
    assert client.get(path).status_code == 401
    with patch("app.api.issuer_auth.httpx.AsyncClient", return_value=Expired()):
        assert client.get(path, headers={"authorization": "Bearer old"}).status_code == 401


def _store(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://project.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service-key")
    return SupabasePrivateEvidenceStore(malware_scan=lambda content: True)


def test_an_unanswered_upload_is_removed_from_storage(monkeypatch):
    store, calls = _store(monkeypatch), []

    def request(method, url, **options):
        calls.append(method)
        if method == "POST":
            raise httpx.ReadTimeout("no answer")
        return httpx.Response(200)

    base = "app.application.issuer_reports.supabase_storage.httpx"
    with patch(f"{base}.get", return_value=httpx.Response(200, json={"public": False})), \
         patch(f"{base}.request", side_effect=request), pytest.raises(RuntimeError):
        store.put("evidence/r/1", PDF)
    assert calls == ["POST", "DELETE"]


@pytest.mark.parametrize("content,expected", [(PDF, "application/pdf"), (b"a,b\n1,2", "text/csv")])
def test_stored_files_carry_a_type_the_private_bucket_allows(monkeypatch, content, expected):
    base = "app.application.issuer_reports.supabase_storage.httpx"
    with patch(f"{base}.get", return_value=httpx.Response(200, json={"public": False})), \
         patch(f"{base}.request", return_value=httpx.Response(200)) as request:
        _store(monkeypatch).put("evidence/r/1", content)
    assert request.call_args.kwargs["headers"]["Content-Type"] == expected


def test_failed_cleanup_does_not_hide_the_real_error(caplog):
    class Stuck(InMemoryEvidenceObjectStore):
        def delete(self, key):
            raise RuntimeError("storage offline")

    class Broken(InMemoryWorkflowStore):
        def add_evidence(self, report_id, artifact):
            raise LookupError("database said no")

    from app.application.issuer_reports.models import RegisterEvidenceCommand, RegisterReportCommand
    service, actor = IssuerReportService(Broken(), Stuck()), ActorContext("a", frozenset({Role.ANALYST}), "t")
    report = service.register_report(actor, RegisterReportCommand(
        issuer_code="TBL", title="S", period_type="annual", period_start="2025-01-01", period_end="2025-12-31",
        consolidation_scope="consolidated", reporting_currency="TZS"))
    with caplog.at_level(logging.ERROR), pytest.raises(LookupError):
        service.register_evidence(actor, report.id, RegisterEvidenceCommand(
            source_name="Synthetic", title="S", media_type="application/pdf", content=PDF,
            retrieved_at=datetime.now(UTC)))
    assert "Could not remove unregistered evidence object evidence/" in caplog.text


def test_a_scanner_that_answers_slowly_forever_is_abandoned():
    class Drip:
        __enter__ = lambda self: self
        __exit__ = lambda self, *args: None
        settimeout = sendall = lambda self, value: None
        recv = lambda self, size: b"."

    ticks = iter(range(0, 10_000, 10))
    base = "app.application.issuer_reports.malware_scanning"
    with patch(f"{base}.socket.create_connection", return_value=Drip()), \
         patch(f"{base}.time.monotonic", side_effect=lambda: next(ticks)), pytest.raises(MalwareScanError):
        ClamAVScanner("scanner.internal").scan(b"x")


def test_every_answer_carries_safe_headers():
    client = TestClient(app)
    for response in (client.get("/health"), client.get("/missing"),
                     client.post("/api/v1/calculations/capm", json={}),
                     client.post("/api/v1/calculations/capm", content=b"x" * 3_000_000)):
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["x-frame-options"] == "DENY"
        assert response.headers["content-security-policy"].startswith("default-src 'none'")
    docs = client.get("/docs")
    assert docs.status_code == 200 and "content-security-policy" not in docs.headers


@pytest.mark.parametrize("setting,allowed", [("*", None), ("*, https://tei.example", "https://tei.example")])
def test_a_wildcard_never_opens_the_api_to_every_website(setting, allowed):
    """The setting is read when the service starts, so each case starts a fresh one."""
    code = (
        "from fastapi.testclient import TestClient; from app.main import app; c = TestClient(app)\n"
        "print([c.get('/health', headers={'origin': o}).headers.get('access-control-allow-origin')"
        " for o in ('https://evil.example', 'https://tei.example')])"
    )
    done = subprocess.run(
        [sys.executable, "-W", "ignore", "-c", code], cwd=Path(__file__).parents[1], capture_output=True, text=True,
        env={**os.environ, "TEI_WEB_ORIGINS": setting, "TEI_DATABASE_URL": "", "SUPABASE_URL": ""}, check=True,
    )
    assert done.stdout.strip() == str([None, allowed])
    assert "is ignored" in done.stderr
