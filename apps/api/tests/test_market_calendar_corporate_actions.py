from datetime import date, datetime, time, timezone
from decimal import Decimal
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.domains.corporate_actions import (
    CorporateAction,
    CorporateActionAnalyticsError,
    CorporateActionStatus,
    CorporateActionType,
    require_analytics_eligible,
)
from app.domains.governance.evidence import (
    SourceRightsStatus,
    SourceVerificationStatus,
)
from app.domains.governance.models import SourceReference
from app.domains.market_calendar import (
    CalendarCoverageError,
    CalendarDateRangeError,
    CalendarEligibilityError,
    CalendarLookupStatus,
    CalendarUnavailableError,
    SessionBreak,
    SessionInterruption,
    SpecialSession,
    TradingCalendar,
    TradingSessionRule,
    is_trading_day,
    lookup_trading_session,
    require_calendar_eligible,
    trading_sessions_between,
)
from app.domains.market_data import MarketDataSource
from app.domains.market_data.models import MarketDataSourceType

NOW = datetime(2026, 12, 7, 10, 0, tzinfo=timezone.utc)


def make_source(**changes):
    values = {
        "source_name": "Issuer announcement",
        "source_url": "https://example.org/announcement",
        "publication_date": date(2026, 12, 1),
        "retrieved_at": NOW,
        "locator": "page 1, corporate action notice",
        "document_sha256": "a" * 64,
    }
    values.update(changes)
    return SourceReference(**values)


def make_market_source(**changes):
    values = {
        "id": uuid4(),
        "source_code": "TEST_SOURCE",
        "display_name": "Test financial source",
        "source_type": MarketDataSourceType.EXCHANGE,
        "rights_status": SourceRightsStatus.PERMITTED,
        "terms_version": "test-v1",
        "rights_reviewed_at": NOW,
        "agreement_reference": "TEST-AGREEMENT",
        "rights_approved_by": "test reviewer",
        "rights_expires_at": datetime(2099, 1, 1, tzinfo=timezone.utc),
        "permitted_uses": ("trading_calendar", "corporate_action"),
    }
    values.update(changes)
    return MarketDataSource(**values)


def make_calendar(**changes):
    source_record = changes.pop("source_record", make_market_source())
    values = {
        "calendar_code": "DSE",
        "display_name": "Dar es Salaam Stock Exchange",
        "timezone_name": "Africa/Dar_es_Salaam",
        "valid_from": date(2026, 1, 1),
        "valid_to": date(2026, 12, 31),
        "regular_sessions": tuple(
            TradingSessionRule(weekday=weekday, open_time=time(10), close_time=time(16))
            for weekday in range(5)
        ),
        "holidays": (date(2026, 12, 9),),
        "schedule_version": "test-v1",
        "source_description": "Test schedule fixture; not an official DSE calendar.",
        "source_id": source_record.id,
        "source": make_source(),
        "recorded_by": "calendar-analyst",
        "recorded_at": NOW,
        "verification_status": SourceVerificationStatus.VERIFIED,
        "verified_by": "calendar-reviewer",
        "verified_at": NOW,
    }
    values.update(changes)
    return TradingCalendar(**values)


def make_action(**changes):
    source_record = changes.pop("source_record", make_market_source())
    values = {
        "instrument_code": "TBL",
        "action_type": CorporateActionType.CASH_DIVIDEND,
        "status": CorporateActionStatus.CONFIRMED,
        "announcement_date": date(2026, 12, 1),
        "ex_date": date(2026, 12, 10),
        "record_date": date(2026, 12, 11),
        "payment_date": date(2026, 12, 20),
        "currency_code": "TZS",
        "cash_amount_per_share": Decimal("150"),
        "source_id": source_record.id,
        "source": make_source(),
        "source_event_reference": "issuer-notice/2026/dividend",
        "recorded_by": "analyst-1",
        "recorded_at": NOW,
        "verification_status": SourceVerificationStatus.VERIFIED,
        "verified_by": "reviewer-2",
        "verified_at": NOW,
    }
    values.update(changes)
    return CorporateAction(**values)


def test_regular_session_has_timezone_aware_boundaries_and_provenance():
    calendar = make_calendar()
    session = calendar.session_for(date(2026, 12, 7))

    assert session is not None
    assert session.calendar_code == "DSE"
    assert session.timezone_name == "Africa/Dar_es_Salaam"
    assert session.opens_at_local == time(10)
    assert session.closes_at_local == time(16)
    assert session.opens_at_utc == datetime(2026, 12, 7, 7, tzinfo=timezone.utc)
    assert session.closes_at_utc == datetime(2026, 12, 7, 13, tzinfo=timezone.utc)
    assert session.source_id == calendar.source_id
    assert session.source == calendar.source
    assert session.is_special is False


