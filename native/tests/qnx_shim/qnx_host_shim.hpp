// TEST HARNESS ONLY - NOT QNX.
//
// A minimal in-process emulation of the handful of QNX kernel calls used by
// engine.cpp, so the real engine source can be compiled and run on the
// development host to check the *shape* of its JSON output against the
// backend schema (contract test). Timing numbers produced under this shim
// are meaningless and must never be presented as QNX measurements.
//
// Force-included (-include) before every other header.
#pragma once

#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <semaphore.h>
#include <signal.h>
#include <stdint.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <time.h>

#ifndef EOK
#define EOK 0
#endif
#ifndef ESRVRFAULT
#define ESRVRFAULT 312
#endif
#ifndef ENOTSUP
#define ENOTSUP 48
#endif
#ifndef EOVERFLOW
#define EOVERFLOW 79
#endif
#ifndef O_ANON
#define O_ANON 01000000
#endif
#ifndef S_IRWXU
#define S_IRWXU 0700
#endif
#ifndef SEM_ANON
#define SEM_ANON ((char*)"pulsebudget_shim_anon")
#endif

// Host emulation of anonymous named semaphores (winpthreads has none).
#include <stdlib.h>
static inline sem_t* shim_sem_open(const char*, int, int, unsigned value) {
    sem_t* s = static_cast<sem_t*>(malloc(sizeof(sem_t)));
    if (!s || sem_init(s, 0, value) != 0) {
        free(s);
        return SEM_FAILED;
    }
    return s;
}
static inline int shim_sem_close(sem_t* s) {
    sem_destroy(s);
    free(s);
    return 0;
}
#define sem_open shim_sem_open
#define sem_close shim_sem_close

#if defined(__MINGW32__)
#ifndef SIGHUP
#define SIGHUP 1
#endif
#ifndef SIG_BLOCK
#define SIG_BLOCK 0
#endif
#ifndef SIG_SETMASK
#define SIG_SETMASK 2
#endif
typedef _sigset_t sigset_t;
static inline int sigemptyset(sigset_t* s) { *s = 0; return 0; }
static inline int sigaddset(sigset_t* s, int n) { *s |= (1u << (n & 31)); return 0; }
#ifdef pthread_sigmask
#undef pthread_sigmask
#endif
static inline int pthread_sigmask(int, const sigset_t*, sigset_t*) { return 0; }
#endif
