// PulseBudget native engine - QNX pulse experiment runner.
//
// QNX-only: uses ChannelCreate()/ChannelCreatePulsePool(), ConnectAttach(),
// MsgSendPulse(), MsgReceivePulse(), TimerTimeout(), ConnectDetach() and
// ChannelDestroy() from <sys/neutrino.h>.
#pragma once

#include <atomic>
#include <string>

#include "pulsebudget/config.hpp"

namespace pb {

enum class RunStatus { Completed, Cancelled, Error };

// Runs one bounded experiment and serialises the full result document
// (schema pulsebudget.engine.result v1) into json_out. stop_flag may be set
// asynchronously (e.g. from a signal handler) to request cancellation.
RunStatus run_experiment(const Config& cfg, std::atomic<bool>& stop_flag, std::string& json_out);

// Environment description document (used by --print-env).
std::string environment_json();

// Symbolic name for an errno value ("EAGAIN", ...), or "E<number>".
std::string errno_name(int e);

}  // namespace pb
