"""Local JSON experiment storage.

Layout::

    <data_dir>/experiments/<id>/experiment.json   ExperimentRecord
    <data_dir>/experiments/<id>/result.json       raw engine result document
    <data_dir>/experiments/<id>/events.json       recorded event timeline

All writes are atomic. IDs are validated and resolved paths are checked to
stay inside the experiments directory (path traversal protection).
"""

from __future__ import annotations

import shutil
import threading
from pathlib import Path
from typing import Any, Optional

from ..models.experiment import ExperimentRecord
from ..utils.atomic_io import read_json, write_json_atomic
from ..utils.errors import AppError, not_found
from ..utils.ids import is_valid_experiment_id


class ExperimentStore:
    def __init__(self, root: Path):
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()

    # -- paths -----------------------------------------------------------
    def _dir(self, exp_id: str) -> Path:
        if not is_valid_experiment_id(exp_id):
            raise AppError(400, "invalid_id", "experiment id must be 32 lowercase hex characters")
        path = (self.root / exp_id).resolve()
        if path.parent != self.root:
            raise AppError(400, "invalid_id", "experiment id resolves outside the data directory")
        return path

    def exists(self, exp_id: str) -> bool:
        return (self._dir(exp_id) / "experiment.json").is_file()

    # -- records ---------------------------------------------------------
    def save(self, record: ExperimentRecord) -> None:
        with self._lock:
            write_json_atomic(self._dir(record.id) / "experiment.json", record.model_dump(mode="json"))

    def get(self, exp_id: str) -> ExperimentRecord:
        path = self._dir(exp_id) / "experiment.json"
        if not path.is_file():
            raise not_found("experiment", exp_id)
        return ExperimentRecord.model_validate(read_json(path))

    def list(self) -> list[ExperimentRecord]:
        records: list[ExperimentRecord] = []
        for child in self.root.iterdir():
            if not child.is_dir() or not is_valid_experiment_id(child.name):
                continue
            f = child / "experiment.json"
            if not f.is_file():
                continue
            try:
                records.append(ExperimentRecord.model_validate(read_json(f)))
            except Exception:  # corrupt record: skip rather than fail listing
                continue
        records.sort(key=lambda r: r.created_at, reverse=True)
        return records

    def delete(self, exp_id: str) -> None:
        d = self._dir(exp_id)
        if not d.is_dir():
            raise not_found("experiment", exp_id)
        with self._lock:
            shutil.rmtree(d)

    # -- result / events -------------------------------------------------
    def save_result(self, exp_id: str, result: dict[str, Any]) -> None:
        write_json_atomic(self._dir(exp_id) / "result.json", result)

    def get_result(self, exp_id: str) -> Optional[dict[str, Any]]:
        path = self._dir(exp_id) / "result.json"
        if not path.is_file():
            return None
        return read_json(path)

    def save_events(self, exp_id: str, events: list[dict[str, Any]]) -> None:
        write_json_atomic(self._dir(exp_id) / "events.json", events)

    def get_events(self, exp_id: str) -> list[dict[str, Any]]:
        path = self._dir(exp_id) / "events.json"
        if not path.is_file():
            return []
        return read_json(path)

    def is_writable(self) -> bool:
        probe = self.root / ".write_probe"
        try:
            write_json_atomic(probe, {"ok": True})
            probe.unlink()
            return True
        except OSError:
            return False
