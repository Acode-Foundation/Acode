# Acode iOS Alpine runtime

The existing Acode xterm UI connects to the same AXS HTTP/WebSocket API used on
Android. ARM64 Linux programs run inside ios-linuxkit's interpreter; they are not
launched as unsigned iOS executables.

On iOS that API is served by the app, not by AXS inside the guest. Only the
shells are emulated:

```
xterm.js ──ws/http──▶ TerminalServer (Swift, 127.0.0.1:8767)
                         └─ TerminalSession ──▶ Bridge/AlpineTerminal.c ──▶ /dev/pts/N ──▶ bash
```

`AlpineTerminal.c` registers a tty driver whose output goes straight to Swift
and whose input, resize and hangup go straight to the guest tty. Terminal I/O
therefore never uses emulated sockets, epoll or threads, and the guest pty still
provides job control, termios and `SIGWINCH`. `init-alpine.sh --prepare` runs
once per boot. Each terminal starts `bash --rcfile /acode-assets/initrc -i`.
This sources the existing `/initrc` and replaces the stock Bash prompt in
memory to avoid starting two subshells each time the prompt is drawn.
It also loads [session-local Node and npm wrappers](../WebTerminal/README.md)
when WebKit is ready. The installed root filesystem and home directory stay
in place across app updates. The Node limits below apply to Linux commands.
The Swift session sends the first output after an idle period immediately
and batches bursts for up to 8 ms, flushing earlier at 8 KiB.
The AXS binary stays in the guest as `axs` for users and plugins.
While Acode is in the background the server answers new requests with 503,
because other apps can reach its port. Open terminals stay connected.

The native Executor services use guest processes and pipes. Apple
Network.framework supplies the raw process WebSocket transport for
`Executor.spawnStream`.

## Sources