def test_recurring_session_break_has_timezone_aware_boundaries():
    rules = (
        TradingSessionRule(
            weekday=0,
            open_time=time(10),
            close_time=time(16),
            breaks=(SessionBreak(starts_at_local=time(12), ends_at_local=time(13)),),
        ),
        *(
            TradingSessionRule(weekday=weekday, open_time=time(10), close_time=time(16))
            for weekday in range(1, 5)
        ),
    )
    session = make_calendar(regular_sessions=rules).session_for(date(2026, 12, 7))

    assert session is not None
    assert session.breaks_utc == (
        (
            datetime(2026, 12, 7, 9, tzinfo=timezone.utc),
            datetime(2026, 12, 7, 10, tzinfo=timezone.utc),
        ),
    )


def test_sourced_interruption_is_traceable_and_rights_gated():
    calendar_source = make_market_source()
    interruption_source = make_market_source()
    interruption = SessionInterruption(
        session_date=date(2026, 12, 7),
        starts_at_local=time(12),
        ends_at_local=time(12, 30),
        source_id=interruption_source.id,
        source=make_source(),
        source_event_reference="exchange-interruption-notice",
    )
    calendar = make_calendar(
        source_record=calendar_source,
        interruptions=(interruption,),
    )
    session = calendar.session_for(date(2026, 12, 7))

    assert session is not None
    assert session.interruptions == (interruption,)
    assert session.interruptions_utc == (
        (
            datetime(2026, 12, 7, 9, tzinfo=timezone.utc),
            datetime(2026, 12, 7, 9, 30, tzinfo=timezone.utc),
        ),
    )
    with pytest.raises(CalendarEligibilityError, match="not registered"):
        require_calendar_eligible(
            calendar,
            {calendar_source.id: calendar_source},
            use_case="trading_calendar",
            start_date=date(2026, 12, 7),
            end_date=date(2026, 12, 7),
        )
    require_calendar_eligible(
        calendar,
        {
            calendar_source.id: calendar_source,
            interruption_source.id: interruption_source,
        },
        use_case="trading_calendar",
        start_date=date(2026, 12, 7),
        end_date=date(2026, 12, 7),
    )


def test_lookup_distinguishes_closed_dates_from_unknown_calendar_and_coverage():
    calendar = make_calendar()

    assert lookup_trading_session(calendar, date(2026, 12, 7)).status is CalendarLookupStatus.SESSION
    assert (
        lookup_trading_session(calendar, date(2026, 12, 9)).status
        is CalendarLookupStatus.NON_TRADING_DAY
    )
    assert (
        lookup_trading_session(None, date(2026, 12, 7)).status
        is CalendarLookupStatus.UNKNOWN_CALENDAR
    )
    assert (
        lookup_trading_session(calendar, date(2027, 1, 1)).status
        is CalendarLookupStatus.OUTSIDE_COVERAGE
    )
    assert is_trading_day(None, date(2026, 12, 7)) is None
    assert is_trading_day(calendar, date(2027, 1, 1)) is None


def test_known_weekends_holidays_and_closures_are_not_sessions():
    calendar = make_calendar(exceptional_closures=(date(2026, 12, 8),))

    assert is_trading_day(calendar, date(2026, 12, 12)) is False
    assert is_trading_day(calendar, date(2026, 12, 9)) is False
    assert is_trading_day(calendar, date(2026, 12, 8)) is False


def test_missing_or_uncovered_calendar_range_fails_explicitly():
    with pytest.raises(CalendarUnavailableError):
        trading_sessions_between(None, date(2026, 12, 7), date(2026, 12, 11))
    with pytest.raises(CalendarCoverageError):
        trading_sessions_between(make_calendar(), date(2025, 12, 31), date(2026, 1, 2))
    with pytest.raises(CalendarDateRangeError):
        trading_sessions_between(make_calendar(), date(2026, 12, 12), date(2026, 12, 11))


