// PulseBudget native engine - QNX pulse experiment runner.
//
// Architecture
//   * One private channel (_NTO_CHF_PRIVATE) owned by this process, created
//     with ChannelCreate() or, when --pool-size > 0, ChannelCreatePulsePool()
//     with an explicit exhaustion event (never the default SIGKILL policy).
//   * One side-channel connection (ConnectAttach(..., _NTO_SIDE_CHANNEL, ...)).
//   * Sender thread: paces MsgSendPulse() calls according to a deterministic
//     schedule. The pulse value carries a unique sequence id, so the kernel's
//     pulse compression (same priority + code + value) does not merge pulses.
//   * Receiver thread: MsgReceivePulse() bounded by TimerTimeout() with
//     _NTO_TIMEOUT_RECEIVE, timestamps each pulse, then busy-waits for the
//     configured processing delay.
//   * Main thread: progress reporting on stderr, watchdog, cancellation.
//
// Timestamps are CLOCK_MONOTONIC on the QNX guest. send_ts is taken
// immediately before MsgSendPulse(); recv_ts immediately after
// MsgReceivePulse() returns, before the processing delay. Per-pulse arrays are
// written by exactly one thread each and only read by other threads after
// pthread_join(), so they need no synchronisation. Live counters are atomics.
#include "pulsebudget/engine.hpp"

#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <sched.h>
#include <semaphore.h>
#include <signal.h>
#include <sys/neutrino.h>
#include <sys/stat.h>
#include <sys/syspage.h>
#include <sys/utsname.h>
#include <time.h>
#include <unistd.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <map>
#include <new>
#include <vector>

#include "pulsebudget/json_writer.hpp"
#include "pulsebudget/schedule.hpp"
#include "pulsebudget/stats.hpp"

namespace pb {

namespace {

constexpr int kDataPulseCode = _PULSE_CODE_MINAVAIL + 1;
constexpr uint64_t kNsPerMs = 1000000ull;
constexpr uint64_t kSpinThresholdNs = 2 * kNsPerMs;
constexpr uint64_t kMaxSleepChunkNs = 50 * kNsPerMs;
constexpr uint64_t kLateThresholdNs = 1 * kNsPerMs;
constexpr uint64_t kCancelDrainCapNs = 250 * kNsPerMs;
constexpr uint64_t kWatchdogGraceNs = 15000 * kNsPerMs;

inline uint64_t now_ns() {
    timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<uint64_t>(ts.tv_sec) * 1000000000ull + static_cast<uint64_t>(ts.tv_nsec);
}

inline timespec to_timespec(uint64_t ns) {
    timespec ts;
    ts.tv_sec = static_cast<time_t>(ns / 1000000000ull);
    ts.tv_nsec = static_cast<long>(ns % 1000000000ull);
    return ts;
}

struct ClockOverhead {
    uint64_t min_ns = 0;
    uint64_t median_ns = 0;
};

// Cost of back-to-back clock_gettime(CLOCK_MONOTONIC) calls. This is part of
// every latency sample and is reported so it can be accounted for.
ClockOverhead measure_clock_overhead() {
    std::vector<uint64_t> d;
    d.reserve(2000);
    uint64_t prev = now_ns();
    for (int i = 0; i < 2000; ++i) {
        uint64_t t = now_ns();
        d.push_back(t - prev);
        prev = t;
    }
    std::sort(d.begin(), d.end());
    ClockOverhead o;
    o.min_ns = d.front();
    o.median_ns = d[d.size() / 2];
    return o;
}

struct Shared {
    const Config* cfg = nullptr;
    const Schedule* schedule = nullptr;
    std::atomic<bool>* stop = nullptr;

    int chid = -1;
    int coid = -1;
    uint64_t capacity = 0;
    uint64_t t0 = 0;
    uint64_t interval_ns = 0;
    size_t num_intervals = 0;

    // Per-pulse arrays (single writer each; read after join).
    uint64_t* send_ts = nullptr;  // written by sender
    int32_t* send_status = nullptr; // 0 = ok, >0 = errno (sender)
    uint64_t* recv_ts = nullptr;  // 0 = not received (receiver)

    // Live counters.
    std::atomic<uint64_t> attempted{0};
    std::atomic<uint64_t> sent_ok{0};
    std::atomic<uint64_t> send_failed{0};
    std::atomic<uint64_t> received{0};
    std::atomic<bool> sender_done{false};
    std::atomic<bool> receiver_done{false};
    std::atomic<uint64_t> sender_done_ns{0};
    std::atomic<uint64_t> peak_outstanding_live{0};

    // Sender-only results.
    std::map<int, uint64_t> send_errors;
    std::vector<uint64_t> interval_peak_outstanding;
    uint64_t send_end_ns = 0;
    bool cap_reached = false;
    bool sender_stopped_by_flag = false;  // sender observed the stop flag (cancellation)
    const char* safety_stop = nullptr;  // reason the sender stopped early
    int sender_fatal_errno = 0;
    int sender_priority_effective = -1;

