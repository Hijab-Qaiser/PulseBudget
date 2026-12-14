"""Report export: JSON bundle, CSV tables and a self-contained HTML report.

Reports are generated on request and returned to the caller; nothing is
published or uploaded anywhere.
"""

from __future__ import annotations

import csv
import io
from pathlib import Path
from typing import Any, Optional

from jinja2 import Environment, FileSystemLoader, select_autoescape

from ..models.analysis import AdvisorReport, MetricsResponse
from ..models.common import DataSource
from ..models.experiment import ExperimentRecord
from ..utils.timeutil import iso_now
from .synthetic import SYNTHETIC_LABEL

_TEMPLATES = Environment(
    loader=FileSystemLoader(str(Path(__file__).resolve().parent.parent / "templates")),
    autoescape=select_autoescape(["html", "j2"]),
)

CSV_TABLES = ("summary", "intervals", "samples")


def json_report(record: ExperimentRecord, metrics: Optional[MetricsResponse], advisor: Optional[AdvisorReport],
                result: Optional[dict[str, Any]], events: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "report_schema": "pulsebudget.report",
        "report_schema_version": 1,
        "generated_at": iso_now(),
        "data_source": record.data_source.value,
        "synthetic_notice": SYNTHETIC_LABEL if record.data_source == DataSource.synthetic else None,
        "experiment": record.model_dump(mode="json"),
        "metrics": metrics.model_dump(mode="json") if metrics else None,
        "advisor": advisor.model_dump(mode="json") if advisor else None,
        "engine_result": result,
        "events": events,
    }


def _csv(rows: list[list[Any]]) -> str:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    for r in rows:
        # Neutralise spreadsheet formula injection in text cells.
        w.writerow([("'" + c) if isinstance(c, str) and c[:1] in ("=", "+", "-", "@") else c for c in r])
    return buf.getvalue()


def csv_report(table: str, record: ExperimentRecord, metrics: Optional[MetricsResponse],
               result: Optional[dict[str, Any]]) -> str:
    if table == "summary":
        rows: list[list[Any]] = [["field", "value", "source"]]
        rows.append(["experiment_id", record.id, "record"])
        rows.append(["name", record.name, "record"])
        rows.append(["status", record.status.value, "record"])
        rows.append(["data_source", record.data_source.value, "record"])
        for k, v in record.config.model_dump().items():
            rows.append([f"config.{k}", v, "configuration"])
        if metrics:
            for k, v in metrics.measured.model_dump().items():
                if isinstance(v, (dict, list)):
                    continue
                rows.append([f"measured.{k}", v, "measured" if record.data_source != DataSource.synthetic
                             else "synthetic"])
            for k, v in metrics.measured.latency_us.model_dump().items():
                rows.append([f"measured.latency_us.{k}", v, "measured" if record.data_source != DataSource.synthetic
                             else "synthetic"])
            for k, v in metrics.derived.model_dump().items():
                rows.append([f"derived.{k}", v, "derived"])
            for k, v in metrics.estimates.model_dump().items():
                if k != "notes":
                    rows.append([f"estimate.{k}", v, "estimate"])
        return _csv(rows)
    if table == "intervals":
        cols = ["index", "start_offset_ns", "attempted", "sent_ok", "send_failed", "eagain", "received",
                "deadline_violations", "peak_outstanding", "latency_p50_ns", "latency_p99_ns", "latency_max_ns"]
        rows = [cols] + [[iv.get(c) for c in cols] for iv in (result or {}).get("intervals", [])]
        return _csv(rows)
    if table == "samples":
        rows = [["seq", "send_offset_ns", "recv_offset_ns", "send_errno", "latency_ns"]]
        for r in ((result or {}).get("samples") or {}).get("rows", []):
            seq, s_off, r_off, err = (list(r) + [None] * 4)[:4]
            lat = (r_off - s_off) if (r_off is not None and r_off >= 0 and s_off is not None) else None
            rows.append([seq, s_off, r_off, err, lat])
        return _csv(rows)
    raise ValueError(f"unknown table '{table}'")


def _sparkline(values: list[Optional[float]], width: int = 640, height: int = 80) -> Optional[str]:
    pts = [(i, v) for i, v in enumerate(values) if v is not None]
    if len(pts) < 2:
        return None
    vmax = max(v for _, v in pts) or 1.0
    n = max(1, len(values) - 1)
    coords = " ".join(f"{i / n * width:.1f},{height - (v / vmax) * (height - 4) - 2:.1f}" for i, v in pts)
    return coords


def html_report(record: ExperimentRecord, metrics: Optional[MetricsResponse],
                advisor: Optional[AdvisorReport], result: Optional[dict[str, Any]]) -> str:
    intervals = (result or {}).get("intervals", [])
    p99_series = [(iv.get("latency_p99_ns") or None) for iv in intervals]
    rx_series = [float(iv.get("received", 0)) for iv in intervals]
    template = _TEMPLATES.get_template("report.html.j2")
    return template.render(
        record=record, metrics=metrics, advisor=advisor, result=result or {},
        intervals=intervals[:500], intervals_truncated=len(intervals) > 500,
        p99_points=_sparkline([v / 1000.0 if v else None for v in p99_series]),
        rx_points=_sparkline(rx_series),
        is_synthetic=record.data_source == DataSource.synthetic,
        synthetic_label=SYNTHETIC_LABEL, generated_at=iso_now(),
    )
