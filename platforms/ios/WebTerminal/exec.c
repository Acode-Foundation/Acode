// Small freestanding Linux/arm64 client. Running as a normal foreground job keeps
// bash in charge of pipes, signals and terminal modes, including for background jobs.
typedef unsigned long word;
typedef unsigned int u32;
enum { getcwd_nr = 17, fcntl_nr = 25, ioctl_nr = 29, read_nr = 63, write_nr = 64, ppoll_nr = 73,
       exit_nr = 93, getpgid_nr = 155, socket_nr = 198, connect_nr = 203 };
#define ptr(p) ((word)(p))
static long call(long nr, word a, word b, word c) {
    register word x0 asm("x0") = a, x1 asm("x1") = b, x2 asm("x2") = c;
    register word x3 asm("x3") = 0, x4 asm("x4") = 0, x8 asm("x8") = nr;
    asm volatile("svc 0" : "+r"(x0) : "r"(x1), "r"(x2), "r"(x3), "r"(x4), "r"(x8) : "memory");
    return (long)x0;
}
static void finish(int code) {
    call(exit_nr, code, 0, 0);
    __builtin_unreachable();
}
static void fail(void) {
    static const char msg[] = "Web runtime disconnected. Open a new terminal or use ACODE_LINUX=1.\n";
    call(write_nr, 2, ptr(msg), sizeof(msg) - 1);
    finish(125);
}
struct pollfd { int fd; short events, ready; };
static void await(int fd, short events) {
    struct pollfd entry = {fd, events, 0};
    long ready = call(ppoll_nr, ptr(&entry), 1, 0);
    if (ready < 0 && ready != -4) fail();
}
static void transfer(long operation, int fd, void *bytes, word count) {
    while (count) {
        long n = call(operation, fd, ptr(bytes), count);
        if (n == -4) continue;
        if (n == -11) { await(fd, operation == read_nr ? 1 : 4); continue; }
        if (n <= 0) fail();
        bytes = (char *)bytes + n;
        count -= n;
    }
}
static void sendText(int fd, const char *s) {
    word n = 0;
    while (s[n]) n++;
    transfer(write_nr, fd, (void *)s, n);
}
static void number(int fd, u32 value) {
    if (value >= 10) number(fd, value / 10);
    char digit = '0' + value % 10;
    transfer(write_nr, fd, &digit, 1);
}
static char fields[256 * 1024];
static u32 used;
static void append(char *s) {
    do {
        if (used >= sizeof(fields)) fail();
        fields[used++] = *s;
    } while (*s++);
}

__asm__(".text\n.global _start\n_start:\nmov x0, sp\nb run");
void run(word *stack) {
    int argc = stack[0];
    char **argv = (char **)(stack + 1);
    if (argc < 4) fail();
    int port = 0;
    for (char *p = argv[1]; *p; p++) port = port * 10 + *p - '0';
    unsigned char addr[16] = {2, 0, port >> 8, port, 127, 0, 0, 1};
    int fd = call(socket_nr, 2, 1, 0);
    if (fd < 0 || call(connect_nr, fd, ptr(addr), sizeof(addr)) < 0) fail();
    long n = call(getcwd_nr, ptr(fields), 4096, 0);
    if (n < 1) fail();
    used = n;
    for (int i = 3; i < argc; i++) append(argv[i]);
    // Delimit arguments (which may be empty) by count, then send environment entries.
    for (char **p = argv + argc + 1; *p; p++) append(*p);
    sendText(fd, "POST /");
    sendText(fd, argv[2]);
    sendText(fd, "/exec HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Argc: ");
    number(fd, argc - 3);
    sendText(fd, "\r\nContent-Length: ");
    number(fd, used);
    sendText(fd, "\r\n\r\n");
    transfer(write_nr, fd, fields, used);
    u32 tail = 0;
    for (int i = 0; tail != 0x0d0a0d0a; i++) {
        unsigned char byte;
        transfer(read_nr, fd, &byte, 1);
        if (i > 4096 || (i == 9 && byte != '1')) fail();
        tail = (tail << 8) | byte;
    }
    // Responses are [stream byte, little-endian length, UTF-8]. Stream 3 holds exit status.
    // Input frames are length-prefixed, a zero length is EOF. Disconnect cancels the job.
    // Input waits in its own frame while the socket is full, so output keeps draining.
    // A blocking input write could otherwise stall output acknowledgements and the job.
    static struct { u32 length; char data[16384]; } frame;
    u32 queued = 0, sent = 0;
    if (call(fcntl_nr, fd, 4, 0x800) < 0) fail();
    struct pollfd poll[2] = {{fd, 1, 0}, {0, 1, 0}};
    struct { long sec, nsec; } recheck = {0, 200000000};
    int input = 1;
    while (1) {
        // A background reader on a tty would receive SIGTTIN even when it needs no input.
        // Job control can move this process at any time, so check again while waiting.
        int foreground, background = call(ioctl_nr, 0, 0x540f, ptr(&foreground)) == 0 &&
            foreground != call(getpgid_nr, 0, 0, 0);
        poll[0].events = sent < queued ? 1 | 4 : 1;
        poll[1].fd = input && !background && sent == queued ? 0 : -1;
        poll[0].ready = poll[1].ready = 0;
        long ready = call(ppoll_nr, ptr(poll), 2, input && background ? ptr(&recheck) : 0);
        if (ready == -4) continue;
        if (ready < 0) fail();
        if (poll[0].ready & ~4) {
            unsigned char stream;
            u32 length;
            transfer(read_nr, fd, &stream, 1);
            transfer(read_nr, fd, &length, 4);
            if (stream == 3) finish(length);
            if (stream != 1 && stream != 2) fail();
            while (length) {
                u32 count = length > sizeof(fields) ? sizeof(fields) : length;
                transfer(read_nr, fd, fields, count);
                transfer(write_nr, stream, fields, count);
                length -= count;
            }
        }
        if ((poll[0].ready & 4) && sent < queued) {
            long n = call(write_nr, fd, ptr(&frame) + sent, queued - sent);
            if (n > 0) sent += n;
            else if (n != -4 && n != -11) fail();
        }
        if (poll[1].ready && poll[1].fd == 0) {
            long count = call(read_nr, 0, ptr(frame.data), sizeof(frame.data));
            if (count == -4 || count == -11) continue;
            // A closed or unreadable stdin ends input; it must not cancel the job.
            if (count < 0) count = 0;
            frame.length = count;
            queued = 4 + count;
            sent = 0;
            if (!count) input = 0;
        }
    }
}