    // Receiver-only results.
    std::map<int, uint64_t> recv_errors;
    uint64_t duplicates = 0;
    uint64_t unknown_seq = 0;
    uint64_t unexpected_code = 0;
    uint64_t timeouts = 0;
    uint64_t first_recv_ns = 0;
    uint64_t last_recv_ns = 0;
    int receiver_fatal_errno = 0;
    bool receiver_drain_cut = false;  // drain shortened because of the stop flag
    int receiver_priority_effective = -1;
    uint64_t receiver_end_ns = 0;
};

int current_priority() {
    int policy = 0;
    sched_param sp;
    if (pthread_getschedparam(pthread_self(), &policy, &sp) != 0) return -1;
    return sp.sched_priority;
}

void busy_wait_until(uint64_t deadline) {
    while (now_ns() < deadline) {
        // Intentional spin: models CPU-bound receiver work.
    }
}

void* sender_main(void* arg) {
    Shared& s = *static_cast<Shared*>(arg);
    const Config& cfg = *s.cfg;
    s.sender_priority_effective = current_priority();

    uint64_t ok_local = 0;
    uint32_t consecutive_eagain = 0;
    uint64_t i = 0;

    for (;;) {
        if (s.stop->load(std::memory_order_relaxed)) {
            s.sender_stopped_by_flag = true;
            break;
        }
        if (s.receiver_done.load(std::memory_order_acquire)) {
            s.safety_stop = "receiver_exited";
            break;
        }
        uint64_t offset = 0;
        if (!s.schedule->target_ns(i, offset)) break;  // send window over
        if (i >= s.capacity) {
            s.cap_reached = true;
            break;
        }
        const uint64_t target = s.t0 + offset;

        // Pace until the target time. Sleeping yields the CPU (resolution is
        // limited by the system clock period); spinning is precise but
        // monopolises a CPU and is only used for the final < 2 ms.
        for (;;) {
            uint64_t now = now_ns();
            if (now >= target || s.stop->load(std::memory_order_relaxed)) break;
            uint64_t rem = target - now;
            if (cfg.pacing == Pacing::Spin && rem <= kSpinThresholdNs) continue;
            uint64_t wake = now + std::min(rem, kMaxSleepChunkNs);
            if (cfg.pacing == Pacing::Spin) wake = std::min(wake, target - kSpinThresholdNs / 2);
            timespec ts = to_timespec(wake);
            clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &ts, nullptr);
        }
        if (s.stop->load(std::memory_order_relaxed)) {
            s.sender_stopped_by_flag = true;
            break;
        }

        const uint64_t ts_send = now_ns();
        s.send_ts[i] = ts_send;
        int rc = MsgSendPulse(s.coid, cfg.pulse_priority, kDataPulseCode, static_cast<long>(i));
        int err = (rc == -1) ? errno : 0;
        s.send_status[i] = err;
        s.attempted.store(i + 1, std::memory_order_relaxed);
        ++i;

        if (err != 0) {
            s.send_errors[err]++;
            s.send_failed.fetch_add(1, std::memory_order_relaxed);
            if (err == EAGAIN) {
                if (++consecutive_eagain >= cfg.eagain_abort) {
                    s.safety_stop = "consecutive_eagain_limit";
                    break;
                }
            } else if (err == EBADF || err == EINVAL || err == EPERM || err == ESRVRFAULT) {
                // Not a load effect: the connection or arguments are unusable.
                s.sender_fatal_errno = err;
                break;
            }
            continue;
        }
        consecutive_eagain = 0;
        ++ok_local;
        s.sent_ok.store(ok_local, std::memory_order_release);

        // Observed outstanding: successful sends minus pulses the receiver
        // has recorded so far. This is an application-level observation, not
        // the kernel's queue occupancy.
        uint64_t rcv = s.received.load(std::memory_order_acquire);
        uint64_t outstanding = ok_local > rcv ? ok_local - rcv : 0;
        if (outstanding > s.peak_outstanding_live.load(std::memory_order_relaxed)) {
            s.peak_outstanding_live.store(outstanding, std::memory_order_relaxed);
        }
        size_t idx = static_cast<size_t>((ts_send - s.t0) / s.interval_ns);
        if (idx < s.num_intervals && outstanding > s.interval_peak_outstanding[idx]) {
            s.interval_peak_outstanding[idx] = outstanding;
        }
        if (outstanding >= cfg.max_outstanding) {
            s.safety_stop = "max_outstanding_limit";
            break;
        }
    }

