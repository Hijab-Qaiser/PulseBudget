// TEST HARNESS ONLY - runs the real engine.cpp against the host QNX shim and
// writes the result JSON to stdout, for the backend schema contract test.
// The output is NOT a QNX measurement. engine.cpp always writes
// "data_source":"qnx_native_engine" (it only ever runs on QNX in production),
// so this driver relabels its output as host-shim test data before writing it;
// the backend's QNX executor rejects any document not labelled as a QNX run.
#include <atomic>
#include <cstdio>
#include <string>

#include "pulsebudget/config.hpp"
#include "pulsebudget/engine.hpp"

int main(int argc, char** argv) {
    pb::Config cfg;
    pb::ParseResult pr = pb::parse_args(argc, argv, cfg);
    if (!pr.ok) {
        std::fprintf(stderr, "%s\n", pr.error.c_str());
        return 2;
    }
    std::atomic<bool> stop{false};
    std::string json;
    pb::RunStatus st = pb::run_experiment(cfg, stop, json);
    const std::string from = "\"data_source\":\"qnx_native_engine\"";
    const std::string to = "\"data_source\":\"host_shim_test_fixture\","
                           "\"provenance\":\"HOST SHIM TEST FIXTURE - engine.cpp compiled against a host emulation of "
                           "the QNX calls; NOT a QNX measurement\"";
    const size_t at = json.find(from);
    if (at == std::string::npos) {
        std::fprintf(stderr, "contract_driver: data_source field not found; refusing to write an unlabelled fixture\n");
        return 4;
    }
    json.replace(at, from.size(), to);
    std::fwrite(json.data(), 1, json.size(), stdout);
    return st == pb::RunStatus::Error ? 3 : 0;
}
