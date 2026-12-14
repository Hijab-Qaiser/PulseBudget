"""Per-experiment event timeline with live fan-out for Server-Sent Events.

Every event is recorded (for Pulse Replay) and pushed to any live
subscribers. Events are plain dicts::

    {"seq": 3, "time": "...", "offset_ms": 1234.5, "type": "progress", "data": {...}}
"""

from __future__ import annotations

import asyncio
import time
from typing import Any, Optional

from ..utils.timeutil import iso_now

TERMINAL_EVENT = "end"
MAX_EVENTS_PER_EXPERIMENT = 5000


class EventBroker:
    def __init__(self) -> None:
        self._events: dict[str, list[dict[str, Any]]] = {}
        self._t0: dict[str, float] = {}
        self._subscribers: dict[str, set[asyncio.Queue]] = {}
        self._closed: set[str] = set()

    def open(self, exp_id: str) -> None:
        self._events[exp_id] = []
        self._t0[exp_id] = time.monotonic()
        self._subscribers.setdefault(exp_id, set())
        self._closed.discard(exp_id)

    def publish(self, exp_id: str, event_type: str, data: Optional[dict[str, Any]] = None) -> dict[str, Any]:
        events = self._events.setdefault(exp_id, [])
        t0 = self._t0.setdefault(exp_id, time.monotonic())
        event = {
            "seq": len(events) + 1,
            "time": iso_now(),
            "offset_ms": round((time.monotonic() - t0) * 1000.0, 3),
            "type": event_type,
            "data": data or {},
        }
        if len(events) < MAX_EVENTS_PER_EXPERIMENT or event_type in ("state", TERMINAL_EVENT, "result", "error"):
            events.append(event)
        for q in list(self._subscribers.get(exp_id, ())):
            q.put_nowait(event)
        return event

    def close(self, exp_id: str) -> None:
        """Mark the stream finished; subscribers receive the terminal event."""
        if exp_id in self._closed:
            return
        self.publish(exp_id, TERMINAL_EVENT, {})
        self._closed.add(exp_id)

    def is_live(self, exp_id: str) -> bool:
        return exp_id in self._events and exp_id not in self._closed

    def history(self, exp_id: str) -> list[dict[str, Any]]:
        return list(self._events.get(exp_id, []))

    def subscribe(self, exp_id: str) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue()
        self._subscribers.setdefault(exp_id, set()).add(q)
        return q

    def unsubscribe(self, exp_id: str, q: asyncio.Queue) -> None:
        self._subscribers.get(exp_id, set()).discard(q)

    def forget(self, exp_id: str) -> None:
        self._events.pop(exp_id, None)
        self._t0.pop(exp_id, None)
        self._subscribers.pop(exp_id, None)
        self._closed.discard(exp_id)