def test_special_session_overrides_regular_schedule_and_supports_early_close():
    source_record = make_market_source()
    special = SpecialSession(
        session_date=date(2026, 12, 12),
        open_time=time(10),
        close_time=time(13),
        source_id=source_record.id,
        source=make_source(),
        source_event_reference="official-notice-123",
    )
    calendar = make_calendar(special_sessions=(special,))
    session = calendar.session_for(date(2026, 12, 12))

    assert session is not None
    assert session.is_special
    assert session.closes_at_local == time(13)
    assert session.source_id == source_record.id
    assert session.source == special.source


def test_exceptional_closure_overrides_regular_weekday():
    calendar = make_calendar(exceptional_closures=(date(2026, 12, 8),))
    assert calendar.session_for(date(2026, 12, 8)) is None


def test_sessions_between_are_inclusive_and_ordered():
    calendar = make_calendar()
    sessions = trading_sessions_between(calendar, date(2026, 12, 7), date(2026, 12, 11))

    assert [item.session_date for item in sessions] == [
        date(2026, 12, 7),
        date(2026, 12, 8),
        date(2026, 12, 10),
        date(2026, 12, 11),
    ]


def test_calendar_rights_and_independent_verification_are_required_for_analytics():
    source_record = make_market_source()
    calendar = make_calendar(source_record=source_record)
    require_calendar_eligible(
        calendar,
        {source_record.id: source_record},
        use_case="trading_calendar",
        start_date=date(2026, 12, 7),
        end_date=date(2026, 12, 11),
    )

    with pytest.raises(CalendarEligibilityError, match="not registered"):
        require_calendar_eligible(calendar, {}, use_case="trading_calendar")
    restricted_source = make_market_source(
        id=calendar.source_id,
        rights_status=SourceRightsStatus.UNASSESSED,
    )
    with pytest.raises(CalendarEligibilityError, match="rights"):
        require_calendar_eligible(
            calendar,
            {restricted_source.id: restricted_source},
            use_case="trading_calendar",
        )
    with pytest.raises(CalendarEligibilityError, match="independently verified"):
        require_calendar_eligible(
            make_calendar(verification_status=SourceVerificationStatus.PENDING,
                          verified_by=None, verified_at=None),
            {source_record.id: source_record},
            use_case="trading_calendar",
        )

    special_source = make_market_source()
    special = SpecialSession(
        session_date=date(2026, 12, 12),
        open_time=time(10),
        close_time=time(13),
        source_id=special_source.id,
        source=make_source(),
        source_event_reference="special-session-notice",
    )
    calendar_with_special = make_calendar(
        source_record=source_record,
        special_sessions=(special,),
    )
    with pytest.raises(CalendarEligibilityError, match="not registered"):
        require_calendar_eligible(
            calendar_with_special,
            {source_record.id: source_record},
            use_case="trading_calendar",
            start_date=date(2026, 12, 7),
            end_date=date(2026, 12, 12),
        )
    require_calendar_eligible(
        calendar_with_special,
        {source_record.id: source_record, special_source.id: special_source},
        use_case="trading_calendar",
        start_date=date(2026, 12, 7),
        end_date=date(2026, 12, 12),
    )


def test_invalid_calendar_ranges_timezone_and_conflicting_exceptions_are_rejected():
    with pytest.raises(ValidationError, match="valid_to"):
        make_calendar(valid_from=date(2026, 12, 31), valid_to=date(2026, 1, 1))
    with pytest.raises(ValidationError, match="one regular session"):
        make_calendar(
            regular_sessions=(
                TradingSessionRule(weekday=0, open_time=time(9), close_time=time(12)),
                TradingSessionRule(weekday=0, open_time=time(13), close_time=time(16)),
            )
        )
    with pytest.raises(ValidationError, match="IANA timezone"):
        make_calendar(timezone_name="Not/A_Timezone")
    special = SpecialSession(
        session_date=date(2026, 12, 12),
        open_time=time(10),
        close_time=time(13),
        source_id=uuid4(),
        source=make_source(),
        source_event_reference="notice",
    )
    with pytest.raises(ValidationError, match="both a special session"):
        make_calendar(
            exceptional_closures=(date(2026, 12, 12),),
            special_sessions=(special,),
        )


