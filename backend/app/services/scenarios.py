"""Scenario Lab presets.

These are ILLUSTRATIVE workloads chosen to exercise different pulse traffic
shapes. They are not validated models of any automotive, industrial or
robotics system and carry no safety meaning.
"""

from __future__ import annotations

from ..models.analysis import Scenario
from ..models.experiment import ExperimentConfig
from ..utils.errors import not_found

DISCLAIMER = (
    "Illustrative workload only. Not a validated automotive, industrial, robotics or safety model; "
    "results apply only to the tested environment."
)

_SCENARIOS: list[Scenario] = [
    Scenario(
        id="automotive_sensor_bursts",
        name="Automotive sensor notification bursts",
        category="automotive (illustrative)",
        description="Groups of notifications arriving together, as when several sensors report in the same cycle.",
        workload_notes="Bursts of 40 pulses at an average of 4,000 pulses/s; 20 us simulated handling per pulse; "
                       "2 ms deadline.",
        disclaimer=DISCLAIMER,
        config=ExperimentConfig(pattern="burst", rate=4000, burst_size=40, duration_ms=5000, pulse_priority=21,
                                receiver_delay_us=20, deadline_us=2000, drain_timeout_ms=1000),
    ),
    Scenario(
        id="industrial_machine_events",
        name="Industrial machinery event processing",
        category="industrial (illustrative)",
        description="Steady event stream with comparatively heavy per-event handling.",
        workload_notes="Constant 1,000 pulses/s with 300 us simulated handling (~30% estimated receiver "
                       "utilisation); 5 ms deadline.",
        disclaimer=DISCLAIMER,
        config=ExperimentConfig(pattern="constant", rate=1000, duration_ms=10000, pulse_priority=15,
                                receiver_delay_us=300, deadline_us=5000, drain_timeout_ms=2000),
    ),
    Scenario(
        id="robotics_control_notifications",
        name="Robotics control notifications",
        category="robotics (illustrative)",
        description="Higher-rate control-loop style notifications with a tight deadline and elevated priority.",
        workload_notes="Constant 2,000 pulses/s at pulse priority 30, 10 us handling, 500 us deadline, spin pacing "
                       "for tighter send timing (uses a CPU while waiting).",
        disclaimer=DISCLAIMER,
        config=ExperimentConfig(pattern="constant", rate=2000, duration_ms=5000, pulse_priority=30,
                                receiver_delay_us=10, deadline_us=500, pacing="spin"),
    ),
    Scenario(
        id="periodic_timer_notifications",
        name="Periodic timer-style notifications",
        category="timing (illustrative)",
        description="Low-rate periodic notifications, similar to a periodic timer delivering pulses.",
        workload_notes="Constant 100 pulses/s (10 ms period) for 10 s; 1 ms deadline. Useful as a low-load baseline.",
        disclaimer=DISCLAIMER,
        config=ExperimentConfig(pattern="constant", rate=100, duration_ms=10000, pulse_priority=10,
                                receiver_delay_us=0, deadline_us=1000),
    ),
    Scenario(
        id="high_load_ramp",
        name="High-load pulse communication (ramp)",
        category="stress (illustrative)",
        description="Gradually increasing load to locate where delivery or latency degrades in this environment.",
        workload_notes="Ramp from 1,000 to 50,000 pulses/s over 10 s with 5 us handling; bounded by "
                       "max_outstanding and EAGAIN safety stops.",
        disclaimer=DISCLAIMER,
        config=ExperimentConfig(pattern="ramp", ramp_start_rate=1000, rate=50000, duration_ms=10000,
                                pulse_priority=10, receiver_delay_us=5, deadline_us=1000, drain_timeout_ms=2000,
                                max_outstanding=50000),
    ),
    Scenario(
        id="private_pool_isolation",
        name="Private pulse pool isolation",
        category="resources (illustrative)",
        description="Uses a private pulse pool with an explicit exhaustion notification (never the default "
                    "SIGKILL policy) under a load that may exceed the receiver's capacity.",
        workload_notes="Constant 5,000 pulses/s, 250 us handling (estimated utilisation > 100%), private pool of "
                       "512 pulses; expect pool exhaustion: rejected sends (EAGAIN) and notifications.",
        disclaimer=DISCLAIMER,
        config=ExperimentConfig(pattern="constant", rate=5000, duration_ms=3000, pulse_priority=10,
                                receiver_delay_us=250, deadline_us=5000, pool_size=512, drain_timeout_ms=2000),
    ),
    Scenario(
        id="custom",
        name="Custom experiment",
        category="custom",
        description="Starting point for a user-defined experiment; adjust any parameter.",
        workload_notes="Constant 1,000 pulses/s for 2 s with default settings.",
        disclaimer=DISCLAIMER,
        config=ExperimentConfig(),
    ),
]

_BY_ID = {s.id: s for s in _SCENARIOS}


def list_scenarios() -> list[Scenario]:
    return list(_SCENARIOS)


def get_scenario(scenario_id: str) -> Scenario:
    try:
        return _BY_ID[scenario_id]
    except KeyError:
        raise not_found("scenario", scenario_id) from None
