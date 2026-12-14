// PulseBudget native engine - deterministic send schedule (portable).
#include "pulsebudget/schedule.hpp"

#include <cmath>

namespace pb {

Schedule::Schedule(const Config& cfg)
    : pattern_(cfg.pattern),
      rate_(cfg.rate),
      start_rate_(cfg.ramp_start_rate),
      burst_size_(cfg.burst_size == 0 ? 1 : cfg.burst_size),
      window_ns_(static_cast<uint64_t>(cfg.duration_ms) * 1000000ull) {}

bool Schedule::target_ns(uint64_t i, uint64_t& out) const {
    double t_s = 0.0;
    const double T = static_cast<double>(window_ns_) / 1e9;
    switch (pattern_) {
        case Pattern::Constant:
            // Evenly spaced: pulse i at i / rate.
            t_s = static_cast<double>(i) / rate_;
            break;
        case Pattern::Burst: {
            // Bursts of burst_size pulses sent back-to-back; burst k starts at
            // k * burst_size / rate so the long-run average equals rate.
            uint64_t k = i / burst_size_;
            t_s = static_cast<double>(k) * static_cast<double>(burst_size_) / rate_;
            break;
        }
        case Pattern::Ramp: {
            // Instantaneous rate r(t) = r0 + (r1 - r0) * t / T.
            // Cumulative count N(t) = r0 t + (r1 - r0) t^2 / (2T); solve N(t) = i.
            const double r0 = start_rate_;
            const double r1 = rate_;
            const double a = (r1 - r0) / (2.0 * T);
            const double n = static_cast<double>(i);
            if (std::fabs(a) < 1e-12) {
                t_s = n / r0;
            } else {
                double disc = r0 * r0 + 4.0 * a * n;
                if (disc < 0.0) return false;  // decreasing ramp exhausted
                t_s = (-r0 + std::sqrt(disc)) / (2.0 * a);
            }
            break;
        }
    }
    if (!(t_s >= 0.0) || t_s >= T) return false;
    out = static_cast<uint64_t>(std::llround(t_s * 1e9));
    if (out >= window_ns_) return false;
    return true;
}

uint64_t Schedule::expected_upper_bound() const {
    const double T = static_cast<double>(window_ns_) / 1e9;
    double n = 0.0;
    switch (pattern_) {
        case Pattern::Constant: n = rate_ * T + 1.0; break;
        case Pattern::Burst: n = rate_ * T + burst_size_ + 1.0; break;
        case Pattern::Ramp: n = (start_rate_ + rate_) / 2.0 * T + 2.0; break;
    }
    return static_cast<uint64_t>(std::ceil(n)) + 16;
}

}  // namespace pb
