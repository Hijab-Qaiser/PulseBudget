"""Runs a small baseline set of real experiments once the backend is up, so a
freshly started container does not open on an empty dashboard. Every run goes
through the normal API on the QNX guest; nothing here is simulated. Skipped
when experiments already exist or the guest is not connected."""

import json
import os
import sys
import time
import urllib.error
import urllib.request

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:7860"
STATUS = os.environ.get("PB_STARTUP_STATUS_FILE")


def status(text):
    """Shown at the top of the dashboard while the baseline set is measured."""
    if not STATUS:
        return
    try:
        if text:
            with open(STATUS, "w", encoding="utf-8") as f:
                f.write(text)
        elif os.path.exists(STATUS):
            os.remove(STATUS)
    except OSError:
        pass

RUNS = [
    ("Baseline 1k", {}),
    ("Constant 2k", {"rate": 2000}),
    ("Constant 5k", {"rate": 5000}),
    ("Burst 2k", {"pattern": "burst", "rate": 2000}),
    ("Ramp 500 to 4k", {"pattern": "ramp", "rate": 4000, "ramp_start_rate": 500}),
    ("Constant 10k", {"rate": 10000}),
    ("Burst 10k", {"pattern": "burst", "rate": 10000, "burst_size": 200}),
    ("Fixed priority 5k", {"rate": 5000, "fixed_priority": True, "sender_thread_priority": 20, "receiver_thread_priority": 30}),
    ("Constant 20k", {"rate": 20000}),
    ("Slow receiver 500 us", {"rate": 1800, "receiver_delay_us": 500, "duration_ms": 3000}),
    ("Overload 100k", {"rate": 100000, "receiver_delay_us": 200, "max_outstanding": 20000}),
    ("Baseline 1k rerun", {}),
]


def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, method=method, data=data, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as res:
        return json.loads(res.read() or b"null")


def main():
    for _ in range(60):
        try:
            call("GET", "/api/health")
            break
        except (urllib.error.URLError, OSError):
            time.sleep(1)
    else:
        return print("[seed] backend did not come up")
    if call("GET", "/api/tests?limit=1")["total"]:
        return print("[seed] experiments already stored; nothing to do")
    qnx = call("GET", "/api/qnx/status")
    if not (qnx.get("reachable") and qnx.get("authenticated") and qnx.get("host_key_verified")):
        return print("[seed] QNX guest not connected; nothing to do")
    base = next(s for s in call("GET", "/api/scenarios")["items"] if s["id"] == "custom")["config"]
    for i, (name, over) in enumerate(RUNS, 1):
        status(f"Measuring baseline runs on this guest: {i} of {len(RUNS)}")
        try:
            rec = call("POST", "/api/tests", {"name": name, "execution_mode": "qnx", "config": {**base, **over}})
            while rec["status"] in ("queued", "running"):
                time.sleep(1)
                rec = call("GET", f"/api/tests/{rec['id']}")
            print(f"[seed] {name}: {rec['status']}")
        except urllib.error.HTTPError as e:  # e.g. a visitor already started a run
            print(f"[seed] {name}: skipped ({e.code})")
    status(None)


if __name__ == "__main__":
    main()
