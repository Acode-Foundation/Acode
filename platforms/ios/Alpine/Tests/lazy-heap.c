// Run inside Acode's ARM64 Alpine guest with cc -O2 -fno-builtin -pthread lazy-heap.c && ./a.out
#define _GNU_SOURCE
#include <assert.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <time.h>
#include <sys/mman.h>

enum { page = 4096, span = 16 << 20, arena = 256 << 20 };

static void *fill(void *base) {
    unsigned char *p = base;
    struct timespec ts;
    assert(clock_gettime(CLOCK_THREAD_CPUTIME_ID, &ts) == 0);
    assert(clock_getres(CLOCK_THREAD_CPUTIME_ID, &ts) == 0);
    p[span] = 1;
    memset(p, 0, span);
    assert(p[span] == 1);
    // Dirty the end of each guest page so skipping a cache line is observable.
    for (size_t i = 0; i < span; i += page)
        p[i + page - 1] = 1;
    memset(p, 0, span);
    for (size_t i = 0; i < span; i += page)
        assert(p[i + page - 1] == 0);
    return NULL;
}

int main(void) {
    int flags = MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE;
    int rw = PROT_READ | PROT_WRITE;
    unsigned char *p = mmap((void *)1, arena, rw, flags, -1, 0);
    assert(p != MAP_FAILED && (uintptr_t)p % page == 0);
    p[0] = 42;
    p[page] = 7;
    assert(mprotect(p, page, PROT_NONE) == 0);
    assert(mprotect(p, page, PROT_READ) == 0);
    p[page] *= 6;
    assert(p[0] == p[page]);
    pthread_t thread;
    assert(pthread_create(&thread, NULL, fill, p + span) == 0);
    fill(p + 3 * span);
    assert(pthread_join(thread, NULL) == 0);
    assert(p[0] == 42 && p[page] == 42);
    assert(munmap(p, arena) == 0);
    puts("HEAP_PASS");
}
