// TEST HARNESS ONLY - in-process emulation of a single QNX channel so the
// real engine.cpp can run on the host for JSON contract testing. Behaviour is
// modelled on the documented semantics and on what was observed on real QNX
// 8.0 (priority-ordered queue; EAGAIN when resources are exhausted; a full
// private pool rejects the pulse with -1/EAGAIN, does not queue it, and posts
// the exhaustion event subject to rearm_threshold) but it is NOT QNX and its
// timings are meaningless.
#include <errno.h>
#include <semaphore.h>
#include <string.h>

#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <deque>
#include <mutex>

#include "sys/neutrino.h"
#include "sys/syspage.h"
#include "sys/utsname.h"

static syspage_entry g_syspage = {2};
syspage_entry* _syspage_ptr = &g_syspage;

int uname(struct utsname* u) {
    strcpy(u->sysname, "HOST-SHIM");
    strcpy(u->nodename, "contract-test");
    strcpy(u->release, "0");
    strcpy(u->version, "shim");
    strcpy(u->machine, "host");
    return 0;
}

namespace {
struct Item {
    int prio;
    int code;
    long value;
};
std::mutex g_mu;
std::condition_variable g_cv;
std::deque<Item> g_q;
bool g_open = false;
unsigned g_pool = 0;
unsigned g_rearm = 0;     // nto_channel_config::rearm_threshold
bool g_armed = false;     // whether the exhaustion event will fire on the next rejection
sem_t* g_pool_sem = nullptr;
const size_t kGlobalLimit = 200000;  // emulated global resource limit
thread_local bool t_has_timeout = false;
thread_local uint64_t t_timeout_ns = 0;
}  // namespace

int ChannelCreate(unsigned) {
    std::lock_guard<std::mutex> lk(g_mu);
    g_open = true;
    g_pool = 0;
    g_q.clear();
    return 1;
}

int ChannelCreatePulsePool(unsigned flags, struct nto_channel_config const* cfg) {
    if (!cfg || cfg->num_pulses == 0) {
        errno = EINVAL;
        return -1;
    }
    ChannelCreate(flags);
    std::lock_guard<std::mutex> lk(g_mu);
    g_pool = cfg->num_pulses;
    g_rearm = cfg->rearm_threshold;
    g_armed = true;
    g_pool_sem = (cfg->options & _NTO_CHO_CUSTOM_EVENT) ? static_cast<sem_t*>(cfg->event.sem) : nullptr;
    return 1;
}

int ChannelDestroy(int) {
    std::lock_guard<std::mutex> lk(g_mu);
    g_open = false;
    g_q.clear();
    g_cv.notify_all();
    return 0;
}

int ConnectAttach(uint32_t, int, int chid, unsigned, int) {
    if (chid != 1) {
        errno = ESRCH;
        return -1;
    }
    return 0x40000000;
}

int ConnectDetach(int) { return 0; }

int MsgSendPulse(int, int priority, int code, long value) {
    std::lock_guard<std::mutex> lk(g_mu);
    if (!g_open) {
        errno = EBADF;
        return -1;
    }
    if (priority < 1 || priority > 255) {
        errno = EINVAL;
        return -1;
    }
    if (g_pool > 0 && g_q.size() >= g_pool) {
        // Private pool exhausted. Observed on QNX 8.0 (QEMU guest): MsgSendPulse()
        // returns -1 with errno EAGAIN and the pulse is not queued; the first
        // rejection comes when pool_size pulses are outstanding. The custom event
        // follows the documented rearm_threshold rule: 0 fires once and never
        // rearms; 1..num_pulses fires, then rearms once utilisation drops below
        // the threshold (see MsgReceivePulse); > num_pulses stays armed, so every
        // rejection posts (observed: semaphore value == EAGAIN count). Without
        // _NTO_CHO_CUSTOM_EVENT real QNX would SIGKILL the owner; the engine
        // never runs that way, so the shim does not model it.
        if (g_pool_sem && g_armed) {
            sem_post(g_pool_sem);
            if (g_rearm <= g_pool) g_armed = false;
        }
        errno = EAGAIN;
        return -1;
    }
    if (g_pool == 0 && g_q.size() >= kGlobalLimit) {
        errno = EAGAIN;
        return -1;
    }
    // Priority order, FIFO within a priority.
    auto it = g_q.end();
    while (it != g_q.begin() && (it - 1)->prio < priority) --it;
    g_q.insert(it, Item{priority, code, value});
    g_cv.notify_one();
    return 0;
}

int TimerTimeout(int, uint32_t flags, const struct sigevent*, const uint64_t* ntime, uint64_t*) {
    t_has_timeout = (flags & _NTO_TIMEOUT_RECEIVE) && ntime;
    t_timeout_ns = ntime ? *ntime : 0;
    return 0;
}

int MsgReceivePulse(int chid, void* buf, size_t bytes, struct _msg_info*) {
    if (bytes < sizeof(struct _pulse)) {
        errno = EFAULT;
        return -1;
    }
    std::unique_lock<std::mutex> lk(g_mu);
    if (chid != 1 || !g_open) {
        errno = ESRCH;
        return -1;
    }
    bool has_to = t_has_timeout;
    t_has_timeout = false;
    auto pred = [] { return !g_q.empty() || !g_open; };
    if (has_to) {
        if (!g_cv.wait_for(lk, std::chrono::nanoseconds(t_timeout_ns), pred)) {
            errno = ETIMEDOUT;
            return -1;
        }
    } else {
        g_cv.wait(lk, pred);
    }
    if (!g_open) {
        errno = ESRCH;
        return -1;
    }
    Item it = g_q.front();
    g_q.pop_front();
    if (g_pool > 0 && !g_armed && g_rearm >= 1 && g_rearm <= g_pool && g_q.size() < g_rearm) g_armed = true;
    struct _pulse* p = static_cast<struct _pulse*>(buf);
    memset(p, 0, sizeof *p);
    p->code = static_cast<int8_t>(it.code);
    p->value.sival_long = it.value;
    return 0;
}

int ClockPeriod(int, const struct _clockperiod*, struct _clockperiod* old, int) {
    if (old) {
        old->nsec = 1000000;
        old->fract = 0;
    }
    return 0;
}
