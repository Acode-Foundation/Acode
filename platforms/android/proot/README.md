# proot

Builds the PRoot compatibility layer and its loaders from source with the
Android NDK. Every flavor, including `fdroid`, packages them in the APK. See the
[Android SDK setup](../../../CONTRIBUTING.md#android-sdk-packages) for the pinned
NDK and CMake versions.

## Sources

- `src/main/cpp`: PRoot, ported from the Xed-Editor Android module
  (`features/terminal/proot`), which is derived from
  [termux/proot](https://github.com/termux/proot). GPL-2.0-or-later.
- `src/main/cpp/talloc`: Samba talloc, bundled and linked statically into
  `libproot.so`. LGPL-3.0-or-later.

## Outputs

`externalNativeBuild` packages the PRoot executables as JNI libraries. Android
extracts them at install time (`useLegacyPackaging = true`).

| Library | Role |
| --- | --- |
| `libproot.so` | PRoot binary |
| `libloader.so` | Loader matching the app ABI |
| `libloader32.so` | 32-bit loader (arm64-v8a and x86_64 only) |

`CMakeLists.txt` defines `PROOT_UNBUNDLE_LOADER`, so `libproot.so` does not embed
the loaders. [`init-sandbox.sh`](../app/src/main/assets/init-sandbox.sh) points
`PROOT`, `PROOT_LOADER` and `PROOT_LOADER_32` at the packaged binaries in
`$NATIVE_DIR`.
