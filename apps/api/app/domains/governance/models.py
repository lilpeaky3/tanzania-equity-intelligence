from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from typing import Annotated
from uuid import UUID, uuid4

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    field_validator,
    model_validator,
)


class EvidenceModel(BaseModel):
    """Base for domain records that must not be mutated after creation."""

    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
        str_strip_whitespace=True,
    )


class ReviewStatus(StrEnum):
    PENDING = "pending"
    VALIDATED = "validated"
    APPROVED = "approved"
    REJECTED = "rejected"


class IssueSeverity(StrEnum):
    INFO = "info"
    WARNING = "warning"
    ERROR = "error"


class SourceReference(EvidenceModel):
    source_name: Annotated[str, Field(min_length=2, max_length=200)]
    source_url: HttpUrl | None = None
    evidence_artifact_id: UUID | None = None
    document_title: Annotated[str | None, Field(max_length=300)] = None
    publication_date: date | None = None
    retrieved_at: datetime
    locator: Annotated[str, Field(min_length=1, max_length=500)]
    document_sha256: Annotated[str | None, Field(pattern=r"^[a-fA-F0-9]{64}$")] = None

    @field_validator("retrieved_at")
    @classmethod
    def retrieved_at_must_be_timezone_aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("retrieved_at must include a timezone")
        return value

    @model_validator(mode="after")
    def publication_must_not_follow_retrieval(self) -> "SourceReference":
        if self.publication_date is not None and self.publication_date > self.retrieved_at.date():
            raise ValueError("publication_date cannot follow the retrieval date")
        return self


class ObservationCandidate(EvidenceModel):
    """A sourced, normalised fact awaiting validation/review; not approved data."""

    id: UUID = Field(default_factory=uuid4)
    concept_code: Annotated[str, Field(pattern=r"^[A-Z][A-Z0-9_.-]{1,63}$")]
    issuer_code: Annotated[str, Field(min_length=1, max_length=32)]
    period_start: date
    period_end: date
    value: Decimal | None
    currency_code: Annotated[str | None, Field(pattern=r"^[A-Z]{3}$")] = None
    unit: Annotated[str, Field(min_length=1, max_length=40)]
    scale: Annotated[str, Field(min_length=1, max_length=20)] = "units"
    reported_label: Annotated[str, Field(min_length=1, max_length=300)]
    source: SourceReference
    submitted_by: Annotated[str, Field(min_length=1, max_length=200)]
    submitted_at: datetime
    missing_reason: Annotated[str | None, Field(max_length=500)] = None
    extraction_run_id: UUID | None = None
    confidence_score: float | None = Field(default=None, ge=0, le=1)

    @field_validator("submitted_at")
    @classmethod
    def submitted_at_must_be_timezone_aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("submitted_at must include a timezone")
        return value

    @model_validator(mode="after")
    def validate_period_and_missing_value(self) -> "ObservationCandidate":
        if self.period_end < self.period_start:
            raise ValueError("period_end must be on or after period_start")
        if self.value is None and not self.missing_reason:
            raise ValueError("missing_reason is required when value is absent")
        if self.value is not None and self.missing_reason is not None:
            raise ValueError("missing_reason must be absent when a value is supplied")
        if self.extraction_run_id is not None and self.source.evidence_artifact_id is None:
            raise ValueError("extraction_run_id requires a linked evidence_artifact_id")
        if self.currency_code is not None and len(self.currency_code) != 3:
            raise ValueError("currency_code must be an ISO-style three-letter code")
        return self


class ValidationIssue(EvidenceModel):
    rule_code: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_.-]{1,63}$")]
    severity: IssueSeverity
    message: Annotated[str, Field(min_length=1, max_length=1000)]


class ValidationReport(EvidenceModel):
    id: UUID = Field(default_factory=uuid4)
    candidate_id: UUID
    observation_revision_id: UUID | None = None
    checked_at: datetime
    ruleset_version: Annotated[str, Field(min_length=1, max_length=40)]
    issues: tuple[ValidationIssue, ...] = ()

    @field_validator("checked_at")
    @classmethod
    def checked_at_must_be_timezone_aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("checked_at must include a timezone")
        return value

    @property
    def has_errors(self) -> bool:
        return any(issue.severity is IssueSeverity.ERROR for issue in self.issues)


class ReviewDecision(EvidenceModel):
    candidate_id: UUID
    observation_revision_id: UUID | None = None
    decision: ReviewStatus
    actor_id: Annotated[str, Field(min_length=1, max_length=200)]
    decided_at: datetime
    reason: Annotated[str | None, Field(max_length=1000)] = None
    validation_report_id: UUID | None = None

    @field_validator("decided_at")
    @classmethod
    def decided_at_must_be_timezone_aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("decided_at must include a timezone")
        return value

    @model_validator(mode="after")
    def require_reason_for_rejection(self) -> "ReviewDecision":
        if self.decision is ReviewStatus.REJECTED and not self.reason:
            raise ValueError("A rejection requires a documented reason")
        if self.decision in (ReviewStatus.PENDING, ReviewStatus.VALIDATED):
            raise ValueError("A review decision must be approved or rejected")
        return self
