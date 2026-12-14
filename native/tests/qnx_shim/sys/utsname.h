// TEST HARNESS ONLY - host stand-in for <sys/utsname.h>. Not QNX.
#pragma once
struct utsname {
    char sysname[64];
    char nodename[64];
    char release[64];
    char version[64];
    char machine[64];
};
int uname(struct utsname* u);
