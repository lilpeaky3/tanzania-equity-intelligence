"""Authenticated issuer-report workflow HTTP endpoints.

The router never constructs an in-memory store. Production wiring must provide
a durable service adapter; absent configuration fails closed with HTTP 503.
"""
from __future__ import annotations

import base64
import binascii
from datetime import UTC, datetime
import logging
import threading
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field, HttpUrl

from app.application.issuer_reports.context import (
    ActorContext, AuthorizationError, ConflictError, InvalidInputError,
    NotFoundError, Role, WorkflowError,
)
from app.application.issuer_reports.models import (
    CandidateInput, RecordExtractionRunCommand, RegisterEvidenceCommand,
    RegisterReportCommand,
)
from app.application.issuer_reports.services import IssuerReportService
from app.application.issuer_reports.models import AuditEvent
from app.application.issuer_reports.valuation import (
    ApprovedObservationDCFRequest, ApprovedObservationValuationError,
    calculate_dcf_from_approved_observations,
)
from app.domains.quantitative_finance.cost_of_capital import CalculationInputError
from app.api.calculations import _serialize

from app.application.issuer_reports.malware_scanning import EvidenceRejected
from app.application.request_limits import max_base64_length, max_evidence_bytes

from .issuer_auth import authenticated_issuer_actor, enforce_user_limit
from app.application.issuer_reports.review_workflow import (
    RevisionCommand, ReviewCommand, create_revision, decide_review,
    list_approved_observations, validate_observation,
)


logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/issuer-reports", tags=["issuer reports"])

# Each upload holds the whole file in memory while it is scanned and stored.
_upload_slots = threading.BoundedSemaphore(2)


class CandidateBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    candidates: list[CandidateInput] = Field(min_length=1, max_length=500)


class EvidenceUploadCommand(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source_name: str = Field(min_length=2, max_length=200)
    title: str = Field(min_length=1, max_length=300)
    media_type: str = Field(pattern=r"^(application/pdf|text/csv)$")
    content_base64: str = Field(min_length=4, max_length=70_000_000)
    retrieved_at: datetime
    published_at: datetime | None = None
    source_url: HttpUrl | None = None
    claimed_sha256: str | None = Field(default=None, pattern=r"^[a-fA-F0-9]{64}$")


def get_workflow_service(request: Request) -> IssuerReportService:
    service = getattr(request.app.state, "issuer_report_service", None)
    if service is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Durable issuer workflow storage is not configured.",
        )
    return service


def _raise_http(exc: WorkflowError) -> None:
    if isinstance(exc, AuthorizationError):
        code = 403
    elif isinstance(exc, NotFoundError):
        code = 404
    elif isinstance(exc, ConflictError):
        code = 409
    elif isinstance(exc, InvalidInputError):
        code = 422
    else:
        code = 400
    raise HTTPException(status_code=code, detail={"code": exc.code, "message": exc.message})


def _store_evidence(
    service: IssuerReportService, actor: ActorContext, report_id: UUID, command: RegisterEvidenceCommand,
):
    """Scan and store one file without telling the caller how storage or scanning failed."""
    if not _upload_slots.acquire(blocking=False):
        raise HTTPException(
            status_code=503, detail="Other files are being scanned. Try again in a moment.",
            headers={"Retry-After": "5"},
        )
    try:
        return service.register_evidence(actor, report_id, command)
    except WorkflowError as exc:
        _raise_http(exc)
    except EvidenceRejected:
        raise HTTPException(status_code=422, detail="This file did not pass the malware scan.") from None
    except (RuntimeError, ValueError) as exc:
        logger.error("Evidence upload failed (error_type=%s): %s", type(exc).__name__, exc)
        raise HTTPException(
            status_code=503, detail="Evidence uploads are unavailable. The file was not saved.",
        ) from None
    finally:
        _upload_slots.release()


@router.get("")
def list_reports(
    actor: ActorContext = Depends(authenticated_issuer_actor),
    service: IssuerReportService = Depends(get_workflow_service),
):
    """List reports visible to the authenticated actor's workspace grants."""
    try:
        return service.list_reports(actor)
    except WorkflowError as exc:
        _raise_http(exc)