def test_breaks_and_interruptions_must_be_inside_non_overlapping_session_intervals():
    with pytest.raises(ValidationError, match="strictly inside"):
        make_calendar(
            regular_sessions=(
                TradingSessionRule(
                    weekday=0,
                    open_time=time(10),
                    close_time=time(16),
                    breaks=(SessionBreak(starts_at_local=time(9), ends_at_local=time(11)),),
                ),
            )
        )

    overlapping_interruptions = (
        SessionInterruption(
            session_date=date(2026, 12, 7),
            starts_at_local=time(12),
            ends_at_local=time(13),
            source_id=uuid4(),
            source=make_source(),
            source_event_reference="interruption-one",
        ),
        SessionInterruption(
            session_date=date(2026, 12, 7),
            starts_at_local=time(12, 30),
            ends_at_local=time(13, 30),
            source_id=uuid4(),
            source=make_source(),
            source_event_reference="interruption-two",
        ),
    )
    calendar = make_calendar(interruptions=overlapping_interruptions)
    with pytest.raises(ValidationError, match="must not overlap"):
        calendar.session_for(date(2026, 12, 7))


@pytest.mark.parametrize(
    ("session_date", "open_time", "close_time"),
    [
        (date(2026, 3, 8), time(2, 30), time(4)),  # nonexistent spring-forward time
        (date(2026, 11, 1), time(1, 30), time(2, 30)),  # ambiguous fall-back time
    ],
)
def test_nonexistent_or_ambiguous_timezones_do_not_create_sessions(
    session_date: date,
    open_time: time,
    close_time: time,
):
    calendar = make_calendar(
        timezone_name="America/New_York",
        special_sessions=(
            SpecialSession(
                session_date=session_date,
                open_time=open_time,
                close_time=close_time,
                source_id=uuid4(),
                source=make_source(),
                source_event_reference="synthetic-dst-test",
            ),
        ),
    )
    with pytest.raises(ValidationError, match="session boundary"):
        calendar.session_for(session_date)


def test_calendar_verification_rejects_self_review_and_naive_time():
    with pytest.raises(ValidationError, match="independent"):
        make_calendar(verified_by="calendar-analyst")
    with pytest.raises(ValidationError, match="timezone"):
        make_calendar(recorded_at=datetime(2026, 12, 7, 10))


def test_confirmed_verified_dividend_requires_independent_review_and_permitted_source():
    action = make_action()
    source_record = make_market_source(id=action.source_id)

    assert action.is_verified_for_analytics
    require_analytics_eligible(
        action,
        source_record,
        use_case="corporate_action",
    )


@pytest.mark.parametrize(
    "changes",
    [
        {"status": CorporateActionStatus.ANNOUNCED},
        {"status": CorporateActionStatus.CANCELLED, "cancellation_reason": "Issuer cancelled"},
        {
            "verification_status": SourceVerificationStatus.PENDING,
            "verified_by": None,
            "verified_at": None,
        },
        {
            "verification_status": SourceVerificationStatus.REJECTED,
            "verification_reason": "Source could not be authenticated",
        },
    ],
)
def test_announced_cancelled_or_unverified_actions_are_blocked(changes):
    action = make_action(**changes)
    source_record = make_market_source(id=action.source_id)

    with pytest.raises(CorporateActionAnalyticsError):
        require_analytics_eligible(action, source_record, use_case="corporate_action")


def test_action_source_rights_and_identity_are_required_for_analytics():
    action = make_action()
    mismatched_source = make_market_source()
    with pytest.raises(CorporateActionAnalyticsError, match="different registered source"):
        require_analytics_eligible(action, mismatched_source, use_case="corporate_action")

    unassessed_source = make_market_source(
        id=action.source_id,
        rights_status=SourceRightsStatus.UNASSESSED,
    )
    with pytest.raises(CorporateActionAnalyticsError, match="rights"):
        require_analytics_eligible(action, unassessed_source, use_case="corporate_action")

    wrong_use_source = make_market_source(id=action.source_id, permitted_uses=("research",))
    with pytest.raises(CorporateActionAnalyticsError, match="use case"):
        require_analytics_eligible(action, wrong_use_source, use_case="corporate_action")


def test_dividends_require_amount_and_currency_but_preserve_zero_as_a_value():
    with pytest.raises(ValidationError, match="cash_amount_per_share"):
        make_action(cash_amount_per_share=None)
    with pytest.raises(ValidationError, match="currency_code"):
        make_action(currency_code=None)
    zero_dividend = make_action(cash_amount_per_share=Decimal("0"))
    assert zero_dividend.cash_amount_per_share == Decimal("0")


