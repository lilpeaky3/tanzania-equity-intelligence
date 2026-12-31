"""PostgreSQL adapter for the issuer-report workflow.

Uses one connection/transaction for each application command. The connection
is scoped to the current request context, not shared across concurrent requests.
"""
from __future__ import annotations

import contextvars
import os
from contextlib import contextmanager
from typing import Iterator
from uuid import UUID

import psycopg

from app.application.db import connect_database
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from app.domains.governance.evidence import EvidenceArtifact, ExtractionRun
from app.domains.governance.issuer_report import IssuerReport
from app.domains.governance.models import ObservationCandidate, SourceReference
from .models import AuditEvent


class PostgresWorkflowStore:
    def __init__(self, database_url: str | None = None) -> None:
        self._database_url = database_url or os.getenv("TEI_DATABASE_URL", "")
        if not self._database_url:
            raise RuntimeError("TEI_DATABASE_URL is required for durable issuer workflow storage.")
        self._connection: contextvars.ContextVar[psycopg.Connection | None] = contextvars.ContextVar(
            "tei_issuer_workflow_connection", default=None
        )

    def _execute(self, query: str, params: tuple = (), *, returning: bool = False):
        active = self._connection.get()
        if active is not None:
            cursor = active.execute(query, params)
            return cursor.fetchone() if returning else None
        with connect_database(self._database_url, row_factory=dict_row) as conn:
            cursor = conn.execute(query, params)
            return cursor.fetchone() if returning else None

    @contextmanager
    def transaction(self) -> Iterator[None]:
        if self._connection.get() is not None:
            raise RuntimeError("Nested issuer workflow transactions are not supported.")
        with connect_database(self._database_url, row_factory=dict_row) as conn:
            token = self._connection.set(conn)
            try:
                with conn.transaction():
                    yield
            finally:
                self._connection.reset(token)

    def check_connection(self) -> None:
        """Verify the configured PostgreSQL connection with a bounded query."""
        with connect_database(self._database_url, connect_timeout=5) as conn:
            conn.execute("select 1")

    def add_report(self, report: IssuerReport) -> None:
        self._execute(
            """insert into public.tei_issuer_reports
            (id,issuer_code,title,period_type,period_start,period_end,consolidation_scope,
             reporting_currency,registered_by,registered_at)
            values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            (report.id,report.issuer_code,report.title,report.period_type.value,
             report.period_start,report.period_end,report.consolidation_scope.value,
             report.reporting_currency,report.registered_by,report.registered_at),
        )

    def get_report(self, report_id: UUID) -> IssuerReport | None:
        row = self._execute("select id,issuer_code,title,period_type,period_start,period_end,consolidation_scope,reporting_currency,registered_by::text as registered_by,registered_at from public.tei_issuer_reports where id=%s",(report_id,),returning=True)
        return IssuerReport.model_validate(row) if row else None

    def list_reports(self) -> tuple[IssuerReport, ...]:
        """Return newest report metadata; authorization is applied by the service."""
        sql = """select id,issuer_code,title,period_type,period_start,period_end,
                 consolidation_scope,reporting_currency,registered_by::text as registered_by,
                 registered_at from public.tei_issuer_reports
                 order by registered_at desc,id desc"""
        active = self._connection.get()
        if active is not None:
            rows = active.execute(sql).fetchall()
        else:
            with connect_database(self._database_url, row_factory=dict_row) as conn:
                rows = conn.execute(sql).fetchall()
        return tuple(IssuerReport.model_validate(row) for row in rows)

    def add_evidence(self, report_id: UUID, artifact: EvidenceArtifact) -> None:
        self._execute(
            """insert into public.tei_evidence_artifacts
            (id,report_id,source_name,title,media_type,byte_size,sha256,private_storage_key,
             source_url,published_at,retrieved_at,rights_status,rights_notes)
            values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            (artifact.id,report_id,artifact.source_name,artifact.title,artifact.media_type,
             artifact.byte_size,artifact.sha256,artifact.private_storage_key,
             str(artifact.source_url) if artifact.source_url else None,artifact.published_at,
             artifact.retrieved_at,artifact.rights_status.value,artifact.rights_notes),
        )

    def _evidence(self, row) -> EvidenceArtifact:
        return EvidenceArtifact.model_validate(row)

    def get_evidence(self, artifact_id: UUID) -> EvidenceArtifact | None:
        row=self._execute("select id,source_name,title,media_type,byte_size,sha256,private_storage_key,source_url,published_at,retrieved_at,rights_status,rights_notes from public.tei_evidence_artifacts where id=%s",(artifact_id,),returning=True)
        return self._evidence(row) if row else None

    def get_evidence_report_id(self, artifact_id: UUID) -> UUID | None:
        row=self._execute("select report_id from public.tei_evidence_artifacts where id=%s",(artifact_id,),returning=True)
        return row["report_id"] if row else None

    def list_evidence(self, report_id: UUID) -> tuple[EvidenceArtifact,...]:
        active=self._connection.get()
        if active is not None:
            rows=active.execute("select id,source_name,title,media_type,byte_size,sha256,private_storage_key,source_url,published_at,retrieved_at,rights_status,rights_notes from public.tei_evidence_artifacts where report_id=%s order by retrieved_at,id",(report_id,)).fetchall()
        else:
            with connect_database(self._database_url,row_factory=dict_row) as conn:
                rows=conn.execute("select * from public.tei_evidence_artifacts where report_id=%s order by retrieved_at,id",(report_id,)).fetchall()
        return tuple(self._evidence(row) for row in rows)

    def find_evidence_by_sha256(self, report_id: UUID, sha256: str) -> EvidenceArtifact | None:
        row=self._execute("select id,source_name,title,media_type,byte_size,sha256,private_storage_key,source_url,published_at,retrieved_at,rights_status,rights_notes from public.tei_evidence_artifacts where report_id=%s and lower(sha256)=lower(%s)",(report_id,sha256),returning=True)
        return self._evidence(row) if row else None

    def add_extraction_run(self, run: ExtractionRun) -> None:
        self._execute(
            """insert into public.tei_extraction_runs
            (id,evidence_artifact_id,method,extractor_name,extractor_version,initiated_by,
             started_at,completed_at,status,output_sha256,failure_reason)
            values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            (run.id,run.evidence_artifact_id,run.method.value,run.extractor_name,
             run.extractor_version,run.initiated_by,run.started_at,run.completed_at,
             run.status.value,run.output_sha256,run.failure_reason),
        )

    def get_extraction_run(self, run_id: UUID) -> ExtractionRun | None:
        row=self._execute("select id,evidence_artifact_id,method,extractor_name,extractor_version,initiated_by::text as initiated_by,started_at,completed_at,status,output_sha256,failure_reason from public.tei_extraction_runs where id=%s",(run_id,),returning=True)
        return ExtractionRun.model_validate(row) if row else None

    def list_extraction_runs(self, report_id: UUID) -> tuple[ExtractionRun,...]:
        active=self._connection.get()
        sql="""select x.id,x.evidence_artifact_id,x.method,x.extractor_name,x.extractor_version,x.initiated_by::text as initiated_by,x.started_at,x.completed_at,x.status,x.output_sha256,x.failure_reason from public.tei_extraction_runs x
        join public.tei_evidence_artifacts e on e.id=x.evidence_artifact_id
        where e.report_id=%s order by x.started_at,x.id"""
        if active is not None:
            rows=active.execute(sql,(report_id,)).fetchall()
        else:
            with connect_database(self._database_url,row_factory=dict_row) as conn:
                rows=conn.execute(sql,(report_id,)).fetchall()
        return tuple(ExtractionRun.model_validate(row) for row in rows)

    def add_candidate(self, candidate: ObservationCandidate) -> None:
        src=candidate.source
        self._execute(
            """insert into public.tei_observation_candidates
            (id,extraction_run_id,concept_code,issuer_code,period_start,period_end,numeric_value,
             missing_reason,currency_code,unit,scale,reported_label,source_locator,submitted_by,submitted_at,extraction_confidence)
            values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            (candidate.id,candidate.extraction_run_id,candidate.concept_code,candidate.issuer_code,
             candidate.period_start,candidate.period_end,candidate.value,candidate.missing_reason,
             candidate.currency_code,candidate.unit,candidate.scale,candidate.reported_label,
             src.locator,candidate.submitted_by,candidate.submitted_at,candidate.confidence_score),
        )

    def list_candidates(self, report_id: UUID) -> tuple[ObservationCandidate,...]:
        sql="""select c.id,c.extraction_run_id,c.concept_code,c.issuer_code,c.period_start,c.period_end,c.numeric_value,c.missing_reason,c.currency_code,c.unit,c.scale,c.reported_label,c.source_locator,c.submitted_by::text as submitted_by,c.submitted_at,c.extraction_confidence,e.id as ev_id,e.source_name,e.source_url,e.title as document_title,
        e.published_at,e.retrieved_at,e.sha256
        from public.tei_observation_candidates c
        join public.tei_extraction_runs x on x.id=c.extraction_run_id
        join public.tei_evidence_artifacts e on e.id=x.evidence_artifact_id
        where e.report_id=%s order by c.concept_code,c.period_end,c.id"""
        active=self._connection.get()
        if active is not None:
            rows=active.execute(sql,(report_id,)).fetchall()
        else:
            with connect_database(self._database_url,row_factory=dict_row) as conn:
                rows=conn.execute(sql,(report_id,)).fetchall()
        result=[]
        for row in rows:
            source=SourceReference(
                source_name=row["source_name"],source_url=row["source_url"],
                evidence_artifact_id=row["ev_id"],document_title=row["document_title"],
                publication_date=row["published_at"].date() if row["published_at"] else None,
                retrieved_at=row["retrieved_at"],locator=row["source_locator"],
                document_sha256=row["sha256"],
            )
            result.append(ObservationCandidate(
                id=row["id"],concept_code=row["concept_code"],issuer_code=row["issuer_code"],
                period_start=row["period_start"],period_end=row["period_end"],
                value=row["numeric_value"],missing_reason=row["missing_reason"],
                currency_code=row["currency_code"],unit=row["unit"],scale=row["scale"],
                reported_label=row["reported_label"],source=source,submitted_by=row["submitted_by"],
                submitted_at=row["submitted_at"],extraction_run_id=row["extraction_run_id"],
                confidence_score=float(row["extraction_confidence"]) if row["extraction_confidence"] is not None else None,
            ))
        return tuple(result)


    def lock_candidate(self, candidate_id: UUID) -> None:
        active = self._connection.get()
        if active is None:
            raise RuntimeError("Candidate row locks require an active workflow transaction.")
        row = active.execute(
            "select id from public.tei_observation_candidates where id=%s for update",
            (candidate_id,),
        ).fetchone()
        if row is None:
            raise LookupError("Observation candidate not found.")

    # -- revision, validation and review persistence --------------------
    def get_candidate(self, candidate_id: UUID) -> ObservationCandidate | None:
        for report_id_row in [self._execute(
            "select r.id from public.tei_issuer_reports r join public.tei_evidence_artifacts e on e.report_id=r.id join public.tei_extraction_runs x on x.evidence_artifact_id=e.id join public.tei_observation_candidates c on c.extraction_run_id=x.id where c.id=%s",
            (candidate_id,), returning=True
        )]:
            if not report_id_row:
                return None
            candidates = self.list_candidates(report_id_row["id"])
            return next((item for item in candidates if item.id == candidate_id), None)
        return None

    def get_candidate_report_id(self, candidate_id: UUID) -> UUID | None:
        row = self._execute(
            "select e.report_id from public.tei_observation_candidates c join public.tei_extraction_runs x on x.id=c.extraction_run_id join public.tei_evidence_artifacts e on e.id=x.evidence_artifact_id where c.id=%s",
            (candidate_id,), returning=True
        )
        return row["report_id"] if row else None

    def list_revisions(self, candidate_id: UUID):
        from .review_workflow import CandidateRevision
        active = self._connection.get()
        sql = "select id,candidate_id,revision_number,numeric_value as value,missing_reason,reported_label,source_locator,reason,created_by::text as created_by,created_at from public.tei_observation_revisions where candidate_id=%s order by revision_number"
        if active is not None:
            rows = active.execute(sql, (candidate_id,)).fetchall()
        else:
            with connect_database(self._database_url, row_factory=dict_row) as conn:
                rows = conn.execute(sql, (candidate_id,)).fetchall()
        return tuple(CandidateRevision.model_validate(row) for row in rows)

    def get_revision(self, revision_id: UUID):
        from .review_workflow import CandidateRevision
        row = self._execute(
            "select id,candidate_id,revision_number,numeric_value as value,missing_reason,reported_label,source_locator,reason,created_by::text as created_by,created_at from public.tei_observation_revisions where id=%s",
            (revision_id,), returning=True
        )
        return CandidateRevision.model_validate(row) if row else None

    def add_revision(self, revision) -> None:
        self._execute(
            "insert into public.tei_observation_revisions(id,candidate_id,revision_number,numeric_value,missing_reason,reported_label,source_locator,reason,created_by,created_at) values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (revision.id,revision.candidate_id,revision.revision_number,revision.value,
             revision.missing_reason,revision.reported_label,revision.source_locator,
             revision.reason,revision.created_by,revision.created_at),
        )

    def add_validation_record(self, record) -> None:
        self._execute(
            "insert into public.tei_candidate_validation_reports(id,candidate_id,revision_id,ruleset_version,result,findings,checked_by,checked_at) values (%s,%s,%s,%s,%s,%s,%s,%s)",
            (record.id,record.candidate_id,record.revision_id,record.ruleset_version,
             record.result,Jsonb(list(record.findings)),record.checked_by,record.checked_at),
        )

    def get_validation_record(self, validation_id: UUID):
        from .review_workflow import ValidationRecord
        row = self._execute(
            "select id,candidate_id,revision_id,ruleset_version,result,findings,checked_by::text as checked_by,checked_at from public.tei_candidate_validation_reports where id=%s",
            (validation_id,), returning=True
        )
        if row:
            row["findings"] = tuple(row["findings"])
        return ValidationRecord.model_validate(row) if row else None

    def list_validation_records(self, candidate_id: UUID):
        from .review_workflow import ValidationRecord
        sql = """select id,candidate_id,revision_id,ruleset_version,result,findings,
                 checked_by::text as checked_by,checked_at
                 from public.tei_candidate_validation_reports
                 where candidate_id=%s order by checked_at,id"""
        active = self._connection.get()
        if active is not None:
            rows = active.execute(sql, (candidate_id,)).fetchall()
        else:
            with connect_database(self._database_url, row_factory=dict_row) as conn:
                rows = conn.execute(sql, (candidate_id,)).fetchall()
        records = []
        for row in rows:
            row["findings"] = tuple(row["findings"])
            records.append(ValidationRecord.model_validate(row))
        return tuple(records)

    def get_review_decision(self, candidate_id: UUID, revision_id: UUID | None):
        from .review_workflow import ReviewRecord
        row = self._execute(
            "select id,candidate_id,revision_id,validation_report_id,decision,reason,reviewer_id::text as reviewer_id,decided_at from public.tei_review_decisions where candidate_id=%s and revision_id is not distinct from %s order by decided_at desc limit 1",
            (candidate_id,revision_id), returning=True
        )
        return ReviewRecord.model_validate(row) if row else None

    def add_review_record(self, record) -> None:
        self._execute(
            "insert into public.tei_review_decisions(id,candidate_id,revision_id,validation_report_id,decision,reason,reviewer_id,decided_at) values (%s,%s,%s,%s,%s,%s,%s,%s)",
            (record.id,record.candidate_id,record.revision_id,record.validation_report_id,
             record.decision,record.reason,record.reviewer_id,record.decided_at),
        )

    def append_workflow_audit(self, ctx, entity_type, entity_id, event_type, occurred_at, references):
        from .models import AuditEvent
        self.append_audit_event(AuditEvent(
            entity_type=entity_type, entity_id=entity_id, event_type=event_type,
            actor_id=ctx.actor_id, actor_roles=tuple(sorted(role.value for role in ctx.roles)),
            occurred_at=occurred_at, correlation_id=ctx.correlation_id, references=references,
        ))

    def list_approved_observations(self, report_id: UUID):
        """Return only approved values for each candidate's current revision.

        A later correction invalidates the analytical use of an older approval
        until the new revision is independently validated and reviewed.
        """
        sql = """select distinct on (c.id)
            c.id as candidate_id,c.issuer_code,c.concept_code,c.period_start,c.period_end,
            case when d.revision_id is not null then rv.numeric_value else c.numeric_value end as value,
            case when d.revision_id is not null then rv.missing_reason else c.missing_reason end as missing_reason,
            c.currency_code,c.unit,c.scale,
            case when d.revision_id is not null then rv.reported_label else c.reported_label end as reported_label,
            case when d.revision_id is not null then rv.source_locator else c.source_locator end as source_locator,
            e.id as evidence_artifact_id,e.source_name,e.title as source_title,e.source_url,
            e.sha256 as source_sha256,e.published_at,e.retrieved_at,e.rights_status,
            d.revision_id,d.validation_report_id,d.reviewer_id::text as approved_by,d.decided_at
          from public.tei_observation_candidates c
          join public.tei_extraction_runs x on x.id=c.extraction_run_id
          join public.tei_evidence_artifacts e on e.id=x.evidence_artifact_id
          join public.tei_review_decisions d on d.candidate_id=c.id
          left join public.tei_observation_revisions rv on rv.id=d.revision_id
          where e.report_id=%s and d.decision='approved'
            and not exists (select 1 from public.tei_review_decisions newer
              where newer.candidate_id=d.candidate_id
                and (newer.decided_at,newer.id)>(d.decided_at,d.id))
            and (
              (d.revision_id is null and not exists (
                select 1 from public.tei_observation_revisions any_revision
                where any_revision.candidate_id=c.id
              ))
              or
              (d.revision_id is not null and d.revision_id = (
                select latest_revision.id from public.tei_observation_revisions latest_revision
                where latest_revision.candidate_id=c.id
                order by latest_revision.revision_number desc
                limit 1
              ))
            )
          order by c.id,d.decided_at desc"""
        active = self._connection.get()
        if active is not None:
            return active.execute(sql, (report_id,)).fetchall()
        with connect_database(self._database_url, row_factory=dict_row) as conn:
            return conn.execute(sql, (report_id,)).fetchall()

    def append_audit_event(self, event: AuditEvent) -> None:
        self._execute(
            """insert into public.tei_workflow_audit_events
            (id,entity_type,entity_id,event_type,actor_id,actor_roles,occurred_at,correlation_id,references_json)
            values (%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            (event.id,event.entity_type,event.entity_id,event.event_type,event.actor_id,
             list(event.actor_roles),event.occurred_at,event.correlation_id,Jsonb(event.references)),
        )

    def list_audit_events(self, entity_id: UUID) -> tuple[AuditEvent,...]:
        active=self._connection.get()
        sql="select * from public.tei_workflow_audit_events where entity_id=%s order by occurred_at,id"
        if active is not None:
            rows=active.execute(sql,(entity_id,)).fetchall()
        else:
            with connect_database(self._database_url,row_factory=dict_row) as conn:
                rows=conn.execute(sql,(entity_id,)).fetchall()
        return tuple(AuditEvent(
            id=row["id"],entity_type=row["entity_type"],entity_id=row["entity_id"],
            event_type=row["event_type"],actor_id=str(row["actor_id"]),
            actor_roles=tuple(row["actor_roles"]),occurred_at=row["occurred_at"],
            correlation_id=row["correlation_id"],references=row["references_json"],
        ) for row in rows)
