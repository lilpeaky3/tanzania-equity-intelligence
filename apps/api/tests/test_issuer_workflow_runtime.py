from fastapi.testclient import TestClient

from app import main as api_main


class ReadyWorkflowStore:
    def check_connection(self):
        return None


class ReadyEvidenceStore:
    def check_ready(self):
        return {"private_bucket": True, "malware_scanner": True}


def configure_ready(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://project.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-test")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service-test")
    monkeypatch.setenv("TEI_API_SHARED_SECRET", "calculation-test")
    store = ReadyWorkflowStore()
    evidence = ReadyEvidenceStore()
    monkeypatch.setattr(api_main, "workflow_store", store)
    monkeypatch.setattr(api_main, "evidence_store", evidence)
    api_main.app.state.issuer_workflow_store = store
    api_main.app.state.issuer_evidence_store = evidence
    api_main.app.state.issuer_report_service = object()


def test_readiness_returns_200_only_when_all_issuer_dependencies_are_ready(monkeypatch):
    configure_ready(monkeypatch)
    response = TestClient(api_main.app).get("/ready")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ready",
        "checks": {
            "workflow_service_configured": True,
            "identity_configured": True,
            "calculation_service_configured": True,
            "postgres": True,
            "private_evidence_storage": True,
            "malware_scanner": True,
        },
    }


def test_readiness_logs_postgres_diagnostics_without_exposing_them(monkeypatch, caplog):
    configure_ready(monkeypatch)

    class PostgresAuthenticationError(Exception):
        sqlstate = "28P01"

        class diag:
            message_primary = "password authentication failed for user tei_api"

    class OfflineStore:
        def check_connection(self):
            raise PostgresAuthenticationError()

    monkeypatch.setattr(api_main, "workflow_store", OfflineStore())
    response = TestClient(api_main.app).get("/ready")
    assert response.status_code == 503
    assert response.json()["status"] == "not_ready"
    assert response.json()["checks"]["postgres"] is False
    assert "28P01" in caplog.text
    assert "password authentication failed for user tei_api" in caplog.text
    assert "password authentication failed" not in response.text


def test_readiness_logs_operational_error_text_with_credentials_redacted(monkeypatch, caplog):
    configure_ready(monkeypatch)

    class OfflineStore:
        def check_connection(self):
            raise OSError(
                "connection timed out for postgresql://tei:secret@db.example "
                "password=secret"
            )

    monkeypatch.setattr(api_main, "workflow_store", OfflineStore())

    response = TestClient(api_main.app).get("/ready")

    assert response.status_code == 503
    assert "connection timed out" in caplog.text
    assert "db.example" in caplog.text
    assert "secret" not in caplog.text
    assert "[REDACTED]" in caplog.text
    assert "connection timed out" not in response.text


def test_readiness_logs_underlying_postgres_connection_error_safely(monkeypatch, caplog):
    configure_ready(monkeypatch)

    class OfflineStore:
        def check_connection(self):
            try:
                raise OSError(
                    "connection timed out for postgresql://tei:secret@db.example "
                    "password=secret"
                )
            except OSError as cause:
                raise RuntimeError("PostgreSQL connection failed") from cause

    monkeypatch.setattr(api_main, "workflow_store", OfflineStore())

    response = TestClient(api_main.app).get("/ready")

    assert response.status_code == 503
    assert "connection timed out" in caplog.text
    assert "[REDACTED]@db.example" in caplog.text
    assert "password=[REDACTED]" in caplog.text
    assert "secret" not in caplog.text
    assert "connection timed out" not in response.text


def test_readiness_logs_when_database_url_is_not_configured(monkeypatch, caplog):
    configure_ready(monkeypatch)
    monkeypatch.setattr(api_main, "workflow_store", None)
    api_main.app.state.issuer_report_service = None

    response = TestClient(api_main.app).get("/ready")

    assert response.status_code == 503
    assert response.json()["checks"]["workflow_service_configured"] is False
    assert response.json()["checks"]["postgres"] is False
    assert "TEI_DATABASE_URL is not configured" in caplog.text


def test_readiness_fails_closed_when_scanner_or_bucket_is_not_ready(monkeypatch):
    configure_ready(monkeypatch)

    class UnsafeEvidenceStore:
        def check_ready(self):
            return {"private_bucket": True, "malware_scanner": False}

    monkeypatch.setattr(api_main, "evidence_store", UnsafeEvidenceStore())
    response = TestClient(api_main.app).get("/ready")
    assert response.status_code == 503
    assert response.json()["checks"]["malware_scanner"] is False


def test_readiness_fails_closed_when_workflow_service_is_not_configured(monkeypatch):
    configure_ready(monkeypatch)
    api_main.app.state.issuer_report_service = None
    response = TestClient(api_main.app).get("/ready")
    assert response.status_code == 503
    assert response.json()["checks"]["workflow_service_configured"] is False
