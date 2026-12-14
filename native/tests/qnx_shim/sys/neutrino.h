// TEST HARNESS ONLY - minimal host emulation of <sys/neutrino.h> pieces used
// by engine.cpp. See qnx_host_shim.hpp. Not QNX.
#pragma once

#include <stdint.h>
#include <time.h>

#define _PULSE_CODE_MINAVAIL 0
#define _NTO_CHF_FIXED_PRIORITY 0x0001u
#define _NTO_CHF_PRIVATE 0x1000u
#define _NTO_CHO_CUSTOM_EVENT 0x00000001u
#define _NTO_SIDE_CHANNEL 0x40000000U
#define _NTO_COF_CLOEXEC 0x0001U
#define _NTO_TIMEOUT_RECEIVE (1u << 3)
#define SIGEV_SEM 9

union shim_sigval {
    int sival_int;
    void* sival_ptr;
    long sival_long;
    unsigned long sival_ulong;
};

struct shim_sigevent {
    int sigev_notify;
    void* sem;
};

struct _pulse {
    uint16_t type;
    uint16_t subtype;
    int8_t code;
    uint8_t zero[3];
    union shim_sigval value;
    int32_t scoid;
};

struct nto_channel_config {
    struct shim_sigevent event;
    unsigned num_pulses;
    unsigned rearm_threshold;
    unsigned options;
    unsigned reserved[3];
};

#define SIGEV_SEM_INIT(e, s) ((e)->sigev_notify = SIGEV_SEM, (e)->sem = (void*)(s))

struct _clockperiod {
    uint32_t nsec;
    int32_t fract;
};
struct _msg_info;
struct sigevent;

int ChannelCreate(unsigned flags);
int ChannelCreatePulsePool(unsigned flags, struct nto_channel_config const* config);
int ChannelDestroy(int chid);
int ConnectAttach(uint32_t nd, int pid, int chid, unsigned index, int flags);
int ConnectDetach(int coid);
int MsgSendPulse(int coid, int priority, int code, long value);
int MsgReceivePulse(int chid, void* pulse, size_t bytes, struct _msg_info* info);
int TimerTimeout(int id, uint32_t flags, const struct sigevent* notify, const uint64_t* ntime, uint64_t* otime);
int ClockPeriod(int id, const struct _clockperiod* _new, struct _clockperiod* old, int reserved);
