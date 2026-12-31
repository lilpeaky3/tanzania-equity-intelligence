"""Use-rights and provenance gates for normalized market observations."""

from datetime import UTC, datetime
from uuid import UUID

from app.domains.governance.evidence import SourceRightsStatus

from .models import EquityDailyBar, MarketDataSource


class MarketDataInputError(ValueError):
    """Raised when market data cannot safely enter an analytical workflow."""


def validate_source_for_analytics(
    source: MarketDataSource,
    *,
    use_case: str,
    expected_source_id: UUID | None = None,
) -> None:
    """Require an exact registered source and explicit permission for a use case."""
    requested_use = use_case.strip()
    if not requested_use:
        raise MarketDataInputError("An explicit market-data use case is required.")
    if expected_source_id is not None and source.id != expected_source_id:
        raise MarketDataInputError("Evidence references a different registered source.")
    if source.rights_status is not SourceRightsStatus.PERMITTED:
        raise MarketDataInputError(
            "Market data source rights must be assessed and permitted before analytics."
        )
    if source.rights_expires_at is not None and source.rights_expires_at <= datetime.now(UTC):
        raise MarketDataInputError("Permission to use this market data source has expired.")
    if requested_use not in source.permitted_uses:
        raise MarketDataInputError(
            f"Source permission does not include the requested use case: {requested_use}."
        )


def validate_bar_for_analytics(
    bar: EquityDailyBar,
    source: MarketDataSource,
    *,
    use_case: str,
) -> None:
    """Require an exact source link and explicit permission for the intended use.

    This gate does not verify the truth of the source data. Source authenticity,
    completeness, corporate-action treatment, and independent reconciliation
    remain separate review responsibilities.
    """
    validate_source_for_analytics(
        source,
        use_case=use_case,
        expected_source_id=bar.source_id,
    )
