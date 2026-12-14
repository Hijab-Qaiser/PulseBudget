// PulseBudget native engine - entry point.
//
// stdout: the final result JSON document (unless --output is given).
// stderr: JSON-lines events ({"type":"started"|"progress"|"finished"|"error"}).
//
// Exit codes: 0 completed, 2 invalid arguments, 3 setup/runtime error
// (a result document with status "error" is still emitted), 4 cancelled,
// 5 output failure.
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <unistd.h>

#include <atomic>
#include <cstdio>
#include <cstring>
#include <string>

#include "pulsebudget/config.hpp"
#include "pulsebudget/engine.hpp"
#include "pulsebudget/json_writer.hpp"

namespace {

std::atomic<bool> g_stop{false};
static_assert(std::atomic<bool>::is_always_lock_free, "stop flag must be lock-free for signal handlers");

extern "C" void on_signal(int) { g_stop.store(true); }

void install_signal_handlers() {
    struct sigaction sa;
    std::memset(&sa, 0, sizeof sa);
    sa.sa_handler = on_signal;
    sigemptyset(&sa.sa_mask);
    sigaction(SIGTERM, &sa, nullptr);
    sigaction(SIGINT, &sa, nullptr);
    sigaction(SIGHUP, &sa, nullptr);
    signal(SIGPIPE, SIG_IGN);
}

bool write_all(int fd, const std::string& data) {
    size_t off = 0;
    while (off < data.size()) {
        ssize_t n = write(fd, data.data() + off, data.size() - off);
        if (n < 0) {
            if (errno == EINTR) continue;
            return false;
        }
        off += static_cast<size_t>(n);
    }
    return true;
}

// Atomic file write: temp file in the same directory, fsync, rename.
bool write_file_atomic(const std::string& path, const std::string& data) {
    std::string tmp = path + ".tmp";
    int fd = open(tmp.c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0644);
    if (fd < 0) return false;
    bool ok = write_all(fd, data) && fsync(fd) == 0;
    ok = (close(fd) == 0) && ok;
    if (!ok || rename(tmp.c_str(), path.c_str()) != 0) {
        unlink(tmp.c_str());
        return false;
    }
    return true;
}

void emit_event(const char* type, const std::string& run_id, const std::string& extra_json_fields) {
    std::fprintf(stderr, "{\"type\":\"%s\",\"run_id\":\"%s\"%s%s}\n", type,
                 pb::JsonWriter::escape(run_id).c_str(), extra_json_fields.empty() ? "" : ",",
                 extra_json_fields.c_str());
    std::fflush(stderr);
}

}  // namespace

int main(int argc, char** argv) {
    pb::Config cfg;
    pb::ParseResult pr = pb::parse_args(argc, argv, cfg);
    if (!pr.ok) {
        emit_event("error", cfg.run_id,
                   "\"stage\":\"arguments\",\"message\":\"" + pb::JsonWriter::escape(pr.error) + "\"");
        std::fprintf(stderr, "%s", pb::usage().c_str());
        return 2;
    }
    if (pr.exit_now) {
        if (cfg.print_version) {
            std::printf("{\"engine\":\"pulsebudget_engine\",\"engine_version\":\"%s\",\"schema\":\"%s\","
                        "\"schema_version\":%d}\n",
                        pb::kEngineVersion, pb::kResultSchema, pb::kResultSchemaVersion);
        } else {
            std::printf("%s", pb::usage().c_str());
        }
        return 0;
    }
    if (cfg.print_env_only) {
        std::printf("%s\n", pb::environment_json().c_str());
        return 0;
    }

    install_signal_handlers();

    if (!cfg.pid_file.empty()) {
        if (!write_file_atomic(cfg.pid_file, std::to_string(getpid()) + "\n")) {
            emit_event("error", cfg.run_id,
                       "\"stage\":\"pid_file\",\"message\":\"" +
                           pb::JsonWriter::escape(std::string("cannot write pid file: ") + std::strerror(errno)) +
                           "\"");
            return 3;
        }
    }
    emit_event("started", cfg.run_id,
               "\"pid\":" + std::to_string(getpid()) + ",\"engine_version\":\"" + pb::kEngineVersion + "\"");

    std::string json;
    pb::RunStatus st = pb::run_experiment(cfg, g_stop, json);

    int rc = 0;
    if (!cfg.output_path.empty()) {
        if (!write_file_atomic(cfg.output_path, json)) rc = 5;
    } else if (!write_all(STDOUT_FILENO, json)) {
        rc = 5;
    }
    if (!cfg.pid_file.empty()) unlink(cfg.pid_file.c_str());

    const char* status = st == pb::RunStatus::Completed ? "completed"
                         : st == pb::RunStatus::Cancelled ? "cancelled" : "error";
    emit_event("finished", cfg.run_id, std::string("\"status\":\"") + status + "\"");
    if (rc != 0) return rc;
    if (st == pb::RunStatus::Error) return 3;
    if (st == pb::RunStatus::Cancelled) return 4;
    return 0;
}