    s.send_end_ns = now_ns();
    s.sender_done_ns.store(s.send_end_ns, std::memory_order_relaxed);
    s.sender_done.store(true, std::memory_order_release);
    return nullptr;
}

void* receiver_main(void* arg) {
    Shared& s = *static_cast<Shared*>(arg);
    const Config& cfg = *s.cfg;
    s.receiver_priority_effective = current_priority();

    const uint64_t timeout_ns = static_cast<uint64_t>(cfg.receive_timeout_ms) * kNsPerMs;
    const uint64_t drain_ns = static_cast<uint64_t>(cfg.drain_timeout_ms) * kNsPerMs;
    const uint64_t delay_ns = static_cast<uint64_t>(cfg.receiver_delay_us) * 1000ull;
    uint64_t received_local = 0;

    for (;;) {
        if (s.sender_done.load(std::memory_order_acquire)) {
            uint64_t ok = s.sent_ok.load(std::memory_order_acquire);
            if (received_local >= ok) break;  // everything sent has arrived
            uint64_t allowed = drain_ns;
            const bool stopping = s.stop->load(std::memory_order_relaxed);
            if (stopping) allowed = std::min(allowed, kCancelDrainCapNs);
            if (now_ns() >= s.sender_done_ns.load(std::memory_order_relaxed) + allowed) {
                s.receiver_drain_cut = stopping && allowed < drain_ns;
                break;
            }
        }

        // Bounded receive: the timeout applies only to the next blocking
        // kernel call (STATE_RECEIVE) and is cleared when it returns.
        uint64_t to = timeout_ns;
        if (TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, nullptr, &to, nullptr) == -1) {
            s.recv_errors[errno]++;
        }
        struct _pulse pulse;
        int rc = MsgReceivePulse(s.chid, &pulse, sizeof pulse, nullptr);
        const uint64_t ts_recv = now_ns();
        if (rc == -1) {
            int e = errno;
            if (e == ETIMEDOUT) {
                s.timeouts++;
                continue;
            }
            if (e == EINTR) continue;
            s.recv_errors[e]++;
            if (e == ESRCH || e == EFAULT) {
                s.receiver_fatal_errno = e;
                break;
            }
            continue;
        }

        if (pulse.code != kDataPulseCode) {
            s.unexpected_code++;
            continue;
        }
        uint64_t seq = static_cast<uint64_t>(pulse.value.sival_ulong);
        if (seq >= s.capacity) {
            s.unknown_seq++;
            continue;
        }
        if (s.recv_ts[seq] != 0) {
            s.duplicates++;
            continue;
        }
        s.recv_ts[seq] = ts_recv;
        if (s.first_recv_ns == 0) s.first_recv_ns = ts_recv;
        s.last_recv_ns = ts_recv;
        ++received_local;
        s.received.store(received_local, std::memory_order_release);

        if (delay_ns > 0) busy_wait_until(ts_recv + delay_ns);
    }

    s.receiver_end_ns = now_ns();
    s.receiver_done.store(true, std::memory_order_release);
    return nullptr;
}

// Creates a thread, optionally with an explicit priority. If the explicit
// priority is refused (e.g. insufficient privilege) the thread is created
// with inherited scheduling and a warning is recorded.
int create_thread(pthread_t* th, void* (*fn)(void*), void* arg, int prio, const char* role,
                  std::vector<std::string>& warnings) {
    pthread_attr_t attr;
    pthread_attr_init(&attr);
    if (prio > 0) {
        int policy = SCHED_RR;
        sched_param sp;
        pthread_getschedparam(pthread_self(), &policy, &sp);
        sp.sched_priority = prio;
        pthread_attr_setinheritsched(&attr, PTHREAD_EXPLICIT_SCHED);
        pthread_attr_setschedpolicy(&attr, policy);
        pthread_attr_setschedparam(&attr, &sp);
    }
    int rc = pthread_create(th, &attr, fn, arg);
    pthread_attr_destroy(&attr);
    if (rc != 0 && prio > 0) {
        warnings.push_back(std::string(role) + " thread priority " + std::to_string(prio) +
                           " refused (" + errno_name(rc) + "); using inherited priority");
        rc = pthread_create(th, nullptr, fn, arg);
    }
    return rc;
}

void write_environment(JsonWriter& w) {
    w.begin_object();
    utsname u;
    if (uname(&u) == 0) {
        w.kv("sysname", u.sysname);
        w.kv("nodename", u.nodename);
        w.kv("release", u.release);
        w.kv("version", u.version);
        w.kv("machine", u.machine);
    }
    w.kv("num_cpus", static_cast<unsigned>(_syspage_ptr ? _syspage_ptr->num_cpu : 0));
    struct _clockperiod cp;
    std::memset(&cp, 0, sizeof cp);
    if (ClockPeriod(CLOCK_REALTIME, nullptr, &cp, 0) == 0) {
        w.kv("clock_period_ns", static_cast<unsigned long long>(cp.nsec));
    } else {
        w.kv_null("clock_period_ns");
    }
    timespec res;
    if (clock_getres(CLOCK_MONOTONIC, &res) == 0) {
        w.kv("monotonic_resolution_ns",
             static_cast<unsigned long long>(res.tv_sec) * 1000000000ull + static_cast<unsigned long long>(res.tv_nsec));
    }
    w.kv("pid", static_cast<long>(getpid()));
    w.kv("engine_version", kEngineVersion);
    w.end_object();
}

void write_latency(JsonWriter& w, const LatencySummary& l) {
    w.begin_object();
    w.kv("count", static_cast<unsigned long long>(l.count));
    if (l.count == 0) {
        for (const char* k : {"min", "max", "mean", "stddev", "p50", "p90", "p95", "p99", "p999"}) w.kv_null(k);
    } else {
        w.kv("min", static_cast<unsigned long long>(l.min));
        w.kv("max", static_cast<unsigned long long>(l.max));
        w.kv("mean", l.mean);
        w.kv("stddev", l.stddev);
        w.kv("p50", static_cast<unsigned long long>(l.p50));
        w.kv("p90", static_cast<unsigned long long>(l.p90));
        w.kv("p95", static_cast<unsigned long long>(l.p95));
        w.kv("p99", static_cast<unsigned long long>(l.p99));
        w.kv("p999", static_cast<unsigned long long>(l.p999));
    }
    w.end_object();
}

