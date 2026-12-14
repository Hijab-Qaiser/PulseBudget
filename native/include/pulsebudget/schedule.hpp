// PulseBudget native engine - deterministic send schedule (portable).
//
// The schedule maps a pulse index i to its intended send time, expressed as
// a nanosecond offset from the start of the send window. Because it is
// deterministic, pacing lateness can be computed after the run without
// storing per-pulse target times.
#pragma once

#include <cstdint>

#include "pulsebudget/config.hpp"

namespace pb {

class Schedule {
public:
    explicit Schedule(const Config& cfg);

    // Target offset (ns) for pulse index i. Returns false when the target
    // falls at or beyond the end of the send window.
    bool target_ns(uint64_t i, uint64_t& out) const;

    // Upper bound on the number of pulses the schedule produces.
    uint64_t expected_upper_bound() const;

    uint64_t window_ns() const { return window_ns_; }

private:
    Pattern pattern_;
    double rate_;
    double start_rate_;
    uint32_t burst_size_;
    uint64_t window_ns_;
};

}  // namespace pb
