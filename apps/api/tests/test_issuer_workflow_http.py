import asyncio
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.issuer_auth import authenticated_issuer_actor
from app.application.issuer_reports.context import Role


def test_auth_dependency_verifies_user_and_loads_global_and_issuer_roles(monkeypatch):
    actor_id = str(uuid4())
    monkeypatch.setenv("SUPABASE_URL", "https://project.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-test")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service-test")

    class Response:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload
        def json(self):
            return self._payload

    class Client:
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            return None
        async def get(self, url, *, headers, params=None):
            if url.endswith("/auth/v1/user"):
                assert headers["Authorization"] == "Bearer user-jwt"
                return Response(200, {"id": actor_id, "user_metadata": {"role": "data_admin"}})
            assert headers["Authorization"] == "Bearer service-test"
            return Response(200, [{"role": "analyst", "issuer_code": None}, {"role": "reviewer", "issuer_code": "TBL"}])

    async def run():
        with patch("app.api.issuer_auth.httpx.AsyncClient", return_value=Client()):
            request = type("Request", (), {"headers": {}})()
            credentials = type("Credentials", (), {"scheme": "Bearer", "credentials": "user-jwt"})()
            return await authenticated_issuer_actor(request, credentials)

    actor = asyncio.run(run())
    assert actor.actor_id == actor_id
    assert actor.roles == frozenset({Role.ANALYST})
    assert actor.issuer_roles == (("TBL", Role.REVIEWER),)
    assert actor.has_any_role_for_issuer({Role.REVIEWER}, "TBL")
    assert not actor.has_any_role_for_issuer({Role.REVIEWER}, "NMB")
    assert actor.correlation_id.startswith("req-")
    assert actor.correlation_id != f"req-{actor_id}"


def test_issuer_report_routes_fail_closed_without_durable_service():
    from app.api.issuer_reports import router
    app = FastAPI()
    app.include_router(router)
    app.state.issuer_report_service = None
    app.dependency_overrides[authenticated_issuer_actor] = lambda: None
    client = TestClient(app)
    response = client.get(f"/api/v1/issuer-reports/{uuid4()}")
    assert response.status_code == 503


def test_report_index_get_lists_only_actor_visible_reports_and_post_still_registers():
    from datetime import UTC, date, datetime

    from app.api.issuer_reports import get_workflow_service, router
    from app.application.issuer_reports.context import ActorContext, Role
    from app.application.issuer_reports.in_memory import (
        InMemoryEvidenceObjectStore,
        InMemoryWorkflowStore,
    )
    from app.application.issuer_reports.models import RegisterReportCommand
    from app.application.issuer_reports.services import IssuerReportService
    from app.domains.governance.issuer_report import ReportPeriodType

    store = InMemoryWorkflowStore()
    service = IssuerReportService(
        store,
        InMemoryEvidenceObjectStore(),
        clock=lambda: datetime(2026, 12, 14, tzinfo=UTC),
    )
    global_analyst = ActorContext(
        actor_id=str(uuid4()),
        roles=frozenset({Role.ANALYST}),
        correlation_id="seed",
    )
    service.register_report(
        global_analyst,
        RegisterReportCommand(
            issuer_code="NMB",
            title="NMB report",
            period_type=ReportPeriodType.ANNUAL,
            period_start=date(2025, 1, 1),
            period_end=date(2025, 12, 31),
            reporting_currency="TZS",
        ),
    )

    actor = ActorContext(
        actor_id=str(uuid4()),
        roles=frozenset(),
        correlation_id="scoped",
        issuer_roles=(("TBL", Role.ANALYST),),
    )
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[authenticated_issuer_actor] = lambda: actor
    app.dependency_overrides[get_workflow_service] = lambda: service
    client = TestClient(app)

    created = client.post(
        "/api/v1/issuer-reports",
        json={
            "issuer_code": "TBL",
            "title": "TBL report",
            "period_type": "annual",
            "period_start": "2025-01-01",
            "period_end": "2025-12-31",
            "reporting_currency": "TZS",
        },
    )
    assert created.status_code == 201

    listed = client.get("/api/v1/issuer-reports")
    assert listed.status_code == 200
    assert [report["issuer_code"] for report in listed.json()] == ["TBL"]
    assert client.put("/api/v1/issuer-reports").status_code == 405


