// TEST HARNESS ONLY - host stand-in for <sys/syspage.h>. Not QNX.
#pragma once
#include <stdint.h>
struct syspage_entry {
    uint16_t num_cpu;
};
extern struct syspage_entry* _syspage_ptr;
