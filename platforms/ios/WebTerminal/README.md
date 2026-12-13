# Acode iOS Terminal

Open **Terminal** in Acode. All local interactive sessions use the same Bash
shell with WebKit acceleration for compatible JavaScript commands. SSH and
the recovery shell keep their existing launch paths.

## Updating an existing installation

The app continues to use the [installed Alpine filesystem](../Alpine/README.md),
home directory, shell settings and packages in place. No reinstall, copy or
conversion is needed. In particular, leave existing `node_modules` folders
intact. Those projects keep using their installed Linux dependencies. The
WebKit runtime and command wrappers ship in the app bundle. If WebKit cannot
start, the installed shell still opens with the Linux tools.

## Using the terminal

Open a project subdirectory under the terminal home, Documents, or a folder
granted to Acode. This example uses an existing Vite project in `~/demo` and
a network connection for the first install.

```sh
cd ~/demo
node -p process.arch
npm install
npm run dev -- --host 127.0.0.1
```

The browser runtime reports `wasm32`. Preview the printed localhost URL in Acode.
Close the session to release its workers and ports. Reopen the same project to
reuse installed browser dependencies. Fetching missing packages, remote APIs
and hosted AI providers still requires network access.

## Command selection

Bash owns the PTY. Each interactive session prepends wrappers for `node`, `npm`
and `npx`. They select a runtime before execution. There is no automatic retry.
Use `ACODE_LINUX=1 npm run dev` to explicitly choose Linux. Linux tools require
the corresponding Alpine packages to be installed. For Vite projects running
in Linux, try `CHOKIDAR_USEPOLLING=1 npm run dev` if saving a file does not
trigger hot reload. The emulated inotify interface does not report changes.

- Project JavaScript and TypeScript files, eval, selected project npm commands
  and selected npx tools use WebKit. Start commands in the project directory.
  At the home directory itself, only version queries can use WebKit.
- Global installs, the npm OpenCode launcher, native tools, interactive Node
  REPLs, guest-only paths, shrinkwrap projects and projects with a local
  or ancestor `node_modules` directory use Alpine. npm and npx also use Linux
  for active settings in `~/.npmrc` or custom global settings. Acode's two
  default global settings and comment-only files keep acceleration available.
  Ordinary project `.npmrc` files are mirrored. Registry and authentication
  settings in a project keep npm on Linux.
  Next.js, sharp, canvas, node-sass and better-sqlite3
  projects use Alpine from the initial install. The WebKit trial failed to load
  Next.js SWC even with the matching WebAssembly dependency installed.
  Routing cannot infer every native child of an npm script.
  Keep dependencies separate. Browser packages live in the VM's node_modules
  and Linux tools see the on-disk node_modules. A successful browser install
  saves per-project snapshots of the dependency tree and npm tarball cache.
  Changes to the package manifests invalidate the saved dependency tree.
  Each compressed snapshot is limited to 256 MiB. A persistence error may
  leave files installed only for the current session.
- Vivari can substitute WebAssembly packages for native tools like lightningcss.
  A lockfile containing those substitutions stays in the browser cache. The
  shared package.json still changes. Run an explicit Linux install to regenerate
  a native lockfile after changing dependencies for a cross-platform project.
- For `@rolldown/binding-wasm32-wasi` 1.2.19, the browser loader reduces
  the initial shared memory request from 1 GiB to 96 MiB and limits growth
  to 256 MiB. Use Linux for larger bundles. Only the in-memory wrapper changes.
  The package files, WASM binary and Linux tools are unchanged.
- The browser runtime supports UTF-8 text streams. A slow reader pauses the
  process worker after eight unacknowledged frames across stdout and stderr.
  Each frame holds up to 16,384 UTF-16 code units. Use Linux for binary
  pipelines, native Node add-ons, advanced TTY programs, or scripts that
  need to launch arbitrary Linux executables.
- The command's working folder is the project root. Use another session to
  work on a second project while a WebKit server is running. The bridge excludes
  symlinks, Git metadata, generated caches and Linux dependencies. It checks
  source revisions before writing changes back. Concurrent edits can fail
  synchronization. Resolve conflicts and reopen the session before continuing.
  The mirror allows up to 16,000 files and 64 directory levels. Each source
  file is limited to 12 MiB and a batch of changes to 32 MiB.

## Build and verify

The iOS build script prepares the pinned MIT-licensed Vivari runtime and
npm CLI from the nested lockfile. Direct Xcode builds also prepare missing
assets. If Xcode cannot find Node, run `node platforms/ios/WebTerminal/prepare.cjs`
from the repository root before building.
The first preparation needs npm registry access or an existing package
cache. The generated assets stay in the ignored `.ios-build` directory.
No CDN, remote VM, proxy service or preview service worker is required.

Each local interactive session owns an isolated nonpersistent WKWebView served over
loopback with COOP and COEP. Separate random capabilities authorize the
worker network relay, PTY clients and controlling page. The page has no
editor command bridge. Swift forwards HTTP and TCP, resolves host addresses
and limits incoming servers to IPv4 loopback. Node's lookup, resolve4 and
resolve6 use the system resolver. Other DNS record types have limited support.
The guest helper is compiled from `exec.c` using the
existing clang and ld.lld toolchain.

Run `WebTerminalTests` and `WebTerminalNetworkTests` on a disposable
simulator. The [workload fixtures](../runnerTests/Fixtures/README.md)
exercise real package installs and servers. The separate unkernel experiment
is excluded from the app. Plain OpenCode uses its original npm binary.

## OpenCode

Existing OpenCode installations continue to work from the same global prefix.
For a fresh install, run `apk add nodejs npm` if needed, then run

```sh
npm install -g opencode-ai@latest
opencode
```

WebKit cannot accelerate this compiled Linux executable. The standalone
unkernel trial exceeded the startup and input latency targets on iOS 27.2 and
lacked required WebAssembly support on iOS 18.6.
