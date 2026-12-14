// PulseBudget native engine - latency statistics (portable).
#pragma once

#include <cstdint>
#include <vector>

namespace pb {

struct LatencySummary {
    uint64_t count = 0;
    uint64_t min = 0;
    uint64_t max = 0;
    double mean = 0.0;
    double stddev = 0.0;
    uint64_t p50 = 0;
    uint64_t p90 = 0;
    uint64_t p95 = 0;
    uint64_t p99 = 0;
    uint64_t p999 = 0;
};

// Nearest-rank percentile on an ascending-sorted vector. p in [0, 100].
// Returns 0 for an empty vector (callers must check count).
uint64_t percentile_sorted(const std::vector<uint64_t>& sorted, double p);

// Sorts values in place and summarises them.
LatencySummary summarize(std::vector<uint64_t>& values);

struct Histogram {
    // upper_bounds_ns[k] is the exclusive upper bound of bucket k; the last
    // bucket has bound 0 meaning "+infinity".
    std::vector<uint64_t> upper_bounds_ns;
    std::vector<uint64_t> counts;
};

// Log2 histogram with bounds 500ns, 1us, 2us, ... ~1.05s, +inf.
Histogram log2_histogram(const std::vector<uint64_t>& values);

}  // namespace pb
