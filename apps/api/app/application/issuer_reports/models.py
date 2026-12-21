"""Commands, audit events and read models for the issuer-report workflow.

Commands never carry actor identity, roles, timestamps, hashes, storage keys,
rights status or approval state; the service derives those server-side.
"""
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, HttpUrl

from app.domains.governance.evidence import (
    ExtractionMethod,
    ExtractionRun,
    ExtractionStatus,
    SourceRightsStatus,
)
from app.domains.governance.issuer_report import (
    ConsolidationScope,
    IssuerReport,
    ReportPeriodType,
)
from app.domains.governance.models import EvidenceModel, ObservationCandidate


class Command(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)


class RegisterReportCommand(Command):
    issuer_code: Annotated[str, Field(min_length=1, max_length=32)]
    title: Annotated[str, Field(min_length=1, max_length=300)]
    period_type: ReportPeriodType
    period_start: date
    period_end: date
    consolidation_scope: ConsolidationScope = ConsolidationScope.UNKNOWN
    reporting_currency: Annotated[str, Field(pattern=r"^[A-Z]{3}$")]


class RegisterEvidenceCommand(Command):
    source_name: Annotated[str, Field(min_length=2, max_length=200)]
    title: Annotated[str, Field(min_length=1, max_length=300)]
    media_type: Annotated[str, Field(pattern=r"^[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+$")]
    content: bytes
    source_url: HttpUrl | None = None
    published_at: datetime | None = None
    retrieved_at: datetime
    # Advisory only: the server computes the authoritative hash and rejects a mismatch.
    claimed_sha256: Annotated[str | None, Field(pattern=r"^[a-fA-F0-9]{64}$")] = None


class RecordExtractionRunCommand(Command):
    evidence_artifact_id: UUID
    method: ExtractionMethod
    extractor_name: Annotated[str, Field(min_length=1, max_length=120)]
    extractor_version: Annotated[str, Field(min_length=1, max_length=80)]
    status: ExtractionStatus
    started_at: datetime
    completed_at: datetime | None = None
    output_sha256: Annotated[str | None, Field(pattern=r"^[a-fA-F0-9]{64}$")] = None
    failure_reason: Annotated[str | None, Field(max_length=1000)] = None


class CandidateInput(Command):
    concept_code: Annotated[str, Field(pattern=r"^[A-Z][A-Z0-9_.-]{1,63}$")]
    period_start: date
    period_end: date
    value: Decimal | None
    missing_reason: Annotated[str | None, Field(max_length=500)] = None
    currency_code: Annotated[str | None, Field(pattern=r"^[A-Z]{3}$")] = None
    unit: Annotated[str, Field(min_length=1, max_length=40)]
    scale: Annotated[str, Field(min_length=1, max_length=20)] = "units"
    reported_label: Annotated[str, Field(min_length=1, max_length=300)]
    locator: Annotated[str, Field(min_length=1, max_length=500)]
    confidence_score: float | None = Field(default=None, ge=0, le=1)


class AuditEvent(EvidenceModel):
    """Append-only record of one state change."""

    id: UUID = Field(default_factory=uuid4)
    entity_type: str
    entity_id: UUID
    event_type: str
    actor_id: str
    actor_roles: tuple[str, ...]
    occurred_at: datetime
    correlation_id: str
    references: dict[str, str] = Field(default_factory=dict)


class EvidenceArtifactSummary(EvidenceModel):
    """Evidence metadata safe to return to clients: no private storage key."""

    id: UUID
    source_name: str
    title: str
    media_type: str
    byte_size: int
    sha256: str
    source_url: str | None
    published_at: datetime | None
    retrieved_at: datetime
    rights_status: SourceRightsStatus
    rights_notes: str | None


class ReportWorkspace(EvidenceModel):
    """Everything recorded for one report; no value here is approved data."""

    report: IssuerReport
    evidence: tuple[EvidenceArtifactSummary, ...]
    extraction_runs: tuple[ExtractionRun, ...]
    candidates: tuple[ObservationCandidate, ...]
    derived_status: str
    counts: dict[str, int] = Field(default_factory=dict)


__all__ = [
    "AuditEvent",
    "CandidateInput",
    "Command",
    "EvidenceArtifactSummary",
    "RecordExtractionRunCommand",
    "RegisterEvidenceCommand",
    "RegisterReportCommand",
    "ReportWorkspace",
]
