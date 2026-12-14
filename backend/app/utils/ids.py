"""Experiment identifiers. IDs are 32 lowercase hex characters (uuid4().hex),
validated before ever being used in a filesystem path or remote command."""

from __future__ import annotations

import re
import uuid

EXPERIMENT_ID_RE = re.compile(r"^[0-9a-f]{32}$")


def new_experiment_id() -> str:
    return uuid.uuid4().hex


def is_valid_experiment_id(value: str) -> bool:
    return bool(EXPERIMENT_ID_RE.fullmatch(value or ""))