| Component | Pinned source |
| --- | --- |
| Kernel, ARM64 interpreter, fakefs | [rcarmo/ios-linuxkit](https://github.com/rcarmo/ios-linuxkit/tree/61719f8177499f789fc2f7f421ea919ac7780608), `61719f8177499f789fc2f7f421ea919ac7780608` |
| libarchive | `deps/libarchive` and `deps/config.h` from that same revision; BSD notices retained |
| AXS | [bajrangCoder/acodex_server v0.2.17](https://github.com/bajrangCoder/acodex_server/releases/tag/v0.2.17), asset `axs-musl-android-arm64` |
| Alpine rootfs | The existing Android ARM64 Alpine 3.21.0 asset, copied at build time |
| Shell setup | The existing Android `init-alpine.sh`, with `ALPINE_ROOT=/` on iOS |

AXS SHA-256: `2f2f07e388fd5701eec4d008e67f2a9a2c05564dbd09a3fea96c9dc1cee42765`.
Its upstream Rust source revision is `2fb966607893e3b8f0e243d71c83a505c06951b3`.
To replace it, build the pinned source with `cross build --release --locked
--target aarch64-unknown-linux-musl`, or verify the published asset's checksum.

The vendored runtime includes its GPL attribution and iOS distribution exception.
`GPL-3.0.txt` contains the license text. Distributions linking this runtime must
provide corresponding source under the applicable GPL terms; existing notices
for Acode and other dependencies still apply.

## Build

On an Apple Silicon Mac, install `brew install meson ninja llvm lld`, then use the
normal Acode iOS commands or build in Xcode. The **Build Alpine** phase compiles
the static runtime and Linux VDSO, then copies the existing rootfs and startup
script into the app. No Meson build products or developer paths are committed.
`ACODE_BUILD_TOOLS` and `ACODE_LLD_BIN` can point to alternative tool directories.
ARM64 devices and ARM64 simulators are supported.

Both shared Xcode schemes load `Alpine/lldbinit` for Run and Test. It passes
`SIGUSR1` to the runtime without stopping the debugger; Alpine uses this signal
to wake guest threads. With LLDB's default handling, Xcode pauses the entire app
during installation, and returning to the paused app can show a black screen.
For an already-paused session, run `process handle -p true -s false -n false
SIGUSR1` in Xcode's debug console, then `continue`.

## Local adaptations

- `platform/darwin.c` imports Dispatch for `dispatch_once`.
- `meson.build` builds the selected upstream libarchive sources and Acode bridge;
  command-line utilities and upstream e2e tests are excluded from cross builds.
- `fs/fake.c` releases its host root descriptor and bind table when unmounted.
- `fs/real.c` translates Darwin directory-unlink `EPERM` to Linux `EISDIR`,
  allowing Bun to remove directory locks.
- `/proc/stat` includes all ten CPU counters and `/proc/<pid>/stat` reports
  immutable process start ticks for process inspection and daemon identity checks.
- Read-only `NETLINK_ROUTE` link/address dumps translate host interfaces for
  musl `getifaddrs`, Node's `os.networkInterfaces()` and Vite's `--host` startup.
  Routing changes, multicast subscriptions and `sendmsg` requests are unsupported.
- `kernel/group.c` handles the last terminal session member exiting after its
  session leader has been reaped.
- Synchronous memory and illegal-instruction faults restore default handling if
  their signals are blocked or ignored, preventing infinite fault retries.
- ARM64 halfword lane loads and stores decode the lane index correctly, including
  post-indexed addressing. This fixes Bun's hybrid TLS key exchange failures.
- The code-cache page table has 65,536 buckets to reduce unrelated code
  invalidation during Bun's JIT writes, using 2 MiB per guest address space.
- Block-cache hashing removes ARM64 instruction-alignment bits so all existing
  buckets are used, without increasing cache allocation.
- A read miss in the address translation cache preserves pending writes.
  Instruction fetches no longer mark freshly translated code for invalidation.
- `kernel/exit.c` clears the exiting leader's thread-local pointer before its
  parent can reap it, preventing pthread cleanup from accessing a freed task.
- `Bridge/AlpineFaults.c` reuses upstream ARM64 fault recovery and delegates faults
  outside the guest to the app's previous signal handlers.
- `Bridge/AlpineRuntime.c` owns guest init, stdio, process cleanup and mounts.
  SIGUSR1 is unblocked only while creating guest threads, then the host worker's
  signal mask is restored.
- `Bridge/AlpineTerminal.c` connects guest pseudo-terminals to Swift through
  `pty_open_fake`, as iSH does for its terminal view.
- `alpine_suspend`/`alpine_resume` run upstream `sockrestart` when
  `runner/lib/terminal/BackgroundSession.swift` pauses the guest in the background
  and when the app returns, so guest servers keep their listening sockets.
- `alpine_terminal_busy` reports whether a terminal has a running job, or a shell
  that is not waiting for input. `fs/poll.c` marks tasks that poll a terminal. An
  idle shell never keeps the app running in the background.
- `alpine_terminal_serving` finds network servers that left their terminal's
  session, such as daemons. `struct tgroup` carries a `from_terminal` flag across
  forks and `fs/sockrestart.c` records it for each listening socket, so language
  servers and plugin processes are not counted.

The guest root lives at `Library/Alpine`, outside every host bind mount. `/public`,
`/home` and `/root` share Acode's Terminal Public directory. `/acode` maps app data,
and authorized Files roots are also mapped at their native paths for language
servers. Linux filesystem metadata is owned by fakefs; do not edit its `data/`
directory with FileManager. The `alpine://localhost/` filesystem provider performs
guest file operations through the existing Executor API.

## Compatibility limits

This is Linux userspace emulation, not Android proot. APK packages run as ARM64
Linux programs, but support still depends on the emulator's instructions and
syscalls. Node keeps JavaScript interpreted, V8 background work disabled and a
512 MiB old-space limit. The settings in `kernel/node_flags.c` disable the
JavaScript compilers individually instead of using `--jitless`, which also
disables WebAssembly and breaks Vite's Node/Undici dependency chain. WebAssembly
uses V8's Liftoff baseline compiler without tier-up; its generated ARM64 code is
interpreted inside the guest, not executed natively by iOS. Packages requiring
unsupported instructions or syscalls may still fail.
Node rejects V8 flags its engine does not know, so the runtime reads the V8
version embedded in each `node` binary (from its ELF `.rodata` section) once per
app launch and passes only the flags that version accepts. Node 16 to 24,
including versions installed outside `apk`, were verified to start without extra
configuration. When the version cannot be read, only flags accepted by Node 14
and later are passed, which leaves the Sparkplug and Maglev compilers at their
defaults. Interpreted JavaScript makes
`npm install` and Node startup noticeably slower than on Android.
On iOS, shell preparation supplies npm global defaults in `/acode/npmrc`:
`loglevel=info` and `foreground-scripts=true`. Ordinary installs display
fetch/build activity while retaining npm's default automatic security audit.
Foreground scripts improve visibility, not installation speed. Existing global
settings are migrated once, when `/acode/npmrc` is absent, from `/etc/npmrc`
(or `/usr/etc/npmrc` if the former is absent). Later package installs do not
re-import global settings. User/project npmrc files and command-line options
override these defaults. Preparation also applies them to existing installations
without replacing user choices; configuration failures warn and leave terminal
setup running. This block in the shared setup script is iOS-only.

Local terminal HTTP(S) links open inside Acode so switching to an external browser
does not suspend the guest server. Each terminal preview uses a separate ephemeral
website data store: cookies and logins last for that window only. SSH sessions and
non-local links retain the external-browser confirmation. Preview presentation
failures are reported without automatically switching apps.

Bun (including compiled CLIs such as OpenCode) keeps baseline JIT for FFI, while
optimizing/concurrent JIT and concurrent garbage collection are disabled through
`BUN_JSC_` guest settings. iOS shell setup installs
`procps-ng` because daemon-based CLIs require process inspection options missing
from BusyBox `ps`. GNU `tar` and `gzip` replace BusyBox archive extraction to
reduce the CPU cost of unpacking large CLI binaries. The upstream optional
WebAssembly polyfills are not bundled. PRoot debug mode has no effect on iOS.

A running command continues in the background while the **Keep running in
background** setting is on. iOS 26 and later grant a `BGContinuedProcessingTask`,
shown as a Live Activity with a Stop button and capped by Acode at one hour. It is
requested two seconds into a command, while Acode is still open. Earlier
versions, and any refused request, get only the short UIKit grace period. The guest
is then paused until the app returns. iOS may end either early or terminate the app.

Plugins ask for background time through `acode.require("background")`, implemented
in `src/lib/background.ts` for both platforms. The terminal is one of its sources.
`PageAwake` keeps the WebKit processes that do the work from being suspended.
Acode's own code listens for `appbackground` and `appforeground`, which always fire.
`pause` and `resume` are held back while the background is in use.
Physical-device performance, memory pressure and background behavior need their
own validation. iOS backups preserve Linux metadata and exclude host mounts;
Android proot backup archives have a different layout.

`AlpineNodeTests` exercises WebAssembly, `MessageChannel`, worker threads,
loopback fetch and network interfaces, plus Vite 8.3.8 with React 19.2.4 and React
plugin 6.0.0 through `npm run dev` on a fixed free port and `npm run build`. It
needs the npm registry. Hosted CI skips it with the other Alpine suites because
guest-process exits have been observed on hosted runners. To opt in, manually
run the **Native Tests** workflow with `alpine_node_tests` enabled. Before release,
run `runnerTests/AlpineNodeTests` on a simulator and check a physical device. The
native `alpineNative.test.js` checks, run by the unit tests on macOS and Linux,
validate Linux interface-message encoding, V8 flag selection, and the Node
scanner's file guards, cache invalidation and I/O failure recovery with memory
sanitizers when the sanitizer runtime is available.

Large private no-reserve heaps fault in adjacent 4 KiB guest pages up to one
host page at a time. The guest still checks permissions separately for each
page. To exercise this with concurrent heap writes in Alpine, install `gcc`
and `musl-dev` on a disposable guest and run
`cc -O2 -fno-builtin -pthread lazy-heap.c && ./a.out` from `Alpine/Tests`.
The probe also checks the thread CPU clock used by Dart. The official Linux
Dart SDK requires glibc. Alpine's gcompat alone failed to load SDK 3.14.3.

### Measuring terminal performance

On a disposable simulator, set the `ACODE_TERMINAL_BENCHMARK` environment
variable in Xcode's Test action and run `runnerTests/AlpinePerformanceTests`.
Use `shell` for the stock terminal or a comma-separated list such as
`shell,node,vite,opencode`. The test skips by default. Install Node and npm
for the Node and Vite workloads, and put OpenCode on the shell PATH for its
workload. Vite needs the npm registry for an untimed installation before
the timed offline reinstall. Use `opencode-install,opencode` to install
`opencode-ai@1.19.6` from npm into a fresh prefix with an empty cache and
launch that copy. The `opencode` workload measures the full English UI with
a temporary home, five 15-character inputs, clearing each input and exiting.
No provider request is sent. Run `opencode-mini` separately to measure
`opencode --mini --no-replay`.

The `TERMINAL_BENCHMARK` log records milliseconds. Each echo sample contains
the time to the first WebSocket response and the additional time to xterm's
render event. The prompts workload runs 20 shell builtins. Compare repeated
runs on the same simulator with identical packages, separately from profiling.
On iOS, `TERMINAL_PEAK_MIB` records peak app physical footprint for the
process lifetime, excluding WebKit's separate processes. Run one workload
per fresh app process for comparable peaks. The JavaScript fixture can
also run in the Android test WebView.

On ARM64 Alpine, npm installed both the glibc and musl binaries for
`opencode-ai@1.19.6`. For a smaller install of this release, the musl
package can also run directly. It does not register an `opencode` command.

```sh
npm install -g --no-audit --no-fund opencode-linux-arm64-musl@1.19.6
"$(npm root -g)/opencode-linux-arm64-musl/bin/opencode" --mini --no-replay
```

For a separate OpenCode web preview, run
`BUN_OPTIONS=--smol OPENCODE_DISABLE_MODELS_FETCH=1 OPENCODE_DISABLE_AUTOUPDATE=1 opencode web --hostname 127.0.0.1`
and open the printed local URL inside Acode. This loaded the project screen
with OpenCode 1.19.6 on the simulator. The full terminal UI can still stall
during startup and typing. Measure CLI latency in the terminal itself.

### Pi coding agent

The npm package `pi` is a numeric calculator. The coding agent is
`@earendil-works/pi-coding-agent`. The previously validated iOS launch used Bun;
its Node entry point has not been revalidated with the WebAssembly changes:

```sh
npm uninstall -g pi # Only if the unrelated calculator was installed.
npm install -g bun@1.4.2
npm install -g --ignore-scripts @earendil-works/pi-coding-agent@0.99.1
bun --bun "$(command -v pi)"
```

The published CLI's startup, terminal input, and a local streaming HTTP response
passed simulator checks with the official ARM64 musl Bun binary. Physical-device
authentication, provider requests, and coding tasks still need validation.
