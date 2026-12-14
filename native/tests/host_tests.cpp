// PulseBudget - portable unit tests for the native engine's platform-neutral
// components. These run on the development host; they do NOT exercise QNX
// kernel calls (that requires running the engine on a QNX target).
#include <cmath>
#include <cstdio>
#include <string>
#include <vector>

#include "pulsebudget/config.hpp"
#include "pulsebudget/json_writer.hpp"
#include "pulsebudget/schedule.hpp"
#include "pulsebudget/stats.hpp"

static int g_failures = 0;
static int g_checks = 0;

#define CHECK(cond)                                                          \
    do {                                                                     \
        ++g_checks;                                                          \
        if (!(cond)) {                                                       \
            ++g_failures;                                                    \
            std::printf("FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond);      \
        }                                                                    \
    } while (0)

static pb::ParseResult parse(std::vector<std::string> args, pb::Config& cfg) {
    std::vector<char*> argv;
    static std::string prog = "pulsebudget_engine";
    argv.push_back(&prog[0]);
    for (auto& a : args) argv.push_back(&a[0]);
    return pb::parse_args(static_cast<int>(argv.size()), argv.data(), cfg);
}

static void test_config() {
    {
        pb::Config c;
        auto r = parse({"--run-id", "abc_123", "--rate=5000", "--duration-ms", "1000", "--pattern", "burst",
                        "--burst-size", "20", "--priority", "21", "--pool-size", "256", "--fixed-priority"},
                       c);
        CHECK(r.ok);
        CHECK(c.run_id == "abc_123");
        CHECK(c.rate == 5000.0);
        CHECK(c.pattern == pb::Pattern::Burst);
        CHECK(c.burst_size == 20);
        CHECK(c.pulse_priority == 21);
        CHECK(c.pool_size == 256);
        CHECK(c.fixed_priority);
    }
    {
        pb::Config c;
        CHECK(!parse({"--rate", "0"}, c).ok);
        CHECK(!parse({"--rate", "200001"}, c).ok);
        CHECK(!parse({"--rate", "-5"}, c).ok);
        CHECK(!parse({"--rate", "1e3"}, c).ok);
        CHECK(!parse({"--priority", "256"}, c).ok);
        CHECK(!parse({"--priority", "0"}, c).ok);
        CHECK(!parse({"--duration-ms", "99"}, c).ok);
        CHECK(!parse({"--pattern", "sawtooth"}, c).ok);
        CHECK(!parse({"--run-id", "bad;id"}, c).ok);
        CHECK(!parse({"--run-id", "$(reboot)"}, c).ok);
        CHECK(!parse({"--pid-file", "relative/path"}, c).ok);
        CHECK(!parse({"--pid-file", "/tmp/../etc/passwd"}, c).ok);
        CHECK(!parse({"--pid-file", "/tmp/a b"}, c).ok);
        CHECK(!parse({"--output", "/tmp/x;rm"}, c).ok);
        CHECK(!parse({"--unknown", "1"}, c).ok);
        CHECK(!parse({"--rate"}, c).ok);
        CHECK(!parse({"--pool-rearm", "5"}, c).ok);  // requires pool
        CHECK(!parse({"--progress-ms", "50"}, c).ok);
        CHECK(!parse({"--max-pulses", "18446744073709551616"}, c).ok);  // overflow
    }
    {
        pb::Config c;
        CHECK(parse({"--pid-file", "/tmp/pulsebudget/run.pid", "--progress-ms", "0"}, c).ok);
        CHECK(c.pid_file == "/tmp/pulsebudget/run.pid");
        CHECK(c.progress_ms == 0);
    }
    {
        pb::Config c;
        auto r = parse({"--version"}, c);
        CHECK(r.ok && r.exit_now && c.print_version);
    }
    {
        // rate x duration < 1 pulse is rejected
        pb::Config c;
        CHECK(!parse({"--rate", "1", "--duration-ms", "500"}, c).ok);
    }
}

static void test_schedule() {
    {
        pb::Config c;
        c.rate = 1000;
        c.duration_ms = 1000;
        pb::Schedule s(c);
        uint64_t t = 0;
        CHECK(s.target_ns(0, t) && t == 0);
        CHECK(s.target_ns(1, t) && t == 1000000);
        CHECK(s.target_ns(999, t) && t == 999000000);
        CHECK(!s.target_ns(1000, t));
        CHECK(s.expected_upper_bound() >= 1000);
    }
    {
        pb::Config c;
        c.pattern = pb::Pattern::Burst;
        c.rate = 1000;
        c.burst_size = 10;
        c.duration_ms = 1000;
        pb::Schedule s(c);
        uint64_t a = 0, b = 0;
        CHECK(s.target_ns(0, a) && s.target_ns(9, b) && a == b && a == 0);
        CHECK(s.target_ns(10, a) && a == 10000000);  // 10 pulses / 1000 pps = 10 ms
        uint64_t n = 0, t = 0;
        while (s.target_ns(n, t)) ++n;
        CHECK(n == 1000);
        CHECK(s.expected_upper_bound() >= n);
    }
    {
        pb::Config c;
        c.pattern = pb::Pattern::Ramp;
        c.ramp_start_rate = 100;
        c.rate = 1900;
        c.duration_ms = 1000;
        pb::Schedule s(c);
        uint64_t n = 0, t = 0, prev = 0;
        bool monotonic = true;
        while (s.target_ns(n, t)) {
            if (n > 0 && t < prev) monotonic = false;
            prev = t;
            ++n;
        }
        CHECK(monotonic);
        // Integral of the ramp = (100 + 1900) / 2 * 1 s = 1000 pulses.
        CHECK(n >= 995 && n <= 1001);
        CHECK(s.expected_upper_bound() >= n);
        // Gaps shrink as the rate rises.
        uint64_t t1 = 0, t2 = 0, t3 = 0, t4 = 0;
        s.target_ns(1, t1);
        s.target_ns(2, t2);
        s.target_ns(900, t3);
        s.target_ns(901, t4);
        CHECK((t2 - t1) > (t4 - t3));
    }
    {
        // Decreasing ramp.
        pb::Config c;
        c.pattern = pb::Pattern::Ramp;
        c.ramp_start_rate = 2000;
        c.rate = 100;
        c.duration_ms = 1000;
        pb::Schedule s(c);
        uint64_t n = 0, t = 0;
        while (s.target_ns(n, t)) ++n;
        CHECK(n >= 1040 && n <= 1052);  // (2000 + 100) / 2 = 1050
    }
}

static void test_stats() {
    std::vector<uint64_t> empty;
    auto se = pb::summarize(empty);
    CHECK(se.count == 0);

    std::vector<uint64_t> v;
    for (uint64_t i = 1; i <= 100; ++i) v.push_back(101 - i);  // unsorted 100..1
    auto s = pb::summarize(v);
    CHECK(s.count == 100);
    CHECK(s.min == 1 && s.max == 100);
    CHECK(std::fabs(s.mean - 50.5) < 1e-9);
    CHECK(s.p50 == 50);
    CHECK(s.p95 == 95);
    CHECK(s.p99 == 99);
    CHECK(s.p999 == 100);
    CHECK(std::fabs(s.stddev - 28.8660700477) < 1e-6);

    std::vector<uint64_t> one{42};
    auto s1 = pb::summarize(one);
    CHECK(s1.p50 == 42 && s1.p99 == 42 && s1.stddev == 0.0);

    std::vector<uint64_t> h{0, 499, 500, 999, 1000, 5000000000ull};
    auto hist = pb::log2_histogram(h);
    CHECK(hist.counts[0] == 2);  // < 500 ns
    CHECK(hist.counts[1] == 2);  // [500, 1000)
    CHECK(hist.counts[2] == 1);  // [1000, 2000)
    CHECK(hist.counts.back() == 1);  // overflow
    uint64_t total = 0;
    for (auto c : hist.counts) total += c;
    CHECK(total == h.size());
}

static void test_json() {
    std::string out;
    pb::JsonWriter w(out);
    w.begin_object();
    w.kv("a", 1);
    w.kv("s", std::string("q\"\\\n\x01"));
    w.key("arr");
    w.begin_array();
    w.value(1.5);
    w.value(std::nan(""));
    w.value(true);
    w.begin_object();
    w.end_object();
    w.end_array();
    w.kv_null("n");
    w.kv("u", static_cast<unsigned long long>(18446744073709551615ull));
    w.end_object();
    CHECK(out == "{\"a\":1,\"s\":\"q\\\"\\\\\\n\\u0001\",\"arr\":[1.5,null,true,{}],\"n\":null,"
                 "\"u\":18446744073709551615}");
}

int main() {
    test_config();
    test_schedule();
    test_stats();
    test_json();
    std::printf("%d checks, %d failures\n", g_checks, g_failures);
    return g_failures == 0 ? 0 : 1;
}