void write_errno_map(JsonWriter& w, const std::map<int, uint64_t>& m) {
    w.begin_array();
    for (const auto& kv : m) {
        w.begin_object();
        w.kv("errno", kv.first);
        w.kv("name", errno_name(kv.first));
        w.kv("message", std::strerror(kv.first));
        w.kv("count", static_cast<unsigned long long>(kv.second));
        w.end_object();
    }
    w.end_array();
}

void write_config(JsonWriter& w, const Config& c) {
    w.begin_object();
    w.kv("run_id", c.run_id);
    w.kv("pattern", pattern_name(c.pattern));
    w.kv("rate", c.rate);
    w.kv("ramp_start_rate", c.ramp_start_rate);
    w.kv("duration_ms", c.duration_ms);
    w.kv("burst_size", c.burst_size);
    w.kv("pulse_priority", c.pulse_priority);
    w.kv("receiver_delay_us", c.receiver_delay_us);
    w.kv("deadline_us", c.deadline_us);
    w.kv("drain_timeout_ms", c.drain_timeout_ms);
    w.kv("receive_timeout_ms", c.receive_timeout_ms);
    w.kv("interval_ms", c.interval_ms);
    w.kv("max_pulses", static_cast<unsigned long long>(c.max_pulses));
    w.kv("max_outstanding", static_cast<unsigned long long>(c.max_outstanding));
    w.kv("eagain_abort", c.eagain_abort);
    w.kv("pool_size", c.pool_size);
    w.kv("pool_rearm", c.pool_rearm);
    w.kv("fixed_priority", c.fixed_priority);
    w.kv("sender_thread_priority", c.sender_thread_priority);
    w.kv("receiver_thread_priority", c.receiver_thread_priority);
    w.kv("sample_limit", c.sample_limit);
    w.kv("pacing", pacing_name(c.pacing));
    w.end_object();
}

struct Interval {
    uint64_t attempted = 0;
    uint64_t sent_ok = 0;
    uint64_t send_failed = 0;
    uint64_t eagain = 0;
    uint64_t received = 0;
    uint64_t deadline_violations = 0;
    std::vector<uint64_t> latencies;  // by send interval
};

}  // namespace

std::string errno_name(int e) {
    switch (e) {
        case EOK: return "EOK";
        case EAGAIN: return "EAGAIN";
        case EBADF: return "EBADF";
        case EINVAL: return "EINVAL";
        case EPERM: return "EPERM";
        case ESRVRFAULT: return "ESRVRFAULT";
        case EFAULT: return "EFAULT";
        case EINTR: return "EINTR";
        case ESRCH: return "ESRCH";
        case ETIMEDOUT: return "ETIMEDOUT";
        case ENOMEM: return "ENOMEM";
        case EOVERFLOW: return "EOVERFLOW";
        case ENOTSUP: return "ENOTSUP";
        case EMFILE: return "EMFILE";
        case ENXIO: return "ENXIO";
        default: return "E" + std::to_string(e);
    }
}

std::string environment_json() {
    std::string out;
    JsonWriter w(out);
    write_environment(w);
    return out;
}

