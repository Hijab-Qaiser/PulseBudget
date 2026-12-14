// PulseBudget native engine - latency statistics (portable).
#include "pulsebudget/stats.hpp"

#include <algorithm>
#include <cmath>

namespace pb {

uint64_t percentile_sorted(const std::vector<uint64_t>& sorted, double p) {
    if (sorted.empty()) return 0;
    if (p <= 0.0) return sorted.front();
    if (p >= 100.0) return sorted.back();
    // Nearest-rank: rank = ceil(p/100 * N), 1-based.
    double rank = std::ceil(p / 100.0 * static_cast<double>(sorted.size()));
    size_t idx = rank < 1.0 ? 0 : static_cast<size_t>(rank) - 1;
    if (idx >= sorted.size()) idx = sorted.size() - 1;
    return sorted[idx];
}

LatencySummary summarize(std::vector<uint64_t>& values) {
    LatencySummary s;
    s.count = values.size();
    if (values.empty()) return s;
    std::sort(values.begin(), values.end());
    s.min = values.front();
    s.max = values.back();
    // Two-pass mean / population standard deviation in double precision.
    long double sum = 0.0L;
    for (uint64_t v : values) sum += static_cast<long double>(v);
    long double mean = sum / static_cast<long double>(values.size());
    long double var = 0.0L;
    for (uint64_t v : values) {
        long double d = static_cast<long double>(v) - mean;
        var += d * d;
    }
    var /= static_cast<long double>(values.size());
    s.mean = static_cast<double>(mean);
    s.stddev = std::sqrt(static_cast<double>(var));
    s.p50 = percentile_sorted(values, 50.0);
    s.p90 = percentile_sorted(values, 90.0);
    s.p95 = percentile_sorted(values, 95.0);
    s.p99 = percentile_sorted(values, 99.0);
    s.p999 = percentile_sorted(values, 99.9);
    return s;
}

Histogram log2_histogram(const std::vector<uint64_t>& values) {
    Histogram h;
    uint64_t bound = 500;  // 500 ns
    for (int k = 0; k < 23; ++k) {
        h.upper_bounds_ns.push_back(bound);
        bound *= 2;
    }
    h.upper_bounds_ns.push_back(0);  // +inf
    h.counts.assign(h.upper_bounds_ns.size(), 0);
    for (uint64_t v : values) {
        size_t k = 0;
        while (k + 1 < h.upper_bounds_ns.size() && v >= h.upper_bounds_ns[k]) ++k;
        h.counts[k]++;
    }
    return h;
}

}  // namespace pb
