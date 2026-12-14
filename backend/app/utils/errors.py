"""Application error type mapped to the uniform error response
``{"error": {"code", "message", "details"}}``."""

from __future__ import annotations

from typing import Any, Optional


class AppError(Exception):
    def __init__(self, status_code: int, code: str, message: str, details: Optional[Any] = None):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details


def not_found(what: str, ident: str) -> AppError:
    return AppError(404, "not_found", f"{what} '{ident}' was not found")


def conflict(code: str, message: str, details: Optional[Any] = None) -> AppError:
    return AppError(409, code, message, details)
