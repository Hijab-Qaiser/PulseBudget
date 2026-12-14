# PulseBudget native engine - QNX SDP 8.0 cross-compilation (x86_64).
#
# Requires the QNX environment (QNX_HOST / QNX_TARGET on PATH), e.g. via
#   scripts\qnx-env.ps1  or  %QNX_BASE%\qnxsdp-env.bat
#
#   make                 build build/x86_64/pulsebudget_engine for QNX
#   make host-test       build and run portable unit tests with a host g++
#   make clean
#
# Keep paths relative: GNU make does not handle spaces in absolute paths.

QNX_VARIANT ?= gcc_ntox86_64_cxx
CXX         := q++
CXXFLAGS    := -V$(QNX_VARIANT) -std=gnu++17 -O2 -Wall -Wextra -Werror=return-type -Iinclude -D_QNX_SOURCE
LDFLAGS     := -V$(QNX_VARIANT)
LDLIBS      :=

# STATIC_CXX=1 (default) links libc++ statically so the binary does not need
# libc++.so.2 on the target (useful for minimal QNX images). libc stays
# dynamic as recommended by QNX.
STATIC_CXX  ?= 1
ifeq ($(STATIC_CXX),1)
LDLIBS      += -Wl,--as-needed -Wl,-Bstatic -lc++ -Wl,-Bdynamic
endif

BUILD_DIR   := build/x86_64
TARGET      := $(BUILD_DIR)/pulsebudget_engine

SRCS        := src/main.cpp src/engine.cpp src/config.cpp src/schedule.cpp src/stats.cpp src/json_writer.cpp
OBJS        := $(patsubst src/%.cpp,$(BUILD_DIR)/%.o,$(SRCS))
HEADERS     := $(wildcard include/pulsebudget/*.hpp)

.PHONY: all clean host-test contract-fixtures

all: $(TARGET)

$(BUILD_DIR):
	mkdir -p $(BUILD_DIR)

$(BUILD_DIR)/%.o: src/%.cpp $(HEADERS) | $(BUILD_DIR)
	$(CXX) $(CXXFLAGS) -c $< -o $@

$(TARGET): $(OBJS)
	$(CXX) $(LDFLAGS) -o $@ $(OBJS) $(LDLIBS)

# Portable unit tests (config parsing, schedule, statistics, JSON writer).
HOST_CXX    ?= g++
HOST_DIR    := build/host
HOST_SRCS   := tests/host_tests.cpp src/config.cpp src/schedule.cpp src/stats.cpp src/json_writer.cpp

host-test: $(HOST_SRCS) $(HEADERS)
	mkdir -p $(HOST_DIR)
	$(HOST_CXX) -std=gnu++17 -O1 -Wall -Wextra -Iinclude -o $(HOST_DIR)/host_tests $(HOST_SRCS)
	./$(HOST_DIR)/host_tests

# JSON contract fixtures: compiles the REAL engine.cpp against a host shim of
# the QNX calls (tests/qnx_shim, test harness only) and writes result
# documents used by the backend schema tests. Output is NOT QNX data.
FIXTURE_DIR := ../backend/tests/fixtures/contract
SHIM_SRCS   := tests/contract_driver.cpp tests/qnx_shim/shim.cpp src/engine.cpp src/config.cpp src/schedule.cpp \
               src/stats.cpp src/json_writer.cpp

contract-fixtures: $(SHIM_SRCS) $(HEADERS)
	mkdir -p $(HOST_DIR) $(FIXTURE_DIR)
	$(HOST_CXX) -std=gnu++17 -O1 -Wall -Wextra -include tests/qnx_shim/qnx_host_shim.hpp -Itests/qnx_shim \
		-Iinclude -o $(HOST_DIR)/contract_driver $(SHIM_SRCS) -lpthread
	./$(HOST_DIR)/contract_driver --run-id shim_constant --rate 2000 --duration-ms 500 --sample-limit 100 \
		--progress-ms 0 > $(FIXTURE_DIR)/shim_constant.json
	./$(HOST_DIR)/contract_driver --run-id shim_pool_overload --pattern burst --burst-size 100 --rate 5000 \
		--duration-ms 400 --pool-size 64 --receiver-delay-us 500 --progress-ms 0 > $(FIXTURE_DIR)/shim_pool_overload.json
	./$(HOST_DIR)/contract_driver --run-id shim_ramp --pattern ramp --ramp-start-rate 100 --rate 3000 \
		--duration-ms 300 --progress-ms 0 > $(FIXTURE_DIR)/shim_ramp.json

clean:
	rm -rf build
