# proot

Builds the PRoot compatibility layer and its loaders from source with the
Android NDK, so every flavor (including `fdroid`) ships them inside the APK
instead of downloading prebuilt binaries at runtime.

## Sources

- `src/main/cpp`: PRoot, ported from the Xed-Editor Android module
  (`features/terminal/proot`), which is derived from
  [termux/proot](https://github.com/termux/proot). GPL-2.0-or-later.
- `src/main/cpp/talloc`: Samba talloc, bundled and linked statically into
  `libproot.so`. LGPL-3.0-or-later.

## Android execstack workaround

Android SELinux denies apps executable stacks (`PROCESS__EXECSTACK`). Alpine's
musl creates pthread stacks without a bottom guard page, so a JVM's anonymous
`mmap` for its executable-memory probe can merge into an adjacent stack VMA;
the following `mprotect(..., PROT_EXEC)` then fails with `EACCES` and the JVM
exits with "Failed to mark memory page as executable".

`syscall/enter.c`, `syscall/exit.c`, `syscall/syscall.c`, `syscall/seccomp.c`
and `tracee/tracee.h` work around this under `#ifdef __ANDROID__`: when such a
`mprotect` fails on a strict subrange of an anonymous `rw-p` stack VMA, PRoot
splits the range into its own VMA (`PROT_READ`) and retries the original call,
restoring the original protections if the retry also fails. Preserve this when
syncing with upstream PRoot.

## Killing tracees when PRoot dies

Android can `SIGKILL` the PRoot process alone, so `--kill-on-exit` never runs.
`tracee/event.c` sets `PTRACE_O_EXITKILL` so the kernel kills the tracees too.
Otherwise the AXS server survives without a tracer, holds its port and answers
nothing, and no new terminal can open. Preserve this when syncing with upstream
PRoot.

## Outputs

`externalNativeBuild` produces three executables per ABI, packaged as JNI
libraries and extracted at install time (`useLegacyPackaging = true`):

| Library | Role |
| --- | --- |
| `libproot.so` | PRoot binary |
| `libloader.so` | 64-bit loader |
| `libloader32.so` | 32-bit loader (arm64-v8a and x86_64 only) |

`CMakeLists.txt` defines `PROOT_UNBUNDLE_LOADER`, so `libproot.so` does not embed
the loaders. `app/src/main/assets/init-sandbox.sh` points `PROOT`,
`PROOT_LOADER` and `PROOT_LOADER_32` at `$NATIVE_DIR` accordingly.