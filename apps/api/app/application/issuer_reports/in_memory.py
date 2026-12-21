"""In-memory adapters for tests and local, non-production use only.

They exist to prove the workflow and its transaction semantics before any
database migration is approved. They are not durable and not a substitute for
the PostgreSQL adapter, constraints and RLS required for production.
"""
from collections.abc import Iterator
from contextlib import contextmanager
from uuid import UUID

from app.domains.governance.evidence import EvidenceArtifact, ExtractionRun
from app.domains.governance.issuer_report import IssuerReport
from app.domains.governance.models import ObservationCandidate

from .models import AuditEvent


class InMemoryWorkflowStore:
    def __init__(self) -> None:
        self._reports: dict[UUID, IssuerReport] = {}
        self._evidence: dict[UUID, EvidenceArtifact] = {}
        self._evidence_report: dict[UUID, UUID] = {}
        self._runs: dict[UUID, ExtractionRun] = {}
        self._candidates: dict[UUID, ObservationCandidate] = {}
        self._validations: dict[UUID, object] = {}
        self._revisions: dict[UUID, object] = {}
        self._audit: list[AuditEvent] = []

    # -- transaction -----------------------------------------------------
    @contextmanager
    def transaction(self) -> Iterator[None]:
        snapshot = (
            dict(self._reports),
            dict(self._evidence),
            dict(self._evidence_report),
            dict(self._runs),
            dict(self._candidates),
            dict(self._validations),
            dict(self._revisions),
            list(self._audit),
        )
        try:
            yield
        except BaseException:
            (
                self._reports,
                self._evidence,
                self._evidence_report,
                self._runs,
                self._candidates,
                self._validations,
                self._revisions,
                self._audit,
            ) = snapshot
            raise

    # -- reports ---------------------------------------------------------
    def add_report(self, report: IssuerReport) -> None:
        if report.id in self._reports:
            raise ValueError("report already exists")
        self._reports[report.id] = report

    def get_report(self, report_id: UUID) -> IssuerReport | None:
        return self._reports.get(report_id)

    def list_reports(self) -> tuple[IssuerReport, ...]:
        return tuple(sorted(self._reports.values(), key=lambda item: (item.registered_at, str(item.id)), reverse=True))

    # -- evidence --------------------------------------------------------
    def add_evidence(self, report_id: UUID, artifact: EvidenceArtifact) -> None:
        if artifact.id in self._evidence:
            raise ValueError("evidence already exists")
        self._evidence[artifact.id] = artifact
        self._evidence_report[artifact.id] = report_id

    def get_evidence(self, artifact_id: UUID) -> EvidenceArtifact | None:
        return self._evidence.get(artifact_id)

    def get_evidence_report_id(self, artifact_id: UUID) -> UUID | None:
        return self._evidence_report.get(artifact_id)

    def list_evidence(self, report_id: UUID) -> tuple[EvidenceArtifact, ...]:
        return tuple(
            sorted(
                (a for a in self._evidence.values() if self._evidence_report[a.id] == report_id),
                key=lambda a: (a.retrieved_at, str(a.id)),
            )
        )

    def find_evidence_by_sha256(
        self, report_id: UUID, sha256: str
    ) -> EvidenceArtifact | None:
        for artifact in self.list_evidence(report_id):
            if artifact.sha256.lower() == sha256.lower():
                return artifact
        return None

    # -- extraction runs -------------------------------------------------
    def add_extraction_run(self, run: ExtractionRun) -> None:
        if run.id in self._runs:
            raise ValueError("extraction run already exists")
        self._runs[run.id] = run

    def get_extraction_run(self, run_id: UUID) -> ExtractionRun | None:
        return self._runs.get(run_id)

    def list_extraction_runs(self, report_id: UUID) -> tuple[ExtractionRun, ...]:
        return tuple(
            sorted(
                (
                    r
                    for r in self._runs.values()
                    if self._evidence_report.get(r.evidence_artifact_id) == report_id
                ),
                key=lambda r: (r.started_at, str(r.id)),
            )
        )

    # -- candidates ------------------------------------------------------
    def add_candidate(self, candidate: ObservationCandidate) -> None:
        if candidate.id in self._candidates:
            raise ValueError("candidate already exists")
        self._candidates[candidate.id] = candidate

    def list_candidates(self, report_id: UUID) -> tuple[ObservationCandidate, ...]:
        artifact_ids = {a for a, r in self._evidence_report.items() if r == report_id}
        return tuple(
            sorted(
                (
                    c
                    for c in self._candidates.values()
                    if c.source.evidence_artifact_id in artifact_ids
                ),
                key=lambda c: (c.concept_code, c.period_end, str(c.id)),
            )
        )

    def get_candidate(self, candidate_id: UUID) -> ObservationCandidate | None:
        return self._candidates.get(candidate_id)

    def list_validation_records(self, candidate_id: UUID):
        return tuple(sorted(
            (record for record in self._validations.values() if record.candidate_id == candidate_id),
            key=lambda record: (record.checked_at, str(record.id)),
        ))

    def add_validation_record(self, record) -> None:
        self._validations[record.id] = record

    def list_revisions(self, candidate_id: UUID):
        return tuple(sorted(
            (item for item in self._revisions.values() if item.candidate_id == candidate_id),
            key=lambda item: item.revision_number,
        ))

    def add_revision(self, revision) -> None:
        self._revisions[revision.id] = revision

    # -- audit -----------------------------------------------------------
    def append_audit_event(self, event: AuditEvent) -> None:
        self._audit.append(event)

    def list_audit_events(self, entity_id: UUID) -> tuple[AuditEvent, ...]:
        return tuple(e for e in self._audit if e.entity_id == entity_id)


class InMemoryEvidenceObjectStore:
    def __init__(self) -> None:
        self._objects: dict[str, bytes] = {}

    def put(self, key: str, content: bytes) -> None:
        self._objects[key] = content

    def get(self, key: str) -> bytes:
        if key not in self._objects:
            raise FileNotFoundError("Evidence object was not found.")
        return self._objects[key]

    def delete(self, key: str) -> None:
        self._objects.pop(key, None)

    def has(self, key: str) -> bool:
        return key in self._objects
