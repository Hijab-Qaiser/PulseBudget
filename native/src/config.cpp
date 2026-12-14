// PulseBudget native engine - argument parsing (portable).
#include "pulsebudget/config.hpp"

#include <cerrno>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <sstream>

namespace pb {

const char* pattern_name(Pattern p) {
    switch (p) {
        case Pattern::Constant: return "constant";
        case Pattern::Burst: return "burst";
        case Pattern::Ramp: return "ramp";
    }
    return "unknown";
}

const char* pacing_name(Pacing p) {
    return p == Pacing::Spin ? "spin" : "sleep";
}

double target_average_rate(const Config& cfg) {
    if (cfg.pattern == Pattern::Ramp) return (cfg.ramp_start_rate + cfg.rate) / 2.0;
    return cfg.rate;
}

std::string usage() {
    return
        "PulseBudget QNX pulse stress engine\n"
        "Usage: pulsebudget_engine [options]\n"
        "  --run-id ID                 [A-Za-z0-9_-]{1,64}\n"
        "  --rate N                    pulses/s (1..200000); ramp: end rate\n"
        "  --ramp-start-rate N         ramp start rate (1..200000)\n"
        "  --duration-ms N             send window (100..120000)\n"
        "  --pattern P                 constant | burst | ramp\n"
        "  --burst-size N              pulses per burst (1..10000)\n"
        "  --priority N                pulse priority (1..255)\n"
        "  --receiver-delay-us N       per-pulse busy-wait (0..100000)\n"
        "  --deadline-us N             latency threshold (1..10000000)\n"
        "  --drain-timeout-ms N        post-send delivery window (0..30000)\n"
        "  --receive-timeout-ms N      MsgReceivePulse bound (1..1000)\n"
        "  --interval-ms N             activity bucket width (10..10000)\n"
        "  --max-pulses N              cap on attempts (1..5000000)\n"
        "  --max-outstanding N         safety stop (1..1000000)\n"
        "  --eagain-abort N            stop after N consecutive EAGAIN (1..1000000)\n"
        "  --pool-size N               0 = global pool, >0 = private pulse pool\n"
        "  --pool-rearm N              private pool rearm threshold (0 = auto)\n"
        "  --fixed-priority            create channel with _NTO_CHF_FIXED_PRIORITY\n"
        "  --sender-thread-priority N  0 = inherit (1..255)\n"
        "  --receiver-thread-priority N 0 = inherit (1..255)\n"
        "  --sample-limit N            per-pulse samples in output (0..20000)\n"
        "  --progress-ms N             0 = off, else 100..10000\n"
        "  --pacing P                  sleep | spin\n"
        "  --pid-file PATH             absolute path, [A-Za-z0-9_./-]\n"
        "  --output PATH               write result JSON to PATH (default stdout)\n"
        "  --print-env                 print environment JSON and exit\n"
        "  --version                   print version and exit\n";
}

namespace {

bool parse_u64(const std::string& s, uint64_t min, uint64_t max, uint64_t& out) {
    if (s.empty() || s[0] == '-' || s[0] == '+') return false;
    for (char c : s) {
        if (c < '0' || c > '9') return false;
    }
    errno = 0;
    char* end = nullptr;
    unsigned long long v = std::strtoull(s.c_str(), &end, 10);
    if (errno != 0 || end == nullptr || *end != '\0') return false;
    if (v < min || v > max) return false;
    out = static_cast<uint64_t>(v);
    return true;
}

bool parse_u32(const std::string& s, uint32_t min, uint32_t max, uint32_t& out) {
    uint64_t v = 0;
    if (!parse_u64(s, min, max, v)) return false;
    out = static_cast<uint32_t>(v);
    return true;
}

bool parse_int(const std::string& s, int min, int max, int& out) {
    uint64_t v = 0;
    if (min < 0) return false;  // only non-negative integers are accepted
    if (!parse_u64(s, static_cast<uint64_t>(min), static_cast<uint64_t>(max), v)) return false;
    out = static_cast<int>(v);
    return true;
}

bool parse_rate(const std::string& s, double min, double max, double& out) {
    if (s.empty()) return false;
    for (char c : s) {
        if (!((c >= '0' && c <= '9') || c == '.')) return false;
    }
    errno = 0;
    char* end = nullptr;
    double v = std::strtod(s.c_str(), &end);
    if (errno != 0 || end == nullptr || *end != '\0' || !std::isfinite(v)) return false;
    if (v < min || v > max) return false;
    out = v;
    return true;
}

bool valid_run_id(const std::string& s) {
    if (s.empty() || s.size() > limits::kMaxRunIdLen) return false;
    for (char c : s) {
        bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
                  c == '_' || c == '-';
        if (!ok) return false;
    }
    return true;
}

// Absolute path, restricted character set, no ".." components.
bool valid_path(const std::string& s) {
    if (s.empty() || s.size() > limits::kMaxPathLen || s[0] != '/') return false;
    for (char c : s) {
        bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
                  c == '_' || c == '-' || c == '.' || c == '/';
        if (!ok) return false;
    }
    if (s.find("/../") != std::string::npos) return false;
    if (s.size() >= 3 && s.compare(s.size() - 3, 3, "/..") == 0) return false;
    if (s.back() == '/') return false;
    return true;
}

}  // namespace

ParseResult parse_args(int argc, char** argv, Config& cfg) {
    ParseResult r;
    auto fail = [&r](const std::string& msg) {
        r.ok = false;
        r.error = msg;
        return r;
    };

    for (int i = 1; i < argc; ++i) {
        std::string arg = argv[i];
        std::string val;
        bool has_inline = false;
        size_t eq = arg.find('=');
        if (arg.rfind("--", 0) == 0 && eq != std::string::npos) {
            val = arg.substr(eq + 1);
            arg = arg.substr(0, eq);
            has_inline = true;
        }

        // Flags without values.
        if (arg == "--help" || arg == "-h") {
            r.exit_now = true;
            return r;
        }
        if (arg == "--version") { cfg.print_version = true; r.exit_now = true; continue; }
        if (arg == "--print-env") { cfg.print_env_only = true; continue; }
        if (arg == "--fixed-priority") { cfg.fixed_priority = true; continue; }

        if (arg.rfind("--", 0) != 0) return fail("unexpected argument: " + arg);
        if (!has_inline) {
            if (i + 1 >= argc) return fail("missing value for " + arg);
            val = argv[++i];
        }

        bool ok = true;
        if (arg == "--run-id") {
            ok = valid_run_id(val);
            if (ok) cfg.run_id = val;
        } else if (arg == "--rate") {
            ok = parse_rate(val, limits::kMinRate, limits::kMaxRate, cfg.rate);
        } else if (arg == "--ramp-start-rate") {
            ok = parse_rate(val, limits::kMinRate, limits::kMaxRate, cfg.ramp_start_rate);
        } else if (arg == "--duration-ms") {
            ok = parse_u32(val, limits::kMinDurationMs, limits::kMaxDurationMs, cfg.duration_ms);
        } else if (arg == "--pattern") {
            if (val == "constant") cfg.pattern = Pattern::Constant;
            else if (val == "burst") cfg.pattern = Pattern::Burst;
            else if (val == "ramp") cfg.pattern = Pattern::Ramp;
            else ok = false;
        } else if (arg == "--burst-size") {
            ok = parse_u32(val, 1, limits::kMaxBurstSize, cfg.burst_size);
        } else if (arg == "--priority") {
            ok = parse_int(val, limits::kMinPulsePriority, limits::kMaxPulsePriority, cfg.pulse_priority);
        } else if (arg == "--receiver-delay-us") {
            ok = parse_u32(val, 0, limits::kMaxReceiverDelayUs, cfg.receiver_delay_us);
        } else if (arg == "--deadline-us") {
            ok = parse_u32(val, limits::kMinDeadlineUs, limits::kMaxDeadlineUs, cfg.deadline_us);
        } else if (arg == "--drain-timeout-ms") {
            ok = parse_u32(val, 0, limits::kMaxDrainTimeoutMs, cfg.drain_timeout_ms);
        } else if (arg == "--receive-timeout-ms") {
            ok = parse_u32(val, limits::kMinReceiveTimeoutMs, limits::kMaxReceiveTimeoutMs, cfg.receive_timeout_ms);
        } else if (arg == "--interval-ms") {
            ok = parse_u32(val, limits::kMinIntervalMs, limits::kMaxIntervalMs, cfg.interval_ms);
        } else if (arg == "--max-pulses") {
            ok = parse_u64(val, 1, limits::kMaxPulses, cfg.max_pulses);
        } else if (arg == "--max-outstanding") {
            ok = parse_u64(val, 1, limits::kMaxOutstanding, cfg.max_outstanding);
        } else if (arg == "--eagain-abort") {
            ok = parse_u32(val, 1, limits::kMaxEagainAbort, cfg.eagain_abort);
        } else if (arg == "--pool-size") {
            ok = parse_u32(val, 0, limits::kMaxPoolSize, cfg.pool_size);
        } else if (arg == "--pool-rearm") {
            ok = parse_u32(val, 0, limits::kMaxPoolSize + 1, cfg.pool_rearm);
        } else if (arg == "--sender-thread-priority") {
            ok = parse_int(val, 0, limits::kMaxThreadPriority, cfg.sender_thread_priority);
        } else if (arg == "--receiver-thread-priority") {
            ok = parse_int(val, 0, limits::kMaxThreadPriority, cfg.receiver_thread_priority);
        } else if (arg == "--sample-limit") {
            ok = parse_u32(val, 0, limits::kMaxSampleLimit, cfg.sample_limit);
        } else if (arg == "--progress-ms") {
            ok = parse_u32(val, 0, limits::kMaxProgressMs, cfg.progress_ms) &&
                 (cfg.progress_ms == 0 || cfg.progress_ms >= limits::kMinProgressMs);
        } else if (arg == "--pacing") {
            if (val == "sleep") cfg.pacing = Pacing::Sleep;
            else if (val == "spin") cfg.pacing = Pacing::Spin;
            else ok = false;
        } else if (arg == "--pid-file") {
            ok = valid_path(val);
            if (ok) cfg.pid_file = val;
        } else if (arg == "--output") {
            ok = valid_path(val);
            if (ok) cfg.output_path = val;
        } else {
            return fail("unknown option: " + arg);
        }
        if (!ok) return fail("invalid value for " + arg + ": '" + val + "'");
    }

    // Cross-field validation.
    if (cfg.pool_size > 0 && cfg.pool_rearm > cfg.pool_size + 1) {
        return fail("--pool-rearm must be <= pool-size + 1");
    }
    if (cfg.pool_size == 0 && cfg.pool_rearm != 0) {
        return fail("--pool-rearm requires --pool-size > 0");
    }
    double expected = target_average_rate(cfg) * (cfg.duration_ms / 1000.0);
    if (expected < 1.0) {
        return fail("rate x duration yields fewer than one pulse");
    }
    return r;
}

}  // namespace pb
