# Local fixtures

`halfword-lanes.elf` checks all eight ARM64 halfword lanes for loads and stores
with ordinary, immediate post-indexed and register post-indexed addressing.
Rebuild it from the repository root with LLVM and LLD:

```sh
clang --target=aarch64-linux-gnu -c platforms/ios/Alpine/Tests/halfword-lanes.S -o /tmp/halfword-lanes.o
ld.lld -static --strip-all -e _start /tmp/halfword-lanes.o -o platforms/ios/runnerTests/Fixtures/halfword-lanes.elf
```

`fault-signals.elf` checks blocked, ignored and handled synchronous `SIGSEGV` and
`SIGILL`, plus ordinary blocked signals remaining pending until unblocked.
Fatal faults must exit with the signal's status; handlers exit with status 42.
Rebuild it with:

```sh
clang --target=aarch64-linux-gnu -c platforms/ios/Alpine/Tests/fault-signals.S -o /tmp/fault-signals.o
ld.lld -static --strip-all -e _start /tmp/fault-signals.o -o platforms/ios/runnerTests/Fixtures/fault-signals.elf
```

## Plugin fixture

`install-plugin.zip` is a disposable plugin with ID `app.acode.ios-install-fixture`.
It contains its manifest, `main.js`, a short readme, Acode's existing generic plugin
icon, an empty directory and a five-byte binary file with a Unicode filename.
Inspect the readable entries with `unzip -p install-plugin.zip main.js` or
`unzip -p install-plugin.zip plugin.json`.

Its initializer reads the packaged binary asset, calls the legacy Cordova System
checksum API and reads a missing key from its isolated plugin context. It records
results in `window.iosInstalledPlugin`; unmount removes that marker. It does not
make purchases, authenticate, execute remote code or write secrets.

The integration test enters the local archive URL through the Plugins source
prompt, checks the Installed list and removes the plugin, cache and installation
state. It exercises the real installer and loader without exposing test hooks in
the app. A separate paid simulator UI check selected this fixture through Plugins
→ Local → Select document → the native Files picker and verified the same
installation results. Its temporary test and installed fixture were removed.

## Terminal performance

Run `AlpinePerformanceTests/testTerminalPerformance` with a production bundle,
a Release test host built with `ENABLE_TESTABILITY=YES` and a fresh simulator.
Set `ACODE_TERMINAL_BENCHMARK`
in the test environment. The fixture installs guest packages, downloads
dependencies and creates temporary projects. Never use a personal installation.

- `matrix,terminal,express,vite,react,next,go,dart,opencode` sets
  `ACODE_LINUX=1` for the Linux reference.
- `matrix,poll,vite,react` explicitly enables `CHOKIDAR_USEPOLLING=1` for the
  dev server. The iOS Alpine inotify stub never reports file changes. Keep
  these timings separate from the default Linux launch.
- `matrix,web,express` uses the default iOS terminal in an isolated project.
  Substitute any subset of the same workload names. Run one at a time when
  measuring peak memory.
- `matrix,web,reopen,opencode` installs the npm release in Linux, launches it
  there and reopens the same installation in three fresh terminal sessions.
- `matrix,web,once,terminal` runs one cold/warm pair. Include `once` with
  any workload for a quick smoke test.
- `node,vite` and `opencode-install,opencode` retain the original comparison
  tests. The latter pins OpenCode 1.19.6 and disables automatic updates.

Each matrix workload defaults to three fresh project pairs. The warm pass
reuses the same project and HOME. It reinstalls locked npm dependencies
offline, rebuilds edited Go code, or launches the same OpenCode installation.
The terminal check verifies session isolation, terminal size and reattachment.
It reopens the project in a fresh session to load an installed package with
npm in offline mode. To check persistence across full app launches, run
`matrix,restart,seed`, quit the test host, then run `matrix,restart,<folder>`
using the six-character folder token reported by the first run. This checks
DNS during setup and runs `npm ci --offline` after relaunch. Append `,vite`
to both restart commands to check the installed Vite module and previous
build after relaunch, then reinstall offline, serve, hot reload and rebuild.
The simulator-only `ACODE_TEST_TERMINAL_PORT` setting allows matrix runs on different
simulators sharing the Mac's loopback interface. Leave it unset for other tests.
Next.js tests Turbopack and webpack separately in each phase. The default terminal
fixture checks that the Next.js manifest selects Alpine before npm starts.
The CLI benchmark installs `opencode-ai@latest` into a temporary global prefix,
records the version and runs plain `opencode`. It uses local shell mode to
write a test file and verifies the contents without submitting a provider
prompt. Dart uses a checksum-verified SDK and local glibc loader inside the
test directory. Its local package dependency is resolved offline.

`TERMINAL_BENCHMARK` contains timings in milliseconds and errors by workload.
`TERMINAL_PEAK_MIB` measures the test host only. Sample separate WebKit
processes for combined memory. A requested runtime can use a Linux fallback,
so verify actual routing separately before attributing a speedup.
