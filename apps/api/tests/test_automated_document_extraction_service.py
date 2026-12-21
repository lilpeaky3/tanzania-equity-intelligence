from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest

from app.application.issuer_reports import (
    ActorContext, AuthorizationError, ConflictError, InMemoryEvidenceObjectStore, InMemoryWorkflowStore,
    IssuerReportService, NotFoundError, RegisterEvidenceCommand, RegisterReportCommand, Role,
)
from app.application.issuer_reports.document_extraction import ExtractionResult
from app.application.issuer_reports.models import CandidateInput
from app.domains.governance.issuer_report import ReportPeriodType

NOW = datetime(2026, 12, 18, 8, 0, tzinfo=UTC)
PDF = b"%PDF-1.7\nsynthetic PDF test payload"


def _ctx(role=Role.ANALYST):
    return ActorContext(actor_id="analyst-1", roles=frozenset({role}), correlation_id="extract-test")


def _seed():
    store = InMemoryWorkflowStore()
    objects = InMemoryEvidenceObjectStore()
    service = IssuerReportService(store, objects, clock=lambda: NOW)
    report = service.register_report(
        _ctx(),
        RegisterReportCommand(
            issuer_code="TEST",
            title="FY2026 Annual Report",
            period_type=ReportPeriodType.ANNUAL,
            period_start=date(2026, 1, 1),
            period_end=date(2026, 12, 31),
            reporting_currency="TZS",
        ),
    )
    evidence = service.register_evidence(
        _ctx(),
        report.id,
        RegisterEvidenceCommand(
            source_name="Test issuer",
            title="FY2026 Annual Report",
            media_type="application/pdf",
            content=PDF,
            retrieved_at=NOW - timedelta(hours=1),
        ),
    )
    return service, store, report, evidence


def test_automated_extraction_creates_unapproved_candidates(monkeypatch):
    service, store, report, evidence = _seed()
    candidate = CandidateInput(
        concept_code="REVENUE",
        period_start=date(2026, 1, 1),
        period_end=date(2026, 12, 31),
        value=Decimal("123456.78"),
        currency_code="TZS",
        unit="currency",
        scale="millions",
        reported_label="Revenue",
        locator='pdf-cell:{"page":4,"table":1,"row":2,"column":2,"bbox":"10,20,30,40"}',
        confidence_score=0.91,
    )
    result = ExtractionResult(
        candidates=(candidate,),
        page_count=12,
        financial_pages=(4, 5),
        tables_detected=3,
        ocr_pages=(5,),
        warnings=("Page 8 needs manual review.",),
        output_sha256="a" * 64,
    )
    from app.application.issuer_reports import document_extraction
    monkeypatch.setattr(document_extraction, "extract_financial_pdf", lambda content, issuer_report: result)

    response = service.extract_pdf(_ctx(), report.id, evidence.id)

    assert response["candidate_count"] == 1
    assert response["page_count"] == 12
    assert response["ocr_pages"] == (5,)
    assert response["candidates"][0].confidence_score == 0.91
    assert response["candidates"][0].value == Decimal("123456.78")
    assert response["candidates"][0].source.evidence_artifact_id == evidence.id
    assert response["run"].method.value == "ocr"
    assert response["run"].output_sha256 == "a" * 64
    assert store.list_candidates(report.id)[0].confidence_score == 0.91
    assert not hasattr(response["candidates"][0], "approved_by")


def test_extraction_rejects_wrong_evidence_and_non_analyst():
    service, _, report, evidence = _seed()
    with pytest.raises(AuthorizationError):
        service.extract_pdf(_ctx(Role.REVIEWER), report.id, evidence.id)
    with pytest.raises(NotFoundError):
        service.extract_pdf(_ctx(), uuid4(), evidence.id)


def test_extraction_rejects_corrupt_private_object_hash():
    service, _, report, evidence = _seed()
    service._objects._objects[next(iter(service._objects._objects))] = b"%PDF-1.7\nchanged"
    with pytest.raises(ConflictError, match="Stored evidence hash"):
        service.extract_pdf(_ctx(), report.id, evidence.id)