def test_evidence_upload_endpoint_decodes_base64_before_service_call():
    from app.api.issuer_reports import get_workflow_service
    from app.application.issuer_reports.context import ActorContext, Role

    class Service:
        def register_evidence(self, actor, report_id, command):
            assert command.content == b"%PDF-1.7 test"
            assert command.media_type == "application/pdf"
            return {"accepted": True}

    app = FastAPI()
    app.include_router(__import__("app.api.issuer_reports", fromlist=["router"]).router)
    app.state.issuer_report_service = Service()
    app.dependency_overrides[authenticated_issuer_actor] = lambda: ActorContext(
        actor_id=str(uuid4()), roles=frozenset({Role.ANALYST}), correlation_id="upload-test"
    )
    app.dependency_overrides[get_workflow_service] = lambda: app.state.issuer_report_service
    client = TestClient(app)
    import base64
    from datetime import UTC, datetime

    response = client.post(
        f"/api/v1/issuer-reports/{uuid4()}/evidence/upload",
        json={
            "source_name": "Synthetic source",
            "title": "Synthetic annual report",
            "media_type": "application/pdf",
            "content_base64": base64.b64encode(b"%PDF-1.7 test").decode("ascii"),
            "retrieved_at": datetime.now(UTC).isoformat(),
        },
    )
    assert response.status_code == 201
    assert response.json() == {"accepted": True}


def test_evidence_upload_rejects_invalid_base64():
    from app.api.issuer_reports import get_workflow_service
    from app.application.issuer_reports.context import ActorContext, Role
    from datetime import UTC, datetime

    app = FastAPI()
    app.include_router(__import__("app.api.issuer_reports", fromlist=["router"]).router)
    app.state.issuer_report_service = object()
    app.dependency_overrides[authenticated_issuer_actor] = lambda: ActorContext(
        actor_id=str(uuid4()), roles=frozenset({Role.ANALYST}), correlation_id="upload-test"
    )
    app.dependency_overrides[get_workflow_service] = lambda: app.state.issuer_report_service
    response = TestClient(app).post(
        f"/api/v1/issuer-reports/{uuid4()}/evidence/upload",
        json={
            "source_name": "Synthetic source",
            "title": "Synthetic annual report",
            "media_type": "application/pdf",
            "content_base64": "not-base64",
            "retrieved_at": datetime.now(UTC).isoformat(),
        },
    )
    assert response.status_code == 422

def test_automated_pdf_extraction_route_uses_authenticated_workflow_service():
    from app.api.issuer_reports import get_workflow_service, router
    from app.application.issuer_reports.context import ActorContext, Role

    report_id = uuid4()
    evidence_id = uuid4()

    class Service:
        def extract_pdf(self, actor, requested_report_id, requested_evidence_id):
            assert actor.actor_id == "analyst-test"
            assert requested_report_id == report_id
            assert requested_evidence_id == evidence_id
            return {
                "candidate_count": 1,
                "page_count": 4,
                "tables_detected": 2,
                "ocr_pages": [3],
                "warnings": [],
                "approval_note": "Candidates remain unapproved.",
            }

    service = Service()
    app = FastAPI()
    app.include_router(router)
    app.state.issuer_report_service = service
    app.dependency_overrides[authenticated_issuer_actor] = lambda: ActorContext(
        actor_id="analyst-test",
        roles=frozenset({Role.ANALYST}),
        correlation_id="automated-extraction-test",
    )
    app.dependency_overrides[get_workflow_service] = lambda: service

    response = TestClient(app).post(
        f"/api/v1/issuer-reports/{report_id}/evidence/{evidence_id}/extract"
    )
    assert response.status_code == 201
    assert response.json()["candidate_count"] == 1
    assert response.json()["ocr_pages"] == [3]