@router.post("", status_code=201)
def register_report(
    command: RegisterReportCommand,
    actor: ActorContext = Depends(authenticated_issuer_actor),
    service: IssuerReportService = Depends(get_workflow_service),
):
    try:
        return service.register_report(actor, command)
    except WorkflowError as exc:
        _raise_http(exc)


@router.get("/{report_id}")
def get_workspace(
    report_id: UUID,
    actor: ActorContext = Depends(authenticated_issuer_actor),
    service: IssuerReportService = Depends(get_workflow_service),
):
    try:
        return service.get_workspace(actor, report_id)
    except WorkflowError as exc:
        _raise_http(exc)


@router.post("/{report_id}/evidence/upload", status_code=201)
def upload_evidence(
    request: Request,
    report_id: UUID,
    command: EvidenceUploadCommand,
    actor: ActorContext = Depends(authenticated_issuer_actor),
    service: IssuerReportService = Depends(get_workflow_service),
):
    enforce_user_limit(request, "evidence-upload-user", actor)
    limit = max_evidence_bytes()
    if len(command.content_base64) > max_base64_length(limit):
        raise HTTPException(
            status_code=413, detail=f"The file is larger than the {limit / 1048576:g} MB limit.",
        )
    try:
        content = base64.b64decode(command.content_base64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=422, detail="Evidence content must be valid base64.") from None
    evidence_command = RegisterEvidenceCommand(
        source_name=command.source_name,
        title=command.title,
        media_type=command.media_type,
        content=content,
        retrieved_at=command.retrieved_at,
        published_at=command.published_at,
        source_url=command.source_url,
        claimed_sha256=command.claimed_sha256,
    )
    return _store_evidence(service, actor, report_id, evidence_command)


@router.post("/{report_id}/evidence", status_code=201)
def register_evidence(
    request: Request,
    report_id: UUID,
    command: RegisterEvidenceCommand,
    actor: ActorContext = Depends(authenticated_issuer_actor),
    service: IssuerReportService = Depends(get_workflow_service),
):
    enforce_user_limit(request, "evidence-upload-user", actor)
    return _store_evidence(service, actor, report_id, command)


@router.post("/{report_id}/extraction-runs", status_code=201)
def record_extraction_run(
    report_id: UUID,
    command: RecordExtractionRunCommand,
    actor: ActorContext = Depends(authenticated_issuer_actor),
    service: IssuerReportService = Depends(get_workflow_service),
):
    try:
        return service.record_extraction_run(actor, report_id, command)
    except WorkflowError as exc:
        _raise_http(exc)


@router.post("/extraction-runs/{run_id}/candidates", status_code=201)
def record_candidates(
    run_id: UUID,
    batch: CandidateBatch,
    actor: ActorContext = Depends(authenticated_issuer_actor),
    service: IssuerReportService = Depends(get_workflow_service),
):
    try:
        return service.record_candidates(actor, run_id, batch.candidates)
    except WorkflowError as exc:
        _raise_http(exc)


@router.get("/candidates/{candidate_id}/revisions")
def list_candidate_revisions(
    candidate_id: UUID,
    actor: ActorContext = Depends(authenticated_issuer_actor),
    service: IssuerReportService = Depends(get_workflow_service),
):
    try:
        return service.list_candidate_revisions(actor, candidate_id)
    except WorkflowError as exc:
        _raise_http(exc)


@router.get("/candidates/{candidate_id}/validations")
def list_candidate_validations(
    candidate_id: UUID,
    actor: ActorContext = Depends(authenticated_issuer_actor),
    service: IssuerReportService = Depends(get_workflow_service),
):
    try:
        return service.list_candidate_validations(actor, candidate_id)
    except WorkflowError as exc:
        _raise_http(exc)


@router.post("/candidates/{candidate_id}/revisions", status_code=201)
def revise_candidate(
    candidate_id: UUID,
    command: RevisionCommand,
    actor: ActorContext = Depends(authenticated_issuer_actor),
    service: IssuerReportService = Depends(get_workflow_service),
):
    try:
        return create_revision(service.workflow_store, actor, candidate_id, command)
    except WorkflowError as exc:
        _raise_http(exc)