RunStatus run_experiment(const Config& cfg, std::atomic<bool>& stop_flag, std::string& json_out) {
    std::vector<std::string> warnings;
    RunStatus status = RunStatus::Completed;
    std::string error_stage;
    int error_errno = 0;
    std::string error_message;

    const ClockOverhead overhead = measure_clock_overhead();
    const Schedule schedule(cfg);

    Shared s;
    s.cfg = &cfg;
    s.schedule = &schedule;
    s.stop = &stop_flag;
    s.interval_ns = static_cast<uint64_t>(cfg.interval_ms) * kNsPerMs;
    s.capacity = std::min<uint64_t>(cfg.max_pulses, schedule.expected_upper_bound());
    const uint64_t horizon_ns = schedule.window_ns() +
                                static_cast<uint64_t>(cfg.drain_timeout_ms) * kNsPerMs + kWatchdogGraceNs;
    s.num_intervals = static_cast<size_t>(horizon_ns / s.interval_ns) + 2;
    s.interval_peak_outstanding.assign(s.num_intervals, 0);

    // Pre-allocate all per-pulse storage before the measured window.
    s.send_ts = new (std::nothrow) uint64_t[s.capacity]();
    s.recv_ts = new (std::nothrow) uint64_t[s.capacity]();
    s.send_status = new (std::nothrow) int32_t[s.capacity]();

    sem_t* pool_sem = SEM_FAILED;
    unsigned pool_rearm = 0;
    unsigned channel_flags = _NTO_CHF_PRIVATE | (cfg.fixed_priority ? _NTO_CHF_FIXED_PRIORITY : 0u);
    bool threads_started = false;
    pthread_t sender_th{}, receiver_th{};

    if (!s.send_ts || !s.recv_ts || !s.send_status) {
        status = RunStatus::Error;
        error_stage = "allocate";
        error_errno = ENOMEM;
        error_message = "could not allocate per-pulse storage for " + std::to_string(s.capacity) + " pulses";
    }

    // --- Channel setup -----------------------------------------------------
    if (status != RunStatus::Error) {
        if (cfg.pool_size > 0) {
            // Private pulse pool. The default exhaustion policy delivers
            // SIGKILL to the channel owner, so we ALWAYS supply a custom
            // event: SIGEV_SEM on an anonymous named semaphore (SIGEV_SEM is
            // not valid for unnamed semaphores). When the pool is empty the
            // kernel posts the semaphore and the pulse is not queued.
            pool_sem = sem_open(SEM_ANON, O_ANON, S_IRWXU, 0);
            if (pool_sem == SEM_FAILED) {
                status = RunStatus::Error;
                error_stage = "sem_open";
                error_errno = errno;
                error_message = "could not create exhaustion-notification semaphore; refusing to create a pulse pool "
                                "without a custom exhaustion event";
            } else {
                pool_rearm = cfg.pool_rearm != 0 ? cfg.pool_rearm : std::max(1u, cfg.pool_size / 2);
                struct nto_channel_config cc;
                std::memset(&cc, 0, sizeof cc);
                SIGEV_SEM_INIT(&cc.event, pool_sem);
                cc.num_pulses = cfg.pool_size;
                cc.rearm_threshold = pool_rearm;
                cc.options = _NTO_CHO_CUSTOM_EVENT;
                s.chid = ChannelCreatePulsePool(channel_flags, &cc);
                if (s.chid == -1) {
                    status = RunStatus::Error;
                    error_stage = "ChannelCreatePulsePool";
                    error_errno = errno;
                    error_message = std::strerror(error_errno);
                }
            }
        } else {
            s.chid = ChannelCreate(channel_flags);
            if (s.chid == -1) {
                status = RunStatus::Error;
                error_stage = "ChannelCreate";
                error_errno = errno;
                error_message = std::strerror(error_errno);
            }
        }
    }

    if (status != RunStatus::Error) {
        s.coid = ConnectAttach(0, 0, s.chid, _NTO_SIDE_CHANNEL, _NTO_COF_CLOEXEC);
        if (s.coid == -1) {
            status = RunStatus::Error;
            error_stage = "ConnectAttach";
            error_errno = errno;
            error_message = std::strerror(error_errno);
        }
    }

    // --- Run ---------------------------------------------------------------
    uint64_t watchdog_fired = 0;
    if (status != RunStatus::Error) {
        // Termination signals are deliberately NOT blocked in the worker
        // threads: the kernel may then run the handler (which only stores a
        // lock-free atomic) on whichever thread is executing. If only the
        // main thread could take them, a higher-priority spinning sender or
        // busy receiver on a single CPU could starve cancellation.

        s.t0 = now_ns() + 20 * kNsPerMs;  // small lead so both threads are ready
        int rc = create_thread(&receiver_th, receiver_main, &s, cfg.receiver_thread_priority, "receiver", warnings);
        if (rc == 0) {
            rc = create_thread(&sender_th, sender_main, &s, cfg.sender_thread_priority, "sender", warnings);
            if (rc != 0) {
                // Let the receiver finish promptly.
                s.sender_done_ns.store(now_ns());
                s.sender_done.store(true);
                pthread_join(receiver_th, nullptr);
            }
        }

        if (rc != 0) {
            status = RunStatus::Error;
            error_stage = "pthread_create";
            error_errno = rc;
            error_message = std::strerror(rc);
        } else {
            threads_started = true;
            uint64_t next_progress = s.t0 + static_cast<uint64_t>(cfg.progress_ms) * kNsPerMs;
            const uint64_t watchdog = s.t0 + horizon_ns;
            while (!(s.sender_done.load(std::memory_order_acquire) &&
                     s.receiver_done.load(std::memory_order_acquire))) {
                uint64_t now = now_ns();
                if (now >= watchdog && !stop_flag.load()) {
                    stop_flag.store(true);
                    watchdog_fired = now;
                    warnings.push_back("watchdog stopped the run after exceeding the expected horizon");
                }
                if (cfg.progress_ms > 0 && now >= next_progress) {
                    uint64_t ok = s.sent_ok.load(std::memory_order_relaxed);
                    uint64_t rcv = s.received.load(std::memory_order_relaxed);
                    std::fprintf(stderr,
                                 "{\"type\":\"progress\",\"run_id\":\"%s\",\"elapsed_ms\":%llu,\"attempted\":%llu,"
                                 "\"sent_ok\":%llu,\"send_failed\":%llu,\"received\":%llu,\"outstanding\":%llu,"
                                 "\"phase\":\"%s\"}\n",
                                 JsonWriter::escape(cfg.run_id).c_str(),
                                 static_cast<unsigned long long>((now - s.t0) / kNsPerMs),
                                 static_cast<unsigned long long>(s.attempted.load(std::memory_order_relaxed)),
                                 static_cast<unsigned long long>(ok),
                                 static_cast<unsigned long long>(s.send_failed.load(std::memory_order_relaxed)),
                                 static_cast<unsigned long long>(rcv),
                                 static_cast<unsigned long long>(ok > rcv ? ok - rcv : 0),
                                 s.sender_done.load() ? "draining" : "sending");
                    std::fflush(stderr);
                    next_progress = now + static_cast<uint64_t>(cfg.progress_ms) * kNsPerMs;
                }
                timespec ts = to_timespec(now + 20 * kNsPerMs);
                clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &ts, nullptr);
            }
            pthread_join(sender_th, nullptr);
            pthread_join(receiver_th, nullptr);
            // Cancelled only if a worker actually cut the run short; a signal that
            // arrives after both threads finished does not relabel a complete run.
            if (!watchdog_fired && (s.sender_stopped_by_flag || s.receiver_drain_cut)) status = RunStatus::Cancelled;
            if (watchdog_fired) {
                status = RunStatus::Error;
                error_stage = "watchdog";
                error_errno = ETIMEDOUT;
                error_message = "run exceeded duration + drain timeout + 15 s and was stopped; partial results";
            } else if (s.sender_fatal_errno != 0) {
                status = RunStatus::Error;
                error_stage = "MsgSendPulse";
                error_errno = s.sender_fatal_errno;
                error_message = std::strerror(s.sender_fatal_errno);
            } else if (s.receiver_fatal_errno != 0) {
                status = RunStatus::Error;
                error_stage = "MsgReceivePulse";
                error_errno = s.receiver_fatal_errno;
                error_message = std::strerror(s.receiver_fatal_errno);
            }
        }
    }

    // --- Exhaustion notifications and cleanup --------------------------------
    int pool_notifications = -1;
    if (pool_sem != SEM_FAILED) {
        int v = 0;
        if (sem_getvalue(pool_sem, &v) == 0) pool_notifications = v;
    }
    if (s.coid != -1 && ConnectDetach(s.coid) == -1) {
        warnings.push_back(std::string("ConnectDetach failed: ") + std::strerror(errno));
    }
    if (s.chid != -1 && ChannelDestroy(s.chid) == -1) {
        warnings.push_back(std::string("ChannelDestroy failed: ") + std::strerror(errno));
    }
    if (pool_sem != SEM_FAILED) sem_close(pool_sem);

    // --- Analysis ----------------------------------------------------------
    const uint64_t attempted = threads_started ? s.attempted.load() : 0;
    const uint64_t deadline_ns = static_cast<uint64_t>(cfg.deadline_us) * 1000ull;
    std::vector<Interval> iv(s.num_intervals);
    std::vector<uint64_t> latencies;
    std::vector<uint64_t> lateness;
    latencies.reserve(static_cast<size_t>(s.sent_ok.load()));
    lateness.reserve(static_cast<size_t>(attempted));
    uint64_t sent_ok = 0, send_failed = 0, matched = 0, violations = 0, received_despite_error = 0;
    uint64_t late_count = 0;
    size_t last_interval = 0;

    auto interval_of = [&](uint64_t ts) -> size_t {
        if (ts < s.t0) return 0;
        size_t k = static_cast<size_t>((ts - s.t0) / s.interval_ns);
        return std::min(k, s.num_intervals - 1);
    };

    for (uint64_t i = 0; i < attempted; ++i) {
        size_t k = interval_of(s.send_ts[i]);
        last_interval = std::max(last_interval, k);
        Interval& in = iv[k];
        in.attempted++;
        uint64_t off = 0;
        if (schedule.target_ns(i, off)) {
            uint64_t target = s.t0 + off;
            uint64_t late = s.send_ts[i] > target ? s.send_ts[i] - target : 0;
            lateness.push_back(late);
            if (late > kLateThresholdNs) late_count++;
        }
        if (s.send_status[i] != 0) {
            send_failed++;
            in.send_failed++;
            if (s.send_status[i] == EAGAIN) in.eagain++;
            if (s.recv_ts[i] != 0) received_despite_error++;
            continue;
        }
        sent_ok++;
        in.sent_ok++;
        if (s.recv_ts[i] != 0) {
            matched++;
            uint64_t lat = s.recv_ts[i] >= s.send_ts[i] ? s.recv_ts[i] - s.send_ts[i] : 0;
            latencies.push_back(lat);
            in.latencies.push_back(lat);
            if (lat > deadline_ns) {
                violations++;
                in.deadline_violations++;
            }
            size_t kr = interval_of(s.recv_ts[i]);
            iv[kr].received++;
            last_interval = std::max(last_interval, kr);
        }
    }

    const Histogram hist = log2_histogram(latencies);
    const LatencySummary lat = summarize(latencies);
    const LatencySummary late_summary = summarize(lateness);
    const uint64_t not_observed = sent_ok - matched;

    // --- Serialise ---------------------------------------------------------
    std::string out;
    out.reserve(256 * 1024);
    JsonWriter w(out);
    w.begin_object();
    w.kv("schema", kResultSchema);
    w.kv("schema_version", kResultSchemaVersion);
    w.kv("engine_version", kEngineVersion);
    w.kv("data_source", "qnx_native_engine");
    w.kv("run_id", cfg.run_id);
    w.kv("status", status == RunStatus::Completed ? "completed"
                   : status == RunStatus::Cancelled ? "cancelled" : "error");
    if (status == RunStatus::Error) {
        w.key("error");
        w.begin_object();
        w.kv("stage", error_stage);
        w.kv("errno", error_errno);
        w.kv("errno_name", errno_name(error_errno));
        w.kv("message", error_message);
        w.end_object();
    } else {
        w.kv_null("error");
    }
    w.key("config");
    write_config(w, cfg);
    w.key("environment");
    write_environment(w);

    w.key("channel");
    w.begin_object();
    w.kv("private", true);
    w.kv("flags", channel_flags);
    w.kv("fixed_priority", cfg.fixed_priority);
    w.kv("connection", "side_channel");
    w.kv("pulse_code", kDataPulseCode);
    w.key("pulse_pool");
    w.begin_object();
    w.kv("enabled", cfg.pool_size > 0);
    if (cfg.pool_size > 0) {
        w.kv("num_pulses", cfg.pool_size);
        w.kv("rearm_threshold", pool_rearm);
        w.kv("exhaustion_policy", "custom_event_sigev_sem");
        w.kv("exhaustion_policy_description",
             "_NTO_CHO_CUSTOM_EVENT with SIGEV_SEM on an anonymous named semaphore: the owner is notified and "
             "the pulse is not queued; the default SIGKILL policy is never used");
        if (pool_notifications >= 0) w.kv("exhaustion_notifications", pool_notifications);
        else w.kv_null("exhaustion_notifications");
        w.kv("notification_note",
             "notifications are rate-limited by rearm_threshold and therefore are not a count of dropped pulses");
    } else {
        w.kv("allocation", "kernel_global_pool");
    }
    w.end_object();
    w.end_object();

    w.key("timing");
    w.begin_object();
    w.kv("clock", "CLOCK_MONOTONIC");
    w.kv("start_ns", static_cast<unsigned long long>(s.t0));
    w.kv("send_window_target_ns", static_cast<unsigned long long>(schedule.window_ns()));
    w.kv("send_window_actual_ns",
         static_cast<unsigned long long>(threads_started && s.send_end_ns > s.t0 ? s.send_end_ns - s.t0 : 0));
    w.kv("receiver_end_ns",
         static_cast<unsigned long long>(threads_started && s.receiver_end_ns > s.t0 ? s.receiver_end_ns - s.t0 : 0));
    w.kv("last_receive_offset_ns",
         static_cast<unsigned long long>(s.last_recv_ns > s.t0 ? s.last_recv_ns - s.t0 : 0));
    w.key("clock_gettime_overhead_ns");
    w.begin_object();
    w.kv("min", static_cast<unsigned long long>(overhead.min_ns));
    w.kv("median", static_cast<unsigned long long>(overhead.median_ns));
    w.end_object();
    w.end_object();

    w.key("counts");
    w.begin_object();
    w.kv("attempted", static_cast<unsigned long long>(attempted));
    w.kv("sent_ok", static_cast<unsigned long long>(sent_ok));
    w.kv("send_failed", static_cast<unsigned long long>(send_failed));
    w.kv("received", static_cast<unsigned long long>(matched));
    w.kv("not_observed_before_drain_timeout", static_cast<unsigned long long>(not_observed));
    w.kv("duplicates", static_cast<unsigned long long>(s.duplicates));
    w.kv("unknown_sequence", static_cast<unsigned long long>(s.unknown_seq));
    w.kv("unexpected_pulse_code", static_cast<unsigned long long>(s.unexpected_code));
    w.kv("received_despite_send_error", static_cast<unsigned long long>(received_despite_error));
    w.kv("receive_timeouts", static_cast<unsigned long long>(s.timeouts));
    w.kv("capacity", static_cast<unsigned long long>(s.capacity));
    w.kv("pulse_cap_reached", s.cap_reached);
    if (s.safety_stop) w.kv("safety_stop", s.safety_stop);
    else w.kv_null("safety_stop");
    w.end_object();

    w.key("send_errors");
    write_errno_map(w, s.send_errors);
    w.key("receive_errors");
    write_errno_map(w, s.recv_errors);

    const double send_window_s = (s.send_end_ns > s.t0) ? static_cast<double>(s.send_end_ns - s.t0) / 1e9 : 0.0;
    const double recv_window_s = (s.last_recv_ns > s.t0) ? static_cast<double>(s.last_recv_ns - s.t0) / 1e9 : 0.0;
    w.key("throughput");
    w.begin_object();
    w.kv("target_average_rate", target_average_rate(cfg));
    if (send_window_s > 0) {
        w.kv("attempt_rate", static_cast<double>(attempted) / send_window_s);
        w.kv("send_rate", static_cast<double>(sent_ok) / send_window_s);
    } else {
        w.kv_null("attempt_rate");
        w.kv_null("send_rate");
    }
    if (recv_window_s > 0) w.kv("receive_rate", static_cast<double>(matched) / recv_window_s);
    else w.kv_null("receive_rate");
    if (sent_ok > 0) w.kv("delivery_ratio", static_cast<double>(matched) / static_cast<double>(sent_ok));
    else w.kv_null("delivery_ratio");
    w.end_object();

    w.key("latency_ns");
    write_latency(w, lat);

    w.key("deadline");
    w.begin_object();
    w.kv("threshold_ns", static_cast<unsigned long long>(deadline_ns));
    w.kv("violations", static_cast<unsigned long long>(violations));
    if (matched > 0) w.kv("violation_ratio", static_cast<double>(violations) / static_cast<double>(matched));
    else w.kv_null("violation_ratio");
    w.kv("unobserved_pulses_excluded", static_cast<unsigned long long>(not_observed));
    w.end_object();

    w.key("outstanding");
    w.begin_object();
    w.kv("peak_observed", static_cast<unsigned long long>(s.peak_outstanding_live.load()));
    w.kv("definition",
         "successful sends minus pulses recorded by the receiver, sampled by the sender after each successful "
         "MsgSendPulse(); an application-level observation, not kernel queue occupancy");
    w.end_object();

    w.key("pacing");
    w.begin_object();
    w.kv("mode", pacing_name(cfg.pacing));
    w.key("lateness_ns");
    write_latency(w, late_summary);
    w.kv("late_over_1ms", static_cast<unsigned long long>(late_count));
    w.end_object();

    w.key("histogram");
    w.begin_object();
    w.kv("unit", "ns");
    w.key("upper_bounds_ns");
    w.begin_array();
    for (uint64_t b : hist.upper_bounds_ns) {
        if (b == 0) w.null();
        else w.value(static_cast<unsigned long long>(b));
    }
    w.end_array();
    w.key("counts");
    w.begin_array();
    for (uint64_t c : hist.counts) w.value(static_cast<unsigned long long>(c));
    w.end_array();
    w.end_object();

    w.key("intervals");
    w.begin_array();
    if (attempted > 0) {
        for (size_t k = 0; k <= last_interval && k < iv.size(); ++k) {
            Interval& in = iv[k];
            LatencySummary il = summarize(in.latencies);
            w.begin_object();
            w.kv("index", static_cast<unsigned long long>(k));
            w.kv("start_offset_ns", static_cast<unsigned long long>(k * s.interval_ns));
            w.kv("attempted", static_cast<unsigned long long>(in.attempted));
            w.kv("sent_ok", static_cast<unsigned long long>(in.sent_ok));
            w.kv("send_failed", static_cast<unsigned long long>(in.send_failed));
            w.kv("eagain", static_cast<unsigned long long>(in.eagain));
            w.kv("received", static_cast<unsigned long long>(in.received));
            w.kv("deadline_violations", static_cast<unsigned long long>(in.deadline_violations));
            w.kv("peak_outstanding", static_cast<unsigned long long>(s.interval_peak_outstanding[k]));
            if (il.count > 0) {
                w.kv("latency_p50_ns", static_cast<unsigned long long>(il.p50));
                w.kv("latency_p99_ns", static_cast<unsigned long long>(il.p99));
                w.kv("latency_max_ns", static_cast<unsigned long long>(il.max));
            } else {
                w.kv_null("latency_p50_ns");
                w.kv_null("latency_p99_ns");
                w.kv_null("latency_max_ns");
            }
            w.end_object();
        }
    }
    w.end_array();

    w.key("samples");
    w.begin_object();
    uint64_t stride = 1;
    if (cfg.sample_limit > 0 && attempted > cfg.sample_limit) {
        stride = (attempted + cfg.sample_limit - 1) / cfg.sample_limit;
    }
    w.kv("stride", static_cast<unsigned long long>(stride));
    w.kv("fields", "seq,send_offset_ns,recv_offset_ns(-1 if not observed),send_errno");
    w.key("rows");
    w.begin_array();
    if (cfg.sample_limit > 0) {
        for (uint64_t i = 0; i < attempted; i += stride) {
            w.begin_array();
            w.value(static_cast<unsigned long long>(i));
            w.value(static_cast<unsigned long long>(s.send_ts[i] > s.t0 ? s.send_ts[i] - s.t0 : 0));
            if (s.recv_ts[i] != 0) w.value(static_cast<long long>(s.recv_ts[i] - s.t0));
            else w.value(-1);
            w.value(s.send_status[i]);
            w.end_array();
        }
    }
    w.end_array();
    w.end_object();

    w.key("threads");
    w.begin_object();
    w.kv("sender_priority_effective", s.sender_priority_effective);
    w.kv("receiver_priority_initial", s.receiver_priority_effective);
    w.kv("receiver_priority_note",
         cfg.fixed_priority
             ? "fixed priority channel: receiver does not inherit pulse priority"
             : "receiver priority may change on each receive (priority inheritance from pulse priority)");
    w.end_object();

    w.key("warnings");
    w.begin_array();
    for (const auto& m : warnings) w.value(m);
    w.end_array();

    w.key("measurement_notes");
    w.begin_array();
    w.value("Latency = receiver CLOCK_MONOTONIC timestamp after MsgReceivePulse() returns minus sender timestamp "
            "immediately before MsgSendPulse(); both taken on the QNX guest and correlated by sequence id.");
    w.value("Latency includes scheduling delay, time queued behind earlier pulses, and the receiver's processing "
            "delay for preceding pulses; it includes two clock_gettime() calls (see timing.clock_gettime_overhead_ns).");
    w.value("Each pulse carries a unique value (sequence id), so kernel pulse compression (identical priority, code "
            "and value) is not expected to merge pulses.");
    w.value("Outstanding is an application-level observation, not exact kernel queue occupancy.");
    w.value("Measurements reflect this guest environment (possibly virtualised); they do not establish real-time "
            "guarantees on physical hardware.");
    w.end_array();
    w.end_object();
    out += '\n';
    json_out.swap(out);

    delete[] s.send_ts;
    delete[] s.recv_ts;
    delete[] s.send_status;
    return status;
}

}  // namespace pb
