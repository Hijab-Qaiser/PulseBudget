// PulseBudget native engine - experiment configuration and argument parsing.
//
// This header is portable (no QNX dependencies) so it can be unit-tested on
// the development host as well as compiled for the QNX target.
#pragma once

#include <cstdint>
#include <string>

namespace pb {

constexpr const char* kEngineVersion = "1.0.0";
constexpr const char* kResultSchema = "pulsebudget.engine.result";
constexpr int kResultSchemaVersion = 1;

enum class Pattern { Constant, Burst, Ramp };
enum class Pacing { Sleep, Spin };

// Hard, engine-side limits. The backend applies its own (equal or stricter)
// limits; these exist so the binary is safe even when invoked by hand.
namespace limits {
constexpr double kMinRate = 1.0;
constexpr double kMaxRate = 200000.0;
constexpr uint32_t kMinDurationMs = 100;
constexpr uint32_t kMaxDurationMs = 120000;
constexpr uint32_t kMaxBurstSize = 10000;
constexpr int kMinPulsePriority = 1;
constexpr int kMaxPulsePriority = 255;
constexpr uint32_t kMaxReceiverDelayUs = 100000;
constexpr uint32_t kMinDeadlineUs = 1;
constexpr uint32_t kMaxDeadlineUs = 10000000;
constexpr uint32_t kMaxDrainTimeoutMs = 30000;
constexpr uint32_t kMinReceiveTimeoutMs = 1;
constexpr uint32_t kMaxReceiveTimeoutMs = 1000;
constexpr uint32_t kMinIntervalMs = 10;
constexpr uint32_t kMaxIntervalMs = 10000;
constexpr uint64_t kMaxPulses = 5000000;
constexpr uint32_t kMaxPoolSize = 1000000;
constexpr uint64_t kMaxOutstanding = 1000000;
constexpr uint32_t kMaxEagainAbort = 1000000;
constexpr int kMaxThreadPriority = 255;
constexpr uint32_t kMaxSampleLimit = 20000;
constexpr uint32_t kMinProgressMs = 100;
constexpr uint32_t kMaxProgressMs = 10000;
constexpr size_t kMaxPathLen = 255;
constexpr size_t kMaxRunIdLen = 64;
}  // namespace limits

struct Config {
    std::string run_id = "manual";
    double rate = 1000.0;             // constant/burst: average rate; ramp: end rate (pulses/s)
    double ramp_start_rate = 100.0;   // ramp only: start rate (pulses/s)
    uint32_t duration_ms = 2000;      // send window
    Pattern pattern = Pattern::Constant;
    uint32_t burst_size = 50;         // burst only: pulses sent back-to-back per burst
    int pulse_priority = 10;          // MsgSendPulse() priority
    uint32_t receiver_delay_us = 0;   // simulated per-pulse processing (busy-wait)
    uint32_t deadline_us = 1000;      // latency threshold for deadline violations
    uint32_t drain_timeout_ms = 1000; // time allowed after sending ends for delivery
    uint32_t receive_timeout_ms = 50; // bound on each MsgReceivePulse() call
    uint32_t interval_ms = 100;       // width of per-interval activity buckets
    uint64_t max_pulses = 1000000;    // hard cap on pulses attempted in one run
    uint64_t max_outstanding = 50000; // safety stop: observed outstanding limit
    uint32_t eagain_abort = 1000;     // safety stop: consecutive EAGAIN failures
    uint32_t pool_size = 0;           // 0 = kernel global pool; >0 = private pool
    uint32_t pool_rearm = 0;          // 0 = auto (pool_size / 2, min 1)
    bool fixed_priority = false;      // _NTO_CHF_FIXED_PRIORITY on the channel
    int sender_thread_priority = 0;   // 0 = inherit
    int receiver_thread_priority = 0; // 0 = inherit
    uint32_t sample_limit = 2000;     // per-pulse trace samples in the output
    uint32_t progress_ms = 500;       // 0 disables progress lines on stderr
    Pacing pacing = Pacing::Sleep;
    std::string pid_file;
    std::string output_path;
    bool print_env_only = false;
    bool print_version = false;
};

struct ParseResult {
    bool ok = true;        // false: invalid arguments, error holds the reason
    bool exit_now = false; // true: --help / --version handled, exit 0
    std::string error;
};

ParseResult parse_args(int argc, char** argv, Config& cfg);
std::string usage();
const char* pattern_name(Pattern p);
const char* pacing_name(Pacing p);

// Average target rate over the send window (pulses/s).
double target_average_rate(const Config& cfg);

}  // namespace pb
