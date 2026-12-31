"""Collects the largest difference found for each model and writes a short report."""
import json
import os
from datetime import UTC, datetime
from pathlib import Path

import pytest

_RESULTS: dict[str, dict] = {}


class Recorder:
    def compare(self, model: str, reference: str, tei, outside, *, tolerance: float) -> None:
        """Relative difference, or absolute when the outside figure is below 1."""
        tei, outside = float(tei), float(outside)
        gap = abs(tei - outside) / max(1.0, abs(outside))
        row = _RESULTS.setdefault(model, {
            "model": model, "reference": reference, "comparisons": 0,
            "largest_difference": 0.0, "tolerance": tolerance,
        })
        row["comparisons"] += 1
        row["largest_difference"] = max(row["largest_difference"], gap)
        assert gap <= tolerance, f"{model}: TEI {tei!r}, {reference} {outside!r}"


@pytest.fixture
def check() -> Recorder:
    return Recorder()


def pytest_sessionfinish(session, exitstatus):
    path = os.environ.get("TEI_VALIDATION_REPORT")
    if path and _RESULTS:
        Path(path).write_text(json.dumps({
            "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
            "commit": os.environ.get("GITHUB_SHA", "local"),
            "passed": exitstatus == 0,
            "models": sorted(_RESULTS.values(), key=lambda row: row["model"]),
        }, indent=2) + "\n")