def test_split_requires_positive_finite_share_ratio():
    split = make_action(
        action_type=CorporateActionType.STOCK_SPLIT,
        currency_code=None,
        cash_amount_per_share=None,
        new_shares=Decimal("2"),
        old_shares=Decimal("1"),
    )
    assert split.new_shares / split.old_shares == Decimal("2")
    for invalid_ratio in (Decimal("0"), Decimal("-1"), Decimal("Infinity")):
        with pytest.raises(ValidationError):
            make_action(
                action_type=CorporateActionType.STOCK_SPLIT,
                currency_code=None,
                cash_amount_per_share=None,
                new_shares=invalid_ratio,
                old_shares=Decimal("1"),
            )
    with pytest.raises(ValidationError, match="share-ratio actions"):
        make_action(
            action_type=CorporateActionType.STOCK_SPLIT,
            currency_code=None,
            cash_amount_per_share=None,
        )


def test_split_bonus_and_consolidation_ratios_match_the_action_direction():
    with pytest.raises(ValidationError, match="multipliers must exceed one"):
        make_action(
            action_type=CorporateActionType.STOCK_SPLIT,
            currency_code=None,
            cash_amount_per_share=None,
            new_shares=Decimal("1"),
            old_shares=Decimal("2"),
        )
    with pytest.raises(ValidationError, match="multipliers must exceed one"):
        make_action(
            action_type=CorporateActionType.BONUS_ISSUE,
            currency_code=None,
            cash_amount_per_share=None,
            new_shares=Decimal("1"),
            old_shares=Decimal("5"),
        )
    with pytest.raises(ValidationError, match="multipliers must be below one"):
        make_action(
            action_type=CorporateActionType.SHARE_CONSOLIDATION,
            currency_code=None,
            cash_amount_per_share=None,
            new_shares=Decimal("2"),
            old_shares=Decimal("1"),
        )

    assert make_action(
        action_type=CorporateActionType.BONUS_ISSUE,
        currency_code=None,
        cash_amount_per_share=None,
        new_shares=Decimal("6"),
        old_shares=Decimal("5"),
    ).new_shares == Decimal("6")
    assert make_action(
        action_type=CorporateActionType.SHARE_CONSOLIDATION,
        currency_code=None,
        cash_amount_per_share=None,
        new_shares=Decimal("1"),
        old_shares=Decimal("5"),
    ).new_shares == Decimal("1")


def test_source_publication_date_cannot_follow_retrieval_date():
    with pytest.raises(ValidationError, match="cannot follow the retrieval date"):
        make_source(publication_date=date(2026, 12, 8))


def test_rights_issue_requires_subscription_price_currency_and_ratio():
    rights = make_action(
        action_type=CorporateActionType.RIGHTS_ISSUE,
        cash_amount_per_share=None,
        new_shares=Decimal("1"),
        old_shares=Decimal("5"),
        subscription_price_per_share=Decimal("800"),
    )
    assert rights.subscription_price_per_share == Decimal("800")
    with pytest.raises(ValidationError, match="subscription_price_per_share"):
        make_action(
            action_type=CorporateActionType.RIGHTS_ISSUE,
            cash_amount_per_share=None,
            new_shares=Decimal("1"),
            old_shares=Decimal("5"),
            subscription_price_per_share=None,
        )


def test_other_actions_must_be_classified_and_model_is_immutable():
    with pytest.raises(ValidationError, match="other_action_description"):
        make_action(
            action_type=CorporateActionType.OTHER,
            currency_code=None,
            cash_amount_per_share=None,
        )
    action = make_action(
        action_type=CorporateActionType.OTHER,
        currency_code=None,
        cash_amount_per_share=None,
        other_action_description="Synthetic classification test",
    )
    with pytest.raises(ValidationError):
        action.status = CorporateActionStatus.CANCELLED


@pytest.mark.parametrize(
    "changes",
    [
        {"announcement_date": date(2026, 12, 11)},
        {"record_date": date(2026, 12, 9)},
        {"payment_date": date(2026, 12, 10)},
        {"cash_amount_per_share": Decimal("NaN")},
        {"cash_amount_per_share": Decimal("-1")},
        {"verified_at": datetime(2026, 12, 7, 10)},
        {"verified_by": "analyst-1"},
    ],
)
def test_invalid_dates_amounts_and_timestamps_are_rejected(changes):
    with pytest.raises(ValidationError):
        make_action(**changes)


def test_cancellation_and_rejection_require_reasons():
    with pytest.raises(ValidationError, match="cancellation_reason"):
        make_action(status=CorporateActionStatus.CANCELLED)
    with pytest.raises(ValidationError, match="verification_reason"):
        make_action(
            verification_status=SourceVerificationStatus.REJECTED,
        )
