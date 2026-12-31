"""Use cases for report intake, evidence registration, extraction and candidates.

Scope of this module: everything up to recording unreviewed extraction
candidates. Corrections, validation, review, lineage and approved-only
selection are separate, later increments. Nothing here approves data.

Server-derived, never client-supplied: actor identity and roles, timestamps
of record, evidence hash and size, storage key, rights status, and candidate
source provenance (copied from the registered evidence artifact).
"""
import hashlib
from collections.abc import Callable, Sequence
from datetime import UTC, datetime
from uuid import UUID, uuid4

from app.domains.governance.evidence import (
    EvidenceArtifact,
    ExtractionMethod,
    ExtractionRun,
    ExtractionStatus,
    SourceRightsStatus,
)
from app.domains.governance.issuer_report import IssuerReport
from app.domains.governance.models import ObservationCandidate, SourceReference

from .context import (
    ActorContext,
    AuthorizationError,
    ConflictError,
    InvalidInputError,
    NotFoundError,
    Role,
)
from .models import (
    AuditEvent,
    CandidateInput,
    EvidenceArtifactSummary,
    RecordExtractionRunCommand,
    RegisterEvidenceCommand,
    RegisterReportCommand,
    ReportWorkspace,
)
from .ports import EvidenceObjectStore, WorkflowStore

DEFAULT_MAX_EVIDENCE_BYTES = 50 * 1024 * 1024
ALLOWED_MEDIA_TYPES = frozenset({"application/pdf", "text/csv"})

_WRITE_ROLES = frozenset({Role.ANALYST})
_WORKSPACE_ROLES = frozenset(
    {Role.ANALYST, Role.VALIDATOR, Role.REVIEWER, Role.DATA_ADMIN}
)


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _require_issuer_role(ctx: ActorContext, allowed: frozenset[Role], issuer_code: str, action: str) -> None:
    if not ctx.has_any_role_for_issuer(allowed, issuer_code):
        raise AuthorizationError(f"Not permitted to {action} for issuer {issuer_code}.")


def _verify_media(content: bytes, media_type: str) -> None:
    if media_type not in ALLOWED_MEDIA_TYPES:
        raise InvalidInputError(f"Media type {media_type!r} is not permitted.")
    if media_type == "application/pdf" and not content.startswith(b"%PDF-"):
        raise InvalidInputError("File content is not a PDF despite the declared media type.")
    if media_type == "text/csv":
        try:
            content.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise InvalidInputError("CSV evidence must be UTF-8 text.") from exc