@router.post("/candidates/{candidate_id}/validations", status_code=201)
def validate_candidate_route(
    candidate_id: UUID,
    revision_id: UUID | None = None,
    actor: ActorContext = Depends(authenticated_issuer_actor),
    service: IssuerReportService = Depends(get_workflow_service),
):
    try:
        return validate_observation(service.workflow_store, actor, candidate_id, revision_id)
    except WorkflowError as exc:
        _raise_http(exc)


@router.post("/candidates/{candidate_id}/review-decisions", status_code=201)
def review_candidate(
    candidate_id: UUID,
    command: ReviewCommand,
    actor: ActorContext = Depends(authenticated_issuer_actor),
    service: IssuerReportService = Depends(get_workflow_service),
):
    try:
        return decide_review(service.workflow_store, actor, candidate_id, command)
    except WorkflowError as exc:
        _raise_http(exc)


@router.get("/{report_id}/approved-observations")
def approved_observations(
    report_id: UUID,
    actor: ActorContext = Depends(authenticated_issuer_actor),
    service: IssuerReportService = Depends(get_workflow_service),
):
    try:
        return list_approved_observations(service.workflow_store, actor, report_id)
    except WorkflowError as exc:
        _raise_http(exc)



@router.post("/{report_id}/valuations/dcf")
def value_report_from_approved_observations(
    report_id: UUID,
    command: ApprovedObservationDCFRequest,
    actor: ActorContext = Depends(authenticated_issuer_actor),
    service: IssuerReportService = Depends(get_workflow_service),
):
    """Calculate FCFF DCF using only explicitly mapped, currently approved facts."""
    store = service.workflow_store
    run_id = uuid4()
    now = datetime.now(UTC)

    # Keep the approved-fact read, candidate locks, re-read, and audit insert in
    # one transaction. The second read happens after row locks are acquired so
    # a concurrent correction cannot make an old approval feed this valuation.
    with store.transaction():
        report = store.get_report(report_id)
        if report is None:
            raise HTTPException(status_code=404, detail="Issuer report not found.")
        if not actor.has_any_role_for_issuer({Role.ANALYST, Role.DATA_ADMIN}, report.issuer_code):
            raise HTTPException(
                status_code=403,
                detail="An issuer-scoped analyst or data-admin role is required to run a valuation.",
            )
        try:
            initial_approved = list_approved_observations(store, actor, report_id)
            for item in initial_approved:
                store.lock_candidate(UUID(str(item["candidate_id"])))
            approved = list_approved_observations(store, actor, report_id)
            valuation = calculate_dcf_from_approved_observations(
                report=report,
                observations=approved,
                request=command,
            )
        except WorkflowError as exc:
            _raise_http(exc)
        except LookupError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None
        except (ApprovedObservationValuationError, CalculationInputError) as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from None

        store.append_audit_event(AuditEvent(
            entity_type="valuation_run",
            entity_id=run_id,
            event_type="valuation.calculated",
            actor_id=actor.actor_id,
            actor_roles=actor.role_labels,
            occurred_at=now,
            correlation_id=actor.correlation_id,
            references={
                "report_id": str(report_id),
                "calculation": valuation.calculation,
                "methodology_version": valuation.methodology_version,
                "input_sha256": valuation.provenance.input_sha256,
                "result_sha256": valuation.provenance.result_sha256,
                "source_candidate_ids": ",".join(
                    item["candidate_id"] for item in valuation.source_observations
                ),
            },
        ))

    return {
        "valuation_run_id": str(run_id),
        "calculation": valuation.calculation,
        "methodology_version": valuation.methodology_version,
        "valuation_date": command.valuation_date.isoformat(),
        "currency_code": command.currency_code,
        "result": _serialize(valuation.result),
        "provenance": {
            "input_snapshot": valuation.provenance.input_snapshot,
            "result_snapshot": valuation.provenance.result_snapshot,
            "input_sha256": valuation.provenance.input_sha256,
            "result_sha256": valuation.provenance.result_sha256,
        },
        "source_observations": list(valuation.source_observations),
        "publication_note": (
            "This calculation is an internal research output. Source rights "
            "must be reviewed separately before public display or redistribution."
        ),
    }