class IssuerReportService:
    def __init__(
        self,
        store: WorkflowStore,
        object_store: EvidenceObjectStore,
        *,
        clock: Callable[[], datetime] = _utc_now,
        max_evidence_bytes: int = DEFAULT_MAX_EVIDENCE_BYTES,
    ) -> None:
        self._store = store
        self._objects = object_store
        self._clock = clock
        self._max_bytes = max_evidence_bytes

    @property
    def workflow_store(self) -> WorkflowStore:
        """Expose the configured persistence port to adjacent workflow use cases."""
        return self._store

    # -- helpers ---------------------------------------------------------
    def _now(self) -> datetime:
        now = self._clock()
        if now.tzinfo is None or now.utcoffset() is None:
            raise RuntimeError("Service clock must return timezone-aware datetimes.")
        return now

    def _audit(
        self,
        ctx: ActorContext,
        *,
        entity_type: str,
        entity_id: UUID,
        event_type: str,
        occurred_at: datetime,
        references: dict[str, str] | None = None,
    ) -> None:
        self._store.append_audit_event(
            AuditEvent(
                entity_type=entity_type,
                entity_id=entity_id,
                event_type=event_type,
                actor_id=ctx.actor_id,
                actor_roles=ctx.role_labels,
                occurred_at=occurred_at,
                correlation_id=ctx.correlation_id,
                references=references or {},
            )
        )

    def _report_or_404(self, report_id: UUID) -> IssuerReport:
        report = self._store.get_report(report_id)
        if report is None:
            raise NotFoundError("Issuer report not found.")
        return report

    # -- use cases -------------------------------------------------------
    def list_reports(self, ctx: ActorContext) -> tuple[IssuerReport, ...]:
        """List only reports visible through the actor's global or issuer grant."""
        return tuple(
            report for report in self._store.list_reports()
            if ctx.has_any_role_for_issuer(_WORKSPACE_ROLES, report.issuer_code)
        )

    def list_candidate_revisions(self, ctx: ActorContext, candidate_id: UUID):
        candidate = self._store.get_candidate(candidate_id)
        if candidate is None:
            raise NotFoundError("Observation candidate not found.")
        if not ctx.has_any_role_for_issuer(_WORKSPACE_ROLES, candidate.issuer_code):
            raise AuthorizationError(
                f"Not permitted to view revision history for issuer {candidate.issuer_code}."
            )
        return self._store.list_revisions(candidate_id)

    def list_candidate_validations(self, ctx: ActorContext, candidate_id: UUID):
        candidate = self._store.get_candidate(candidate_id)
        if candidate is None:
            raise NotFoundError("Observation candidate not found.")
        if not ctx.has_any_role_for_issuer(_WORKSPACE_ROLES, candidate.issuer_code):
            raise AuthorizationError(
                f"Not permitted to view validation history for issuer {candidate.issuer_code}."
            )
        return self._store.list_validation_records(candidate_id)

    def register_report(
        self, ctx: ActorContext, command: RegisterReportCommand
    ) -> IssuerReport:
        _require_issuer_role(ctx, _WRITE_ROLES, command.issuer_code, "register an issuer report")
        now = self._now()
        try:
            report = IssuerReport(
                **command.model_dump(),
                registered_by=ctx.actor_id,
                registered_at=now,
            )
        except ValueError as exc:
            raise InvalidInputError(str(exc)) from exc
        with self._store.transaction():
            self._store.add_report(report)
            self._audit(
                ctx,
                entity_type="issuer_report",
                entity_id=report.id,
                event_type="report.registered",
                occurred_at=now,
                references={"issuer_code": report.issuer_code},
            )
        return report

    def register_evidence(
        self, ctx: ActorContext, report_id: UUID, command: RegisterEvidenceCommand
    ) -> EvidenceArtifactSummary:
        report = self._report_or_404(report_id)
        _require_issuer_role(ctx, _WRITE_ROLES, report.issuer_code, "register report evidence")
        content = command.content
        if not content:
            raise InvalidInputError("Evidence content must not be empty.")
        if len(content) > self._max_bytes:
            raise InvalidInputError("Evidence exceeds the maximum permitted size.")
        _verify_media(content, command.media_type)

        sha256 = hashlib.sha256(content).hexdigest()
        if command.claimed_sha256 and command.claimed_sha256.lower() != sha256:
            raise InvalidInputError("Supplied SHA-256 does not match the uploaded content.")

        now = self._now()
        if command.retrieved_at.tzinfo is None or command.retrieved_at.utcoffset() is None:
            raise InvalidInputError("retrieved_at must include a timezone.")
        if command.retrieved_at > now:
            raise InvalidInputError("retrieved_at cannot be in the future.")

        artifact_id = uuid4()
        key = f"evidence/{report_id}/{artifact_id}"
        try:
            artifact = EvidenceArtifact(
                id=artifact_id,
                source_name=command.source_name,
                title=command.title,
                media_type=command.media_type,
                byte_size=len(content),
                sha256=sha256,
                private_storage_key=key,
                source_url=command.source_url,
                published_at=command.published_at,
                retrieved_at=command.retrieved_at,
                rights_status=SourceRightsStatus.UNASSESSED,
            )
        except ValueError as exc:
            raise InvalidInputError(str(exc)) from exc

        self._objects.put(key, content)
        try:
            with self._store.transaction():
                if self._store.find_evidence_by_sha256(report_id, sha256) is not None:
                    raise ConflictError(
                        "This exact file is already registered for the report."
                    )
                self._store.add_evidence(report_id, artifact)
                self._audit(
                    ctx,
                    entity_type="evidence_artifact",
                    entity_id=artifact.id,
                    event_type="evidence.registered",
                    occurred_at=now,
                    references={"report_id": str(report_id), "sha256": sha256},
                )
        except BaseException:
            self._objects.delete(key)
            raise
        return _summary(artifact)


    def extract_pdf(
        self, ctx: ActorContext, report_id: UUID, evidence_artifact_id: UUID
    ) -> dict[str, object]:
        """Extract PDF statement candidates and record them as unapproved workflow data."""
        report = self._report_or_404(report_id)
        _require_issuer_role(ctx, _WRITE_ROLES, report.issuer_code, "extract report evidence")
        if self._store.get_evidence_report_id(evidence_artifact_id) != report_id:
            raise NotFoundError("Evidence artifact not found for this report.")
        artifact = self._store.get_evidence(evidence_artifact_id)
        if artifact is None or artifact.media_type != "application/pdf":
            raise InvalidInputError("Automated financial extraction requires a registered PDF.")
        try:
            content = self._objects.get(artifact.private_storage_key)
        except (FileNotFoundError, ValueError) as exc:
            raise InvalidInputError("The private source PDF could not be retrieved.") from exc
        if hashlib.sha256(content).hexdigest() != artifact.sha256:
            raise ConflictError("Stored evidence hash does not match the registered source artifact.")

        from .document_extraction import (
            EXTRACTOR_NAME,
            EXTRACTOR_VERSION,
            PDFExtractionError,
            extract_financial_pdf,
        )
        try:
            result = extract_financial_pdf(content, report)
        except PDFExtractionError as exc:
            raise InvalidInputError(str(exc)) from exc

        started_at = self._now()
        method = ExtractionMethod.OCR if result.ocr_pages else ExtractionMethod.PDF_TEXT
        run = self.record_extraction_run(
            ctx,
            report_id,
            RecordExtractionRunCommand(
                evidence_artifact_id=evidence_artifact_id,
                method=method,
                extractor_name=EXTRACTOR_NAME,
                extractor_version=EXTRACTOR_VERSION,
                status=ExtractionStatus.COMPLETED,
                started_at=started_at,
                completed_at=self._now(),
                output_sha256=result.output_sha256,
            ),
        )
        candidates = (
            self.record_candidates(ctx, run.id, result.candidates)
            if result.candidates
            else ()
        )
        return {
            "run": run,
            "candidate_count": len(candidates),
            "candidates": candidates,
            "page_count": result.page_count,
            "financial_pages": result.financial_pages,
            "tables_detected": result.tables_detected,
            "ocr_pages": result.ocr_pages,
            "warnings": result.warnings,
            "approval_note": "All extracted candidates are unapproved and require the existing independent validation and reviewer workflow.",
        }

    def record_extraction_run(
        self, ctx: ActorContext, report_id: UUID, command: RecordExtractionRunCommand
    ) -> ExtractionRun:
        """Record one finished manual/import extraction attempt.

        Runs are immutable. A two-phase running-then-completed lifecycle is
        deferred until an automated extractor exists to need it.
        """
        report = self._report_or_404(report_id)
        _require_issuer_role(ctx, _WRITE_ROLES, report.issuer_code, "record an extraction run")
        if command.status is ExtractionStatus.RUNNING:
            raise InvalidInputError(
                "Only finished extraction runs (completed or failed) can be recorded."
            )
        if self._store.get_evidence_report_id(command.evidence_artifact_id) != report_id:
            raise NotFoundError("Evidence artifact not found for this report.")
        now = self._now()
        if command.started_at > now or (
            command.completed_at is not None and command.completed_at > now
        ):
            raise InvalidInputError("Extraction timestamps cannot be in the future.")
        try:
            run = ExtractionRun(
                evidence_artifact_id=command.evidence_artifact_id,
                method=command.method,
                extractor_name=command.extractor_name,
                extractor_version=command.extractor_version,
                initiated_by=ctx.actor_id,
                started_at=command.started_at,
                completed_at=command.completed_at,
                status=command.status,
                output_sha256=command.output_sha256,
                failure_reason=command.failure_reason,
            )
        except ValueError as exc:
            raise InvalidInputError(str(exc)) from exc
        with self._store.transaction():
            self._store.add_extraction_run(run)
            self._audit(
                ctx,
                entity_type="extraction_run",
                entity_id=run.id,
                event_type="extraction_run.recorded",
                occurred_at=now,
                references={
                    "report_id": str(report_id),
                    "evidence_artifact_id": str(run.evidence_artifact_id),
                    "status": run.status.value,
                },
            )
        return run

    def record_candidates(
        self,
        ctx: ActorContext,
        run_id: UUID,
        inputs: Sequence[CandidateInput],
    ) -> tuple[ObservationCandidate, ...]:
        """Record unreviewed candidates for a completed run, all or nothing."""
        if not inputs:
            raise InvalidInputError("At least one candidate is required.")
        run = self._store.get_extraction_run(run_id)
        if run is None:
            raise NotFoundError("Extraction run not found.")
        if run.status is not ExtractionStatus.COMPLETED:
            raise ConflictError("Candidates can only be recorded for a completed run.")
        artifact = self._store.get_evidence(run.evidence_artifact_id)
        report_id = self._store.get_evidence_report_id(run.evidence_artifact_id)
        if artifact is None or report_id is None:
            raise NotFoundError("Evidence for the extraction run was not found.")
        report = self._report_or_404(report_id)
        _require_issuer_role(ctx, _WRITE_ROLES, report.issuer_code, "record extraction candidates")

        now = self._now()
        keys: set[tuple[str, object, object, str]] = set()
        built: list[ObservationCandidate] = []
        for item in inputs:
            if item.period_end > report.period_end:
                raise InvalidInputError(
                    f"{item.concept_code}: period_end is after the report's period end."
                )
            if item.currency_code is not None and item.currency_code != report.reporting_currency:
                raise InvalidInputError(
                    f"{item.concept_code}: currency {item.currency_code} differs from the "
                    f"report's reporting currency {report.reporting_currency}."
                )
            key = (item.concept_code, item.period_start, item.period_end, item.locator)
            if key in keys:
                raise ConflictError(
                    f"{item.concept_code}: duplicate candidate for the same period and locator."
                )
            keys.add(key)
            try:
                source = SourceReference(
                    source_name=artifact.source_name,
                    source_url=artifact.source_url,
                    evidence_artifact_id=artifact.id,
                    document_title=artifact.title,
                    publication_date=(
                        artifact.published_at.date() if artifact.published_at else None
                    ),
                    retrieved_at=artifact.retrieved_at,
                    locator=item.locator,
                    document_sha256=artifact.sha256,
                )
                built.append(
                    ObservationCandidate(
                        concept_code=item.concept_code,
                        issuer_code=report.issuer_code,
                        period_start=item.period_start,
                        period_end=item.period_end,
                        value=item.value,
                        currency_code=item.currency_code,
                        unit=item.unit,
                        scale=item.scale,
                        reported_label=item.reported_label,
                        source=source,
                        submitted_by=ctx.actor_id,
                        submitted_at=now,
                        missing_reason=item.missing_reason,
                        extraction_run_id=run.id,
                        confidence_score=item.confidence_score,
                    )
                )
            except ValueError as exc:
                raise InvalidInputError(f"{item.concept_code}: {exc}") from exc

        with self._store.transaction():
            existing = {
                (c.concept_code, c.period_start, c.period_end, c.source.locator)
                for c in self._store.list_candidates(report_id)
                if c.extraction_run_id == run.id
            }
            for candidate in built:
                signature = (
                    candidate.concept_code,
                    candidate.period_start,
                    candidate.period_end,
                    candidate.source.locator,
                )
                if signature in existing:
                    raise ConflictError(
                        f"{candidate.concept_code}: already recorded for this run."
                    )
                self._store.add_candidate(candidate)
                self._audit(
                    ctx,
                    entity_type="observation_candidate",
                    entity_id=candidate.id,
                    event_type="candidate.recorded",
                    occurred_at=now,
                    references={
                        "report_id": str(report_id),
                        "extraction_run_id": str(run.id),
                        "concept_code": candidate.concept_code,
                    },
                )
        return tuple(built)

    def get_workspace(self, ctx: ActorContext, report_id: UUID) -> ReportWorkspace:
        report = self._report_or_404(report_id)
        _require_issuer_role(ctx, _WORKSPACE_ROLES, report.issuer_code, "view the report workspace")
        evidence = self._store.list_evidence(report_id)
        runs = self._store.list_extraction_runs(report_id)
        candidates = self._store.list_candidates(report_id)
        if candidates:
            status = "extracted"
        elif runs and any(r.status is ExtractionStatus.FAILED for r in runs):
            status = "extraction_failed"
        elif evidence:
            status = "received"
        else:
            status = "registered"
        return ReportWorkspace(
            report=report,
            evidence=tuple(_summary(a) for a in evidence),
            extraction_runs=runs,
            candidates=candidates,
            derived_status=status,
            counts={
                "evidence": len(evidence),
                "extraction_runs": len(runs),
                "candidates": len(candidates),
            },
        )


def _summary(artifact: EvidenceArtifact) -> EvidenceArtifactSummary:
    return EvidenceArtifactSummary(
        id=artifact.id,
        source_name=artifact.source_name,
        title=artifact.title,
        media_type=artifact.media_type,
        byte_size=artifact.byte_size,
        sha256=artifact.sha256,
        source_url=str(artifact.source_url) if artifact.source_url else None,
        published_at=artifact.published_at,
        retrieved_at=artifact.retrieved_at,
        rights_status=artifact.rights_status,
        rights_notes=artifact.rights_notes,
    )
