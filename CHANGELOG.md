# Change Log

## v1.13.12

- Settings sync: Acode Pro users can sync settings and key bindings through their Acode account. If the device and the account both changed, Acode asks which settings to keep. Passwords, tokens and keys found in plugin settings stay on the device.
- Themes: the custom theme editor is rebuilt. Make a theme from an accent and a background color with a live preview, undo, saved themes and shareable theme codes. Custom themes are now Acode Pro only; free users go back to the System theme, and their colors and saved themes are kept.
- Themes: the Glass themes blur what's behind pages, menus and dialogs on devices that can handle it, and follow Reduce Transparency.
- Themes: removed the Legacy theme.
- Acode Pro: a new page shows what Pro includes and its price before checkout.
- Search in Files: recent patterns are suggested, and large searches are faster and no longer scroll on their own.
- Editor: files over the size limit can be opened after a warning, up to 500 MB, and running out of memory shows an error instead of crashing or emptying the tab.
- Editor: typing is faster in large files, and long wrapped, tab-indented files are measured faster.
- Editor: File properties works for unsaved tabs.
- Editor: added the `selectMoreAfter` and `findAll` commands, unbound by default.
- Editor: clearing the search field also clears the selected match, and the scrollbar follows the restored scroll position.
- Settings: edits to settings.json apply when you save it, and a "Reload settings" command covers changes made elsewhere.
- Settings: choosing a formatter saves the choice and formats the file.
- Dialogs: actions that delete data are shown in red.
- Startup: pages scroll while the app is still starting.
- Sidebar: plugin icons are shown in one color and the same size.
- File tabs: tabs no longer get stuck after an interrupted long press.
- File browser: the list refreshes when its settings page closes.
- Terminal (Android): Java works again.
- Android: startup no longer hangs on the notification permission on Android 12 and older.
- Android: SFTP, FTP and SSH ask for local network access, which Android 17 requires for servers on your network.
- Android: the preview browser can download blob and data files instead of crashing.
- Android: popups and links that open a new window from plugins open in your browser instead of replacing the app.
- Android: websites shown inside the app can no longer reach the native bridge.
- Android: built-in storage opens when the SD card is the default storage.
- Android: PDF, Word, Excel and PowerPoint files shared from other apps suggest the plugin that opens them.
- iOS: the command palette stays open the first time it is opened from quick tools, and selects a row on the first tap.
- iOS: the app opens in your theme's color instead of flashing a dark splash screen.
- Syntax: Luau `const` declarations are highlighted.
- Security: updated DOMPurify to 3.5.0.
- Translations: updated Hungarian (hu-hu), Spanish (es-sv), and Simplified and Traditional Chinese.

## v1.13.11

- Terminal (iOS): Vite 6 and other tools that use esbuild-wasm start again in the built-in runtime instead of aborting with "newosproc: not implemented".
- Editor (iOS): the keyboard trackpad moves the cursor and selects text in canvas mode.
- Editor (iOS): text can be dropped in from other apps, and a long press drags the selection out to them.
- Search: typing a new query clears the previous match selection, so search no longer sticks on the old match or skips the match under the cursor, including while a regex is briefly invalid.
- Android: picking several files in a file picker opened by a plugin or the in-app browser keeps all of them instead of only one.
- Translations: updated Bahasa Indonesia (id-id).

## v1.13.10

- Terminal (iOS): project `node`, `npm` and `npx` commands run in a faster built-in runtime from the existing terminal, reusing the installed shell, packages and projects. Vite first loads and hot reloads are about 3–5× faster. Set `ACODE_LINUX=1` to run a command in Linux instead.
- Preview server (iOS): binds to `127.0.0.1` only, so previews are no longer reachable from the local network.
- Terminal (iOS): the terminal recovers after its connection fails, keeping open shells, tab names and pinned tabs.
- Startup: if startup stalls, the splash screen lists the native calls still waiting and the WebView version after 10 seconds.
- Startup: errors no longer tell you to update Android System WebView unless it is below the supported version.
- Startup: fixed crashes when the app resumes, a key is pressed, or loading fails before the editor is ready.
- Save: cancelling the folder picker when saving a new file no longer blocks later Save and Save As.
- Android: on Android 12 and older, storage permissions are requested in one prompt, so denying it no longer shows a second one.
- Translations: updated Hungarian (hu-hu).

## v1.13.9

- Startup: cold start is faster on slow devices. The splash animation no longer blocks the main thread, and native bridge calls no longer wait behind pending frames.
- Welcome page: a new "Show welcome page on startup" switch. With it off, Acode opens an untitled file instead.
- Rating: Acode now asks engaged users for a rating with the store's own review sheet (Play In-App Review on Android, StoreKit on iOS), replacing the old star dialog in Settings.
- Editor: pressing Enter inside a `/** */` comment continues the ` * ` prefix, and Enter after an unclosed `/**` adds the closing `*/`.
- Editor: typing `>` in an opening HTML or JSX tag in canvas mode inserts the `>` and the closing tag again.
- Editor: files sent over the native bridge decode much faster, so large files open quicker.
- Save: format on save finishes before the file is written. If the formatter fails, the unformatted text is saved instead of the save being blocked.
- Search in files: editing a file re-searches only that file instead of the whole project.
- Search in files: Replace all updates open tabs in the background instead of switching through each one, and keeps split panes and autosave in sync.
- Tabs: the mouse wheel scrolls the tab bar horizontally.
- Sidebar: on Android phones in landscape, the sidebar docks again instead of falling back to an overlay.
- Plugins: opening a PDF, DOCX or other binary file now recommends plugins that can open it.
- Key bindings: legacy bindings written with `+` (such as `Ctrl+S`) are parsed correctly.
- Deep links: `acode.app/plugin/<id>` links open the plugin page in Acode instead of showing a file error, and other `acode.app` links open in the browser.
- Open in Browser: no longer fails when no browser is registered as the default; it falls back to a chooser.
- Preview server: binds to `127.0.0.1` only and rejects path traversal, so it is no longer reachable from the local network.
- SFTP: fixed SSH connections failing in release builds, a regression in v1.13.8.
- Terminal: file paths from the terminal open correctly again.
- Terminal (Android): proot is now compiled from source.
- Android: no longer crashes when the system starts Acode for a backup or restore.
- Account: the app no longer requests account details on startup when signed out.
- iOS: quick tools, the bottom open-file list and the sidebar footer stay above the home indicator.
- iOS: the keyboard follows the app's light or dark theme.
- iOS: the quick tools Esc key closes the keyboard when there is nothing else to dismiss.
- iOS: swipe from the left edge to go back from pages, and to close the console and preview.
- iOS: removed the Exit menu item.
- Languages: added Dutch (Nederlands); the language list is sorted by name with English first.
- Translations: updated Spanish (es-sv), Portuguese (pt-br) and Hungarian (hu-hu).

## v1.13.8

- Cursor controller: a new quick tools knob for moving the caret precisely by dragging, with settings to configure it. Its settings are disabled while quick tools are off.
- Color picker: rebuilt on Pickr, with recent color swatches and format cycling. Stored colors are validated and migrated.
- Quick tools: on screens 1024px and wider, both button groups now sit side by side in one row.
- Editor: line endings are tracked per file and preserved across reloads, including pending EOL choices.
- Editor: an opened file's language loads while the file is read, so text no longer appears uncolored at first on slow devices.
- Editor: `.xhtml` files open as HTML.
- Editor: "Insert color" from the selection menu now targets the pane whose menu was tapped in split view.
- LSP: Escape closes hover tooltips, from both the quick tools Esc key and a hardware keyboard.
- Plugins: installing a plugin whose dependencies have their own dependencies no longer fails and rolls back.
- iOS: text selection and the selection menu work reliably after native gestures such as dragging selection handles or double-tapping a word; copying shows a confirmation.
- iOS: the app uses the space under the home indicator and beside the Dynamic Island, and keeps content clear of the camera cutout in landscape.
- iOS: files with malformed text decode like on Android instead of failing to open.
- iOS on Mac: removed a phantom keyboard inset that hid the bottom quick tools row.
- Translations: updated Spanish (es-sv).

## v1.13.7

- iOS sign-in now shares one account across Acode subdomain APIs. Existing production sessions stay signed in; users with only a legacy development session need to sign in again.
- Sponsorship supports iOS StoreKit purchases and recovers unfinished purchases on iOS and Android after restart, requesting missing sponsor details without another charge.
- iOS terminal: npm shows fetch and install-script activity by default while retaining security audits. Local server links open in an isolated in-app preview, with visible errors if the preview cannot open.
- System theme: dialog dimming now follows the current light or dark appearance.
- iOS: expose current UMP IAB consent signals through the privacy API so plugins can check advertising consent and respond to changed choices.
- iOS terminal: Node.js can run WebAssembly, so Vite, React and other WebAssembly-based tools work in Alpine. `os.networkInterfaces()` and `vite --host` now see the device's network interfaces. Older Node versions installed in the terminal keep starting, because only the engine settings they support are applied.
  If a custom Node binary's V8 version cannot be detected, compatibility flags leave Sparkplug and Maglev at their defaults; that binary may miss the stability workarounds used for recognized versions.
- Ad-free pass redemption is discontinued; previously earned time remains valid until expiry. The `system.redeemReward` wrapper and native action have been removed. Plugins using that action must stop offering redemption. Internal pass-offer helpers and the `isWatchingRewardedAd` export were also removed.

## v1.13.5

- fix(terminal): stop proot "can't sanitize binding" fd warnings by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2878
- fix(editor): preserve indentation on soft-wrapped lines by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2880
- feat(editor): add context menu for closing file tabs by @TonyGeez in https://github.com/Acode-Foundation/Acode/pull/2863
- perf(editor): index language modes instead of sorting on every lookup by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2881
- feat: improve console virtualisation by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2882
- fix(search): prevent discovery restarts and stream results efficiently by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2883
- feat(editor): add configurable word wrap indentation by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2886
- fix: API calls throwing internal server errors by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2888
- fix(editor): add monaco-style punctuation wrap opportunities by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2890

## v1.13.4

- fix: prevent native execution startup race by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2851
- fix(editor): improve selection contrast on active lines by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2852
- fix(editor): treat missing write capability as editable by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2853
- fix: race condition when moving to exact line/col by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2856
- Add GitHub Actions workflow for congratulating Community PRs by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/2855
- Shortcut For Opening Welcome Tab by @Game-Dev-Shubham in https://github.com/Acode-Foundation/Acode/pull/2773
- chore: Add Lingala (ln) translation by @Degrace15 in https://github.com/Acode-Foundation/Acode/pull/2775
- feat: added icons and api by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2732
- feat: httpStream api by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2841
- fix: app icon picker and banner hide on reload by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2867
- fix: settings category for app icon and theme by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2872
- fix(devcontainer): update docker base image from bullseye to bookworm by @maaz7409 in https://github.com/Acode-Foundation/Acode/pull/2870

## v1.13.3

- refactor(file-browser): Replace plain object directory cache with `Map` by @AuDevTist1C in https://github.com/Acode-Foundation/Acode/pull/2831
- fix(editor): stabilize selection menu sizing and transitions by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2833
- fix(editor): keep fullscreen controls above bottom pane tabs by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2834
- chore(community-release-notifier): Change sed parsing - TG release notes by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/2832
- fix(editor): restore cursor state and prevent tab-switch flash by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2835
- feat(lsp): improve actions, navigation, and position handling by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2837
- fix(editor): highlight all visible search matches by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2838
- Translation: Update hu-hu.json by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/2828
- chore(deps): bump actions/setup-java from 5 to 6 by @dependabot[bot] in https://github.com/Acode-Foundation/Acode/pull/2821
- feat: improved pluginContext by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2806
- fix(webview): retain instance when destroy fails by @azamkassim in https://github.com/Acode-Foundation/Acode/pull/2836
- fix(sftp): recover from failed profile migration by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2840

## v1.13.2

- feat: stabilize SFTP and add secure SSH terminal integration by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2694
- fix(lsp): correct workspace and document color capabilities and add tailwind lsp by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2736
- refactor: Standardize DOM element dataset attributes across file browser component by @AuDevTist1C in https://github.com/Acode-Foundation/Acode/pull/2543
- fix(lsp): preserve websocket clients across tab switches by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2764
- feat(plugins): expose static CodeMirror highlighter by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2769
- refactor(loader): Extract `tailSpin` SVG component and dynamic gradient logic by @AuDevTist1C in https://github.com/Acode-Foundation/Acode/pull/2776
- fix(quick-tools): prevent scrollbars during editor gestures by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2777
- fix: fall back to internal storage when external storage is unavailable by @ulite-Amr in https://github.com/Acode-Foundation/Acode/pull/2781
- fix(theme): prevent freeze when switching to system theme by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2790
- fix(sftp): cancel stalled connections and prevent delayed errors by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2791
- fix: admob issues by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2800
- fix(android): avoid splash surface crash on realme Android 13 by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2805
- fix(session): restore picker documents and skip intent files tab by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2809
- feat(console): isolate execution and improve mobile REPL UX by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2808
- feat(console): follow active Acode theme by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2814
- chore: improve Indonesian (id) language translations by @MatrixTM26 in https://github.com/Acode-Foundation/Acode/pull/2798
- fix: preserve MIME type for plugin icons on plugin details page by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2818
- fix(console): run JavaScript files in isolated worker by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2819
- feat: plugin review by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2826
- Improve selection menu UX and plugin action overflow by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2813
- fix(search): include restored files in global search by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2830

## v1.12.9

- fix(admob): remove the policy-prohibited interstitial shown while exiting the app

## v1.12.8

- fix(terminal): close tab on process end and speed up long-press select by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2587
- fix(editor): prevent false language mode recommendations by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2621
- fix(lsp): send workspace folders during initialization by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2623
- fix(admob): harden consent, banners, and variant builds by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2553
- feat(lsp): add multi-server support to CodeMirror LSP client by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2627

## v1.12.7

- fix: scroll shift when tab switching by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2329
- Fixes several small querks and inconsistencies to improve UI/UX by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2331
- feat: add setting to toggle emmet by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2332
- feat: add a ui to manage running Terminal (Executor) processes by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2333
- fix(settings): preserve scroll state and avoid full rerenders by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2348
- fix: removed annoying terminal dialog by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2349
- Better regex by @Palloxin in https://github.com/Acode-Foundation/Acode/pull/2325
- fix(lsp): hover tooltip code highlighting by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2353
- fix(lsp): scope cache fallback by runtime provider by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2354
- feat: dont invoke acode service when uninstalling terminal by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2350
- fix: run new files even if marked saved by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2360
- perf(settings): lazy load sub-settings pages to optimize load time by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2358
- fix: ignore files to be treated as plugin in src/plugins by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2362
- feat: add setting to toggle `language package completion` by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2361
- feat(performance): removed double memory usage when reading/writing text files by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2359
- feat: add language-mode plugin recommendation system by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2368
- feat(keybind): add code folds keybinds by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/2369
- fix(editor): apply plugin language modes after restore (for plugin modes) by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2375
- fix: Use inline themed SVG for loader spinner by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2379
- fix: wait for plugin load before recommendation trigger by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2383
- fix: don't check for app updates from github when app is from playstore by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2385
- feat: improved ux by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2382
- fix: Fixes bug in settings UI by @claycuy in https://github.com/Acode-Foundation/Acode/pull/2388
- feat: lazy load things which are low-risk from main by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2386
- fix(quicktools): preserve editor focus during rapid taps and stale issue by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2408
- feat: new 'SEL' Command for Quick Tools by @Elitex07 in https://github.com/Acode-Foundation/Acode/pull/2414
- feat(ui): use motion for page, tab, switch and press gestures animation by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2406
- refactor(core): centralize plugin unmount error boundary and fix console telemetry by @AuDevTist1C in https://github.com/Acode-Foundation/Acode/pull/2422
- fix: language mode mapping to add maps for paths which doesnt exists by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2430
- fix(editor): preserve restored tab editability while loading by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2431
- fix(quicktools): prevent editor blur when tapping toolbar immediately after typing by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2432
- feat: add native app auth code login flow by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2440
- feat: improve CodeMirror quick tools modifier support by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2435
- fix(security) critical security issue by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2442
- fix: skip recommendation for binary file by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2446
- feat(editor): implement multi-pane split layout by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2416
- fix: plugin page ui for big screen by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2448
- fix(editor): prevent styling loss flash on custom page tabs when splitting/closing panes by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2449
- feat(lsp): group language servers into built-in, plugin, and custom categories by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2452
- refactor(ui): improved toast and notification animations using motion by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2453
- feat: added native crash handler by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2450
- feat: make the clear command behave as reset by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2458
- feat: Add hover and long press tooltips to quicktools items by @gahanad in https://github.com/Acode-Foundation/Acode/pull/2456
- fix: add missing autoclosebracket keymap(paired bracket deletion) by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2472
- fix: implement editor tab history navigation (#1819) by @Elitex07 in https://github.com/Acode-Foundation/Acode/pull/2459
- fix(lsp): refresh installation status on the correct settings page by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2482
- fix(editor): sync replacement untitled file state by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2483
- feat: add cobalt editor theme by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2484
- fix: zip project import by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2473
- chore: update the xtermjs to v6 and fix session creation by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2487
- fix(editor): improve wrapped line indentation and keep text wrap off by default by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2507
- fix(editor): prevent syntax highlight color flicker on state recreation (#2304) by @Elitex07 in https://github.com/Acode-Foundation/Acode/pull/2457
- Make line commands aware of folded blocks by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2508
- fix: move bashrc sourcing to bottom of initrc so bashrc can override … by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2523
- fix(settings): sync global search switch behavior and animation by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2527
- refactor(editor): centralize CodeMirror commands and keybindings by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2516
- feat(lsp): add document color chips with regex fallback by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2533
- feat(lsp): add pull diagnostics and native TypeScript 7 by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2537
- feat(lsp): add web worker language servers as defaults by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2531
- fix: system theme by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2524
- feat(editor): add indentation folding for legacy modes(as fallback) by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2538
- feat: add WebView Plugin API by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2525
- feat(files): move workspace indexing and search to native for saf/files by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2529
- fix: upgrade tar to 7.5.19 (CVE-2026-59873) by @anupamme in https://github.com/Acode-Foundation/Acode/pull/2544
- fix(fileBrowser): exclude non-selectable system utility tiles from batch selection operations by @AuDevTist1C in https://github.com/Acode-Foundation/Acode/pull/2545
- refactor(file-browser): extract reusable deletion logic and abstract Termux URI validation by @AuDevTist1C in https://github.com/Acode-Foundation/Acode/pull/2548
- feat(file-browser): integrate selection mode state with `actionStack` for back navigation by @AuDevTist1C in https://github.com/Acode-Foundation/Acode/pull/2546
- feat(files): skip excluded paths during copy operations by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2555
- fix: the processutils in ProcessUtils.java by @anupamme in https://github.com/Acode-Foundation/Acode/pull/2557
- fix: sanitize input hints to prevent XSS by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2559
- feat: proot debug toggle by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2563
- Improve recent dialog path readability by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2567
- Fix CodeMirror theme colors and add Catppuccin variants by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2568
- feat(editor): add configurable horizontal scroll margin to CodeMirror by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2569
- fix(quick-tools): add visible close button to search when toggler is off by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2570
- i18n: update Hungarian translations by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/2207, https://github.com/Acode-Foundation/Acode/pull/2387, https://github.com/Acode-Foundation/Acode/pull/2429, https://github.com/Acode-Foundation/Acode/pull/2478, https://github.com/Acode-Foundation/Acode/pull/2485, https://github.com/Acode-Foundation/Acode/pull/2542, https://github.com/Acode-Foundation/Acode/pull/2558
- i18n: update Indonesian translations and localization strings by @claycuy in https://github.com/Acode-Foundation/Acode/pull/2330, https://github.com/Acode-Foundation/Acode/pull/2372, https://github.com/Acode-Foundation/Acode/pull/2417, https://github.com/Acode-Foundation/Acode/pull/2479
- i18n: update Simplified and Traditional Chinese translations by @LaunchLee in https://github.com/Acode-Foundation/Acode/pull/2468, https://github.com/Acode-Foundation/Acode/pull/2571
- i18n: update Yemeni Arabic translations by @mohamedElneser in https://github.com/Acode-Foundation/Acode/pull/2480
- i18n: update Indonesian translations by @Elderellerser in https://github.com/Acode-Foundation/Acode/pull/2491

## v1.12.6

- Refactor boot script and add editor interaction handler by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2216
- fix(touchSelectionMenu): prevent menu overlap with cm-tooltips by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2220
- fix: suppressed startup auth related toast instead just log it by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2222
- feat: add option to control scrollbar height by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2223
- feat: add astro mode (with lezer parser and grammar) by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2224
- fix: improve cursor and quicktoolbar by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2225
- feat(editor): make scroll-past-end bottom margin configurable by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2226
- feat: Improve binary file skipping in sidebar search by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2229
- fix(editor): preserve selected theme after sidebar file moves by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2230
- ux improvements by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2231
- feat(terminal): add custom touch scrolling with momentum physics by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2232
- feat(terminal): add terminal theme picker to Theme Settings page by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2234
- fix(lsp): show dynamic install status label with loader feedback by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2235
- i18n(id-id): update strings by @hyperz111 in https://github.com/Acode-Foundation/Acode/pull/2228
- feat: Improve LSP server reuse check with bridge status endpoint by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2238
- i18n(lang.js): Update Indonesian language name to Bahasa Indonesia by @claycuy in https://github.com/Acode-Foundation/Acode/pull/2236
- feat(color-picker): add format dropdown, cancel button, and cancellat… by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2240
- fix: pro detection by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2248
- i18n(id): refine translations for a more natural and accurate phrasing by @claycuy in https://github.com/Acode-Foundation/Acode/pull/2239
- refactor(lsp): decouple runtime execution from built-in Alpine & support custom runtime providers by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2241
- feat: improve the indexing and search UI/UX and few fallbacks stuff by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2256
- fix: version parsing failure on nightly tags by @AuDevTist1C in https://github.com/Acode-Foundation/Acode/pull/2249
- feat: added config proxy by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2246
- fix: disable CodeMirror EditContext by default by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2258
- fix(lsp): check Terminal installation before installing server for builtin Alpine by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2259
- fix(sidebar): preserve state across orientation changes by @Elitex07 in https://github.com/Acode-Foundation/Acode/pull/2219
- fix: make indent guide stable and close to vscode one by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2266
- fix(editor): prevent cursor snap after scrollbar drag by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2263
- feat(quickTools): replace checkbox with height select & dynamic toggler by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2278
- chore(deps): bump markdown-it from 14.1.1 to 14.2.0 by @dependabot[bot] in https://github.com/Acode-Foundation/Acode/pull/2286
- chore(deps): bump dompurify from 3.4.3 to 3.4.10 by @dependabot[bot] in https://github.com/Acode-Foundation/Acode/pull/2271
- chote(i18n): update german translation by @Mythryl-dev in https://github.com/Acode-Foundation/Acode/pull/2293
- feat: do file-listing and index on java for file:/// and saf locations by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2283
- improve vscode editor theme
- add few more popular editor themes like nord, AyuDark, GruvboxDark, MaterialPalenight.
- enable jsx in js mode

## v1.12.5

- fix: custom fonts by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2192
- fix(editor): stabilize restored tab highlighting by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2193
- feat(terminal): bundle everything into the apk by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2197
- improve the lsp message and ace to codemirror related clarrification by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2203
- fix(terminal): handle axs symlink runtime checks by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2204
- fix(i18n): Improve Indonesian translation naturalness and fix missing entries by @claycuy in https://github.com/Acode-Foundation/Acode/pull/2190
- fix(lsp): add dont ask again for missing terminal prompt by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2208

## v1.12.4

- chore(i18n): update strings in hu_hu.json by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/2171
- fix: Executor arguments getting ignored by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2176
- fix: allow subdomain of acode.app by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2179
- fix: highlighting issue happening due to state reuse by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2180
- i18n(id-id): update strings by @hyperz111 in https://github.com/Acode-Foundation/Acode/pull/2178
- feat: polish welcome tab with dynamic shortcuts, dismiss tracking, an… by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2182
- fix: revert customtabs for plugins by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2183
- fix: error when terminating terminal + fixed build by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2184

## v1.12.0 (970)

### Important

- important(editor): Acode has migrated from Ace to CodeMirror. This is a major editor engine change and some plugins that depend on Ace internals may need updates for full compatibility.

### Features

- feat(file-browser): add Copy Relative Path context menu option by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1854
- feat(plugin-api): add PluginContext by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1867
- feat(ui): improve splash screen by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1888
- feat(shortcuts): pin file shortcuts to the home screen by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1889
- feat(plugin-api): expose `isCodeMirror` flag on editor manager by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1892
- feat(plugin-api): add Ace compatibility shims for plugins by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1893
- feat(codemirror): support `shift` + click selection by @AuDevTist1C in https://github.com/Acode-Foundation/Acode/pull/1899
- feat(terminal): add touch selection More menu API and select dialog wiring by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1905
- feat(settings): add sponsor sidebar icon visibility toggle by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1906
- feat(plugin-api): add secrets plugin API by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1902
- feat(ads): add rewarded ads so free users can earn ad-free time by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1918
- feat(plugin-api): expose CodeMirror packages for plugins by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1924
- feat(editor): add Luau mode by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1927
- feat(themes): add premium themes and overhaul legacy themes by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1930
- feat(settings): add swatch previews to theme settings by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1931
- feat(settings): redesign settings UI and localize help text by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1933
- feat(native): move `checksumText` to native by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1942
- feat(plugins): limit plugin installation load by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1951
- feat(executor): add spawn stream support by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1972
- feat(codemirror): improve teardrop handles, scrolling, and selection quality by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1971
- feat(tabs): add pin and unpin support for editor and non-editor tabs by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1984
- feat(native): improve `launchApp` by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1987
- feat(fonts): add target-based font assignments and app font option by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1994
- feat(tabs): add close left, close right, and close other tab commands by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2026
- feat(storage): add public directory and merge `/home` with `/public` by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2049
- feat(editor): add setting to disable HTML tag auto closing by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2051
- feat(editor): select line on CodeMirror line number gutter click by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2052
- feat(settings): add editor and UI zoom commands by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2058
- feat(commands): restore `formatCode` command in CodeMirror 6 by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/2063

### Fixes

- fix(terminal): normalize `acode open` paths so folder name is not `.` by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1864
- fix(plugin): prevent plugin `<script>` tags from accumulating in `<head>` after uninstall by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1878
- fix(touch-selection): include `.cm-content` in pointer target handling by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1894
- fix(lsp): show clear error when Terminal is not installed by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1900
- fix(terminal): preserve touch selection while scrolling by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1904
- fix(build): fix Acode free build by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1908
- fix(terminal): handle edge flipping and tab number reuse by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1911
- fix(errors): harden error handling and remove silent failures by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1912
- fix(touch-selection): support auto-scroll in every direction by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1914
- fix(plugin): unmount old plugin before loading new version on reload by @Ebola-Chan-bot in https://github.com/Acode-Foundation/Acode/pull/1916
- fix(sidebar): keep sidebar app activation exclusive after plugin install by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1932
- fix(file-browser): resolve nested path creation from parent listings by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1935
- fix(terminal): prevent restoring stale terminal sessions by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1943
- fix(android): adapt Android build hooks and resources for runtime version 15 by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1944
- fix(plugin): fix plugin install by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1946
- fix(webview): fix WebView resize handling by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1947
- fix(lsp): honor per-server formatting toggle by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1958
- fix(markdown-preview): improve rendering and asset handling by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1966
- fix(codemirror): preserve mode aliases and improve mode picker by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1974
- fix(android): update system bar colors by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1976
- fix(plugins): harden sidebar plugin loading and API checks by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1977
- fix(commands): show line range in goto prompt by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1983
- fix(ci): fix CI failure by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1988
- fix(icons): clean up icon font usage and update the font by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1990
- fix(terminal): fix terminal backup by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1985
- fix(lsp): improve custom server transport setup by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1998
- fix(lsp): allow plugins to override document and root URI handling by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1999
- fix(android): sync status and navigation bars with app theme by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2002
- fix(terminal): preserve selected public subfolder when opening terminal by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2003
- fix(android): fix back button handling by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2006
- fix(plugin-api): update `addSource` to accept parameters and improve button handling by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/2011
- fix(editor): cache rainbow bracket tokenization and improve rainbow bracket editing by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2012
- fix(editor): restore shift-tap selection with native touch selection menu by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2013
- fix(terminal): route quicktools inserts to the active terminal by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2015
- fix(android): allow cleartext traffic by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2009
- fix(editor): prevent Ctrl+V in dialogs from pasting into editor by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2018
- fix(session): restore opened files reliably after restart by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2019
- fix(url): handle undefined pathname in URL builder by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/2021
- fix(sidebar): refresh folder tree after creating files by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2022
- fix(keybindings): honor null overrides and terminal shortcut forwarding by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2024
- fix(file-browser): sync open folder tree after delete by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2031
- fix(sdcard): return temporary image URIs in `getImage` by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2045
- fix(android): fix intent filters by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2055
- fix(lsp): fix startup failure by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2060
- fix(storage): use `/public` for home directory by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2061
- fix(storage): update home directory to `/public` by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2062
- fix(terminal): show full error when terminal installation fails by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2070
- fix(browser): fix browser and console issues by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/2064
- fix(webview): add fallbacks and minimum WebView messaging by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/2089

### Refactors

- refactor(deps): replace minimatch with picomatch by @hyperz111 in https://github.com/Acode-Foundation/Acode/pull/1847
- refactor(parser): replace esprima with acorn by @hyperz111 in https://github.com/Acode-Foundation/Acode/pull/1849
- refactor(date): replace moment with dayjs by @hyperz111 in https://github.com/Acode-Foundation/Acode/pull/1856
- refactor(editor): migrate Ace to CodeMirror by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1879
- refactor(codemirror): improve CodeMirror behavior and integration by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1891
- refactor(deps): remove unused dependencies by @hyperz111 in https://github.com/Acode-Foundation/Acode/pull/1896
- refactor(lsp): simplify server management and installer flow by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1929
- refactor(build): remove webpack and webpack dependencies by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/2017

### Chore & CI

- chore(ci): add Telegram notifier to nightly CI pipeline by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1934
- chore(docs): document the process for adding new icons by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1939
- chore(readme): update README by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1895
- chore(ci): force Node 24 for JavaScript actions and use env APK paths by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/2020
- chore(devcontainer): fix broken yarn repo in base Docker image by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/2065
- chore(docker): install dual Android SDKs and fix conflicts by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/2069
- chore(deps): bump tar by @dependabot[bot] in https://github.com/Acode-Foundation/Acode/pull/1845, https://github.com/Acode-Foundation/Acode/pull/1921, https://github.com/Acode-Foundation/Acode/pull/1941
- chore(deps): bump markdown-it, immutable, minimatch, dompurify, picomatch, brace-expansion, @xmldom/xmldom, postcss, and action dependencies by @dependabot[bot] in https://github.com/Acode-Foundation/Acode/pull/1869, https://github.com/Acode-Foundation/Acode/pull/1920, https://github.com/Acode-Foundation/Acode/pull/1913, https://github.com/Acode-Foundation/Acode/pull/1922, https://github.com/Acode-Foundation/Acode/pull/1980, https://github.com/Acode-Foundation/Acode/pull/1981, https://github.com/Acode-Foundation/Acode/pull/2004, https://github.com/Acode-Foundation/Acode/pull/2036, https://github.com/Acode-Foundation/Acode/pull/2056, https://github.com/Acode-Foundation/Acode/pull/2057
- chore(deps-dev): bump webpack, node-forge, follow-redirects, serialize-javascript, and terser-webpack-plugin by @dependabot[bot] in https://github.com/Acode-Foundation/Acode/pull/1862, https://github.com/Acode-Foundation/Acode/pull/1982, https://github.com/Acode-Foundation/Acode/pull/2035, https://github.com/Acode-Foundation/Acode/pull/1970
- chore(actions): bump dorny/paths-filter, actions/checkout, actions/setup-node, sticky-pull-request-comment, actions/stale, actions/upload-artifact, and softprops/action-gh-release by @dependabot[bot] in https://github.com/Acode-Foundation/Acode/pull/1953, https://github.com/Acode-Foundation/Acode/pull/1954, https://github.com/Acode-Foundation/Acode/pull/1957, https://github.com/Acode-Foundation/Acode/pull/1956, https://github.com/Acode-Foundation/Acode/pull/1955, https://github.com/Acode-Foundation/Acode/pull/1967, https://github.com/Acode-Foundation/Acode/pull/2044

### Translations & i18n

- i18n(ar-ye): rework Arabic translations by @makhlwf in https://github.com/Acode-Foundation/Acode/pull/1855
- i18n(de-de): update German translations by @Mr-Update in https://github.com/Acode-Foundation/Acode/pull/1853
- i18n(hu-hu): update Hungarian translations by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/1857, https://github.com/Acode-Foundation/Acode/pull/1890, https://github.com/Acode-Foundation/Acode/pull/1901, https://github.com/Acode-Foundation/Acode/pull/1938, https://github.com/Acode-Foundation/Acode/pull/1986, https://github.com/Acode-Foundation/Acode/pull/1995, https://github.com/Acode-Foundation/Acode/pull/2000, https://github.com/Acode-Foundation/Acode/pull/2027, https://github.com/Acode-Foundation/Acode/pull/2053, https://github.com/Acode-Foundation/Acode/pull/2059
- i18n(id-id): update Indonesian translations by @hyperz111 in https://github.com/Acode-Foundation/Acode/pull/1844, https://github.com/Acode-Foundation/Acode/pull/1973, https://github.com/Acode-Foundation/Acode/pull/2005, https://github.com/Acode-Foundation/Acode/pull/2034, https://github.com/Acode-Foundation/Acode/pull/2054, https://github.com/Acode-Foundation/Acode/pull/2074
- i18n(uk-ua): update Ukrainian translations by @PavloPogonets in https://github.com/Acode-Foundation/Acode/pull/1851, https://github.com/Acode-Foundation/Acode/pull/1858, https://github.com/Acode-Foundation/Acode/pull/1861, https://github.com/Acode-Foundation/Acode/pull/1865, https://github.com/Acode-Foundation/Acode/pull/1877, https://github.com/Acode-Foundation/Acode/pull/1907, https://github.com/Acode-Foundation/Acode/pull/1919, https://github.com/Acode-Foundation/Acode/pull/1952, https://github.com/Acode-Foundation/Acode/pull/2080
- i18n(zh-cn, zh-hant): update Chinese translations by @LaunchLee in https://github.com/Acode-Foundation/Acode/pull/1863, https://github.com/Acode-Foundation/Acode/pull/1969, https://github.com/Acode-Foundation/Acode/pull/2032, https://github.com/Acode-Foundation/Acode/pull/2076

## v1.11.8 (967)

### Features

- feat: add acode cli by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1768
- feat: Add FileTree component with virtual scrolling by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1774
- feat(welcome): add welcome tab for first-time users by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1783
- feat: Add visibility toggle for quicktools toggler on terminal input by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1766
- feat: Add smart path shortening to terminal prompt by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1767
- feat(settings): add option to preserve original item order by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1772
- feat: add "Open in Terminal" option to folder context menu by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1809
- feat: add proper fallback and saf uri handling for ischeck by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1814
- feat: extensionless URL resolution in preview server by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1824
- feat: improve DevContainer and Docker support for easier dev setup by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1823
- feat: add eruda devtools for debugging by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1831
- feat: Refactor li-icon set and add new icon by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1759
- feat: Enhance `addIcon` to support svg currentColor by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1760
- feat: Offload file change detection to background thread by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1802
- feat: move service to background by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1754
- feat: add quiet hours for ads by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1779
- feat(auth): move authentication to native Android plugin with encrypted storage by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1794
- feat: do not close milestone issues by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1799
- feat: close search dialog with ctrl+f by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1807
- feat: added executor tests by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1816
- Added tests by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1813
- CustomTabs web api for plugins by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1785
- Implement plugin loading callbacks and tracking for installed plugins by @7HR4IZ3 in https://github.com/Acode-Foundation/Acode/pull/1558
- Added Documents viewer plugin id to load pdf/excel/csv etc. files by @hackesofice in https://github.com/Acode-Foundation/Acode/pull/1833
- Refactor quicktools settings by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1761

### Fixes

- fix: use correct timezone by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1716
- fix: sanitize plugin readme before rendering by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1731
- fix: make rm wrapper silent by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1727
- fix: remove duplicate rm command by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1732
- fix: sidebar app icon size and scrolling by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1733
- fix: terminal bug by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1741
- fix: sidebar apps active and removal things with fallback by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1749
- fix: improve the backup and restore by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1744
- fix: console by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1763
- fix(terminal): cleanup broken tabs and show alerts on terminal errors by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1780
- fix(plugin): sanitize markdown and prevent horizontal overflow by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1782
- fix: run current File not respecting `preview mode` option. by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1805
- fix: memory leak when toggling search panel by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1808
- fix: prevent mixed content in SFTP/FTP cached files by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1815
- Fix: Remove trimming of matched content in Executor.js by @dikidjatar in https://github.com/Acode-Foundation/Acode/pull/1798
- revert: relative http paths by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1743

### Chore & CI

- Add F-droid Build in GH nightly releases by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1719
- fix(CI): normal nightly & fdroid flavor build paths. by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1722
- Update devcontainer.json and add Dependabot for devcontainer's version updates by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1742
- enhance nightly build workflow by adding a step to generate release notes by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1747
- chore: update nightly build workflow to use a fine-grained GITHUB_TOKEN for generating nightly release notes by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1751
- chore: message type detection in release notes script by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1786
- update(sftp): dependencies for SFTP plugin by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1792
- chore(deps): bump tmp and the Android runtime by @dependabot[bot] in https://github.com/Acode-Foundation/Acode/pull/1720
- chore(deps): bump tough-cookie and the Android runtime by @dependabot[bot] in https://github.com/Acode-Foundation/Acode/pull/1721
- chore(deps): bump systeminformation from 5.27.11 to 5.27.14 by @dependabot[bot] in https://github.com/Acode-Foundation/Acode/pull/1750
- chore(deps): bump tar from 7.5.2 to 7.5.3 by @dependabot[bot] in https://github.com/Acode-Foundation/Acode/pull/1829

### Translations & i18n

- `pl-pl.json` by @andrewczm in https://github.com/Acode-Foundation/Acode/pull/1709
- `de-de.json` by @Mr-Update in https://github.com/Acode-Foundation/Acode/pull/1714, https://github.com/Acode-Foundation/Acode/pull/1764
- `cs-cz.json` by @Amereyeu in https://github.com/Acode-Foundation/Acode/pull/1752, https://github.com/Acode-Foundation/Acode/pull/1828
- `hu-hu.json` by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/1755, https://github.com/Acode-Foundation/Acode/pull/1762, https://github.com/Acode-Foundation/Acode/pull/1787, https://github.com/Acode-Foundation/Acode/pull/1810, https://github.com/Acode-Foundation/Acode/pull/1834
- `zh-cn.json`, `zh-hant.json` by @LaunchLee in https://github.com/Acode-Foundation/Acode/pull/1769
- `pt-br.json` by @sebastianjnuwu in https://github.com/Acode-Foundation/Acode/pull/1775
- `uk-ua.json` by @PavloPogonets in https://github.com/Acode-Foundation/Acode/pull/1818, https://github.com/Acode-Foundation/Acode/pull/1821

## v1.11.7 (966)

- revert: sidebar/style.scss changes to fix collapse folders by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1572
- Terminal Service by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1570
- fix(i18n): fix typo in ./src/lang/id-id.json by @hyperz111 in https://github.com/Acode-Foundation/Acode/pull/1577
- fix: browser download by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1587
- Terminal initrc support by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1590
- chore(i18n): update de-de.json by @Mr-Update in https://github.com/Acode-Foundation/Acode/pull/1600
- Updated & Added Missing ar-ye.json (Arabic) translations by @Hussain96o in https://github.com/Acode-Foundation/Acode/pull/1601
- Restore terminal tabs by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1592
  - fix: terminal font issue
  - Breaking change: Changed default terminal configs
- feat: service on/off by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1602
- fix: service stop on app exit by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1603
- fix: ED25519 SSH keys not working by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1595
- CI: Nightly Builds by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1612
- style(terminal): Some touch selection handle enhancements by @peasneovoyager2banana2 in https://github.com/Acode-Foundation/Acode/pull/1611
- fix: pip by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1617
- feat: Enable all file access in nightly builds by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1618
- Add support for renaming documents in provider by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1619
- fix: support for Acode terminal SAF URIs by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1621
- fix: rm command by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1623
- feat: add 'check for app updates' setting to toggle the automatic behaviour by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1624
- chore(i18n): update hu-hu.json by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/1626
- Enforce Unix lf endings for shell scripts by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1637
- AutoSuggest install command in terminal by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1638
- feat: add plugin filtering by author and keywords by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1625
  - Refactored filtering logic to support multi-page results and improved UI feedback for filter actions.
- Translation: Update hu-hu.json by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/1640
- fix: init-alpine by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1641
- fix: ANSI escape sequence in init-alpine by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1643
- chore(i18n): update de-de.json by @Mr-Update in https://github.com/Acode-Foundation/Acode/pull/1648
- fix: update proot binaries to support 16kb page size by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1649
- chore(i18n): update id-id.json with new strings by @hyperz111 in https://github.com/Acode-Foundation/Acode/pull/1650
- Translation: Update hu-Hu.json by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/1653
- Add confirmation prompt before closing terminal tabs by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1655
- fix: compatibility for old android versions by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1656
- fix: improve file sharing and URI handling by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1662
  - Improved file sharing and fixed permission issue (also in case of open with , edit with)
- fix: do not restore terminals if axs is dead by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1664
- fix: .capitalize() removed because it changes the translations (also English) by @Mr-Update in https://github.com/Acode-Foundation/Acode/pull/1665
- fix: `switchFile` api to respect custom subtitle by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1672
- Update zh-cn.json and zh-hant.json by @LaunchLee in https://github.com/Acode-Foundation/Acode/pull/1674
- fix: Translation corrected in terminal settings by @Mr-Update in https://github.com/Acode-Foundation/Acode/pull/1676
- fix: Added missing translation for info window in file browser and app settings. by @Mr-Update in https://github.com/Acode-Foundation/Acode/pull/1677
- Translation: Update hungarian hu-HU.json by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/1680
- Update ads plugin and fix some issues of free version by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1683
  - fix: system them on free version
- fix: restore folds when formatting if available by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1682
- fix: Added missing translation for info window in terminal settings by @Mr-Update in https://github.com/Acode-Foundation/Acode/pull/1681
- Translation: Update hungarian hu-hu.json by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/1687
- feat: Add clean install state functionality to app settings by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1690
- Translation: Update hungarian hu-hu.json by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/1693

## v1.11.6 (965)

- fix: Terminal in F-Droid flavour by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1478
- feat: update target SDK to API 35 and fix edge-to-edge compatibility by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1486
- improve German translation by @brian200508 in https://github.com/Acode-Foundation/Acode/pull/1487
- Translation: Update hu-hu.json by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/1489
- chore(update IAP library to lateset version) by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/1405
- feat: font manager ui for managing custom fonts by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1491
- feat: add package updated time display on plugin page by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1494
- chore: update id-id.json by @hyperz111 in https://github.com/Acode-Foundation/Acode/pull/1495
- fix: document provider by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1497
- feat(sponsor page) by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/1496
- fix: load custom fonts on restart by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1499
- Update hu-hu.json by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/1498
- fix: resolve GitHub URI preview issues in server by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1501
- fix: plugins page scrolling by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/1505
- [chore] bump workflow dependencies to latest versions by @Jvr2022 in https://github.com/Acode-Foundation/Acode/pull/1506
- fix: load base app stylesheet in custom editor tab by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/1507
- update src/lang/pt-br.json by @sebastianjnuwu in https://github.com/Acode-Foundation/Acode/pull/1510
- Add code formatter keybind by @UnschooledGamer in https://github.com/Acode-Foundation/Acode/pull/1511
- Added hyphen in quicktools and more strings for i18n by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1516
- chore(i18n): update id-id.json with new strings by @hyperz111 in https://github.com/Acode-Foundation/Acode/pull/1521
- chore(i18n): update hu-hu.json with new strings by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/1520
- Add/Update Bengali (bn-BD) Translation File by @thebadhonbiswas in https://github.com/Acode-Foundation/Acode/pull/1522
- feat: take confirmation before uninstalling terminal by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1528
- fix ui issue by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1527
- fix: disable changing editor theme when system is selected by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1529
- fix: svg render issue by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1530
- fix: encoding detection by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1533
- fix: big screen ui and global search worker issue by @deadlyjack in https://github.com/Acode-Foundation/Acode/pull/1534
- fix: improved terminal mounts by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1537
- chore(i18n): refine Russian (ru-ru.json) localization with updated and new strings by @Nein-Ich-wurde-Gewinnen in https://github.com/Acode-Foundation/Acode/pull/1541
- Fixed Plugin installation issues(in some cases) by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1546
- feat: add option to auto detect encoding by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1547
- fix: ftp infinite loading by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1552
- fix: tab active state when switching tab with api by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1557
- fix: resize of terminal and some small patches by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1562
- fix: fdroid builds by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1565

## v1.11.5 (963)

- Alpine Linux Backend by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1401
- fix: html escaping for console page by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1411
- Create plugin for native libs by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1413
- feat: terminal frontend by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1415
- Update hu-hu.json translation by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/1423, https://github.com/Acode-Foundation/Acode/pull/1425, https://github.com/Acode-Foundation/Acode/pull/1440
- chore: update id-id.json translation by @hyperz111 in https://github.com/Acode-Foundation/Acode/pull/1424, https://github.com/Acode-Foundation/Acode/pull/1447
- All file access permission for terminal by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1426
- refactor: plugins page by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1428
  - Fixed infinite scrolling in case of filtering on both plugin page and sidebar
  - Ui improvements on plugin page
- Revamped few themes(fixes visibility issue) and Added few new ones by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1430
  - New theme: Neon, Sunset, Glass, Glass Dark
  - Revamped themes: System (Dark & Light), Oled, Light
  - System theme option is available on free too.
- fix: scaling issue by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1431
- fix: quicktools toggler responsiveness(scaling) and migrate biome by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1442
- chore: update ace to v1.43.2 by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1443
- feat: add uninstall option in terminal setting and tab subtitle fixes by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1445
- feat: alpine document provider(exposes terminal public dir to saf picker) by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1444
- feat: improved logging + fix terminal installation failure by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1446
- some terminal related quality improvements by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1449
  - fix: dont start selection in case of back gesture
  - remove useless border-radius from terminal container
  - fix: improve terminal cursor positioning for mobile keyboard events
  - fix: update terminal container background when theme changes
- exclude alpine/public while backup by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1450
- Custom port support in Terminal manager by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1459
- 🌐 i18n(locale): update vietnamese translations by @Nekitori17 in https://github.com/Acode-Foundation/Acode/pull/1461
- fix: infinite loading when previewing by @RohitKushvaha01 in https://github.com/Acode-Foundation/Acode/pull/1460
- Feat/some improvements to terminal and its api by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1463
- Fixes/sidebar extension state by clearing and active autocompletion box background by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1466
- feat: add terminal like search and replace history by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1467
- fix: theme issue in terminal context menu
- fix: prevent folder paste loops and improve SAF handling(termux) in cut operation by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1474
  - Add validation to prevent pasting folders into themselves or subdirectories
  - Implement special Termux SAF handling for cut operations with recursive file/folder moving
  - Fix createFileStructure to handle nested paths (foo/bar) for file:// URIs

## v1.11.4 (962)

- Fix renaming current Termux URI file whilst viewing/editing it by @peasneovoyager2banana2
- fix: html preview on unsaved files by @RohitKushvaha01
- Add markdown-it-footnote and task lists support by @UnschooledGamer
- Fix quickTools height fallback by @bajrangCoder
- Comment out column adjustment in touchHandler.js for weird selection by @bajrangCoder
- Update Indonesian Translation by @hyperz111
- feat: :sparkles: Native Websocket Plugin (uses okhttp) by @UnschooledGamer
- fix: unintentional scrolling of tab container while dragging a tab by @peasneovoyager2banana2
- feat. alert user when changing editor theme by @RohitKushvaha01
- feat: Improve handling of intents before files are restored on startup by @bajrangCoder
- fix: don't save state of SAFMode="single" files by @bajrangCoder
- fix: plugin passing undefined to plugin item on plugin page by @bajrangCoder
- Integrated native build information as a local plugin by @RohitKushvaha01
- fix: crash when running unsaved file by @RohitKushvaha01
- feat: show open source plugin url on plugin page by @bajrangCoder
- fix: Make "None" option clickable in select dialog on formatter settings by @bajrangCoder
- fix: show confirm when copy/cut in sidebar instead of alert so user can proceed if they want by @bajrangCoder
- feat: plugin enable/disable functionality and update translations by @UnschooledGamer
- Update hu-hu.json by @summoner001
- Advanced execution interface by @RohitKushvaha01

## v1.11.3 (959)

- feat: added system theme by @RohitKushvaha01
- add: close-inactive-issues.yml by @UnschooledGamer
- Added Executor by @RohitKushvaha01
- fix: Executor Plugin's js module/interface path by @UnschooledGamer
- fix: teardrop goes out of viewport when there is no gutter by @bajrangCoder
- fix: infinite loading screen due to executor by @RohitKushvaha01
- fix: infinite loading when previewing html files by @RohitKushvaha01
- fix: apk related issues

## v1.11.2 (958)

- fix: cors related issues when installing plugins from remote by @bajrangCoder
- fix: Acode ignoring main, readme and icon fields in plugin manifest by @alMukaafih
- feat: inapp acode account login by @bajrangCoder
- fix: launchApp function by @RohitKushvaha01
- Update plugin documentation url by @RohitKushvaha01
- Backup restore fixes by @bajrangCoder
- file: re-emit switch and load file events after plugin load by @bajrangCoder
- fix: File copy-paste retains paste option after file is copied. by @RohitKushvaha01
- Fix sftp sidebar UI issue by @bajrangCoder
- fix: http relative path by @RohitKushvaha01
- Download support by @RohitKushvaha01
- Add Custom File Type Handler API by @bajrangCoder
- fix: applying folds on reopening the app by @bajrangCoder
- feat(tabs): Implement Shadow DOM isolation for non-editor tabs by @bajrangCoder
- remove invalid font by @bajrangCoder
- Improve Indonesian Translation by @hyperz111
- feat: improve changelogs page by @bajrangCoder
- Refactor, feat: Select dialog by @overskul
- Fix: Translate "Donation Message" and some words by @hyperz111
- Fix: "File Not Found" error when previewing HTML files from a Termux directory by @RohitKushvaha01
- Update zh-cn.json and zh-hant.json by @LaunchLee
- fix: console not showing on unsaved html file by @RohitKushvaha01
- File Menu & QuickTools Visibility for editor tabs by @bajrangCoder
- fix: handle edge case for `hideQuickTools` property by @bajrangCoder
- feat: add more new keys(<kbd>Home</kbd>,<kbd>End</kbd>, <kbd>PageUp</kbd>, <kbd>PageDown</kbd>, <kbd>Delete</kbd>) and symbols(`~` `Backtick`,`#` ,`$` ,`%` ,`^`) for quicktools by @bajrangCoder
- Fixed select box issue and improved it by @bajrangCoder
  - Added `x` to delete recent files/folder from dialog
- Update Hungarian translation by @summoner001
- chore(i18n): update vi-vn.json by @Nekitori17
- fix: file not found error by @RohitKushvaha01
- feat: revamped file tree by @bajrangCoder
- fix: pagedown key issue in editor by @bajrangCoder
- feat: open files with arbitrary extension names by @RohitKushvaha01
- add Hebrew language by @elid34
- feat: add support for compound file paths like `.blade.php` by @bajrangCoder
- support string content in tabs by @overskul
- update Tagalog/Filipino language by @ychwah
- fix: keyboard shortcuts leaks into ace editor by @RohitKushvaha01
- Resizeable activity by @RohitKushvaha01
- update ace v1.41.0 by @bajrangCoder
- Fix html content access by @RohitKushvaha01
- fix: path overlap issue in html viewer by @RohitKushvaha01
- fix: only initiate iap stuff in case of paid plugin on sidebar by @bajrangCoder

## v1.11.1 (957)

### Features

- **Syntax Highlighting**: Added syntax highlighting for code blocks on the plugin page using Ace Editor.
- **Theme Settings Fallback**: Implemented a fallback mechanism on the theme settings page when a custom tab is opened.
- **QuickTools Scroll Wheel Support**: Added support for scroll wheel events in QuickTools when in click mode.
- **SFTP Improvements**:
  - Enhanced logging for better debugging.
  - Enabled Bouncy Castle for SFTP, resolving connection issues with certain key types.
- **App Update Mechanism**:
  - Now checks for updates after app startup.
  - Uses a native approach instead of traditional fetch.

### Fixes & Improvements

- **SD Card Plugin**: Handled a few edge cases to prevent crashes.
- **GitHub Plugin Palette Fix**: Resolved an issue where the color palette was breaking the GitHub plugin.
- **Plugin Installation Fixes**:
  - Updated the install button in the sidebar to prevent multiple installations.
  - Fixed the installation mechanism in both the sidebar and the `installPlugin` API.
- **Quality of Life Enhancements**:
  - Various small improvements when installing/uninstalling plugins from the sidebar.

#### ⚠️ Experimental Changes ⚠️

- **Improved Plugin Loading**:
  - Only **theme plugins** load on Acode startup for faster performance.
  - All other plugins load **after** Acode startup.
- **Important for Theme Developers**:
  - Ensure your **plugin ID includes the word "theme"** to be correctly recognized as a theme plugin.
  - No changes are needed for existing theme plugins.
- **Potential Issues**: Since this is an experimental change, some features may break. Please report any issues encountered.

## v1.11.0 (956)

### Fixes

- Fixed a typo: "vission" → "vision" by @ByteJoseph in #1125
- Fixed heading and image alignment issues with `alignment="center"` on the plugin page by @bajrangCoder in #1132
- Fixed file listing in SFTP by @bajrangCoder in #1133
- Fixed fallback to `*/*` when the `accept` attribute is absent in `<input type="file">` in the in-app browser by @bajrangCoder in #1154
- Fixed console not reappearing after page reload in the in-app browser by @bajrangCoder in #1155
- Fixed infinite scroll on the plugin page to remove duplicates by @bajrangCoder in #1171
- Fixed logger to limit its size in #1167
- Fixed an issue where the info dialog wouldn't appear for non-editor tabs in #1167
- Fixed incorrect file attributes in FTP by @bajrangCoder in #1194
- Fixed the palette not opening when triggered from an existing palette by @bajrangCoder in #1197
- Fixed triggering of infinite scroll on plugin page while searching by @bajrangCoder in #1200

### Features

- Improved tab view gesture handling to distinguish between scroll and swipe on the plugin page by @bajrangCoder in #1131
- Added color preview for SVG files by @bajrangCoder in #1135
- Implemented custom editor tab support by @bajrangCoder in #1136
  - Now supports image, video, and audio previews directly in the editor instead of pop-ups
  - Exposed API for plugin developers to add content in editor tabs via `EditorFile`
- Redesigned the About page by @bajrangCoder in #1153
- Added a plugin rebuild option for local plugins by @bajrangCoder in #1150
  - Plugins can use the native HTTP API instead of `fetch` to avoid CORS issues when making network requests
- Redesigned the Plugin page by @bajrangCoder in #1152
  - Added new metadata fields in `plugin.json`: `license`, `changelog`, `keywords`, and `contributors`
- Added a new option to open files in an external app from the file browser in #1163
- Added minor sidebar UI tweaks and improved input element styling in #1164
- Used theme colors in the extra cutout area in landscape mode instead of the default color in #1165
- Improved file info dialog design in #1170
- Added Eruda console support for external sites in Acode's built-in browser in #1172
- Added a new editor setting: **"Fade fold widgets"** by @bajrangCoder in #1195
- Added a command to change the editor and app theme via the command palette by @bajrangCoder in #1197
- Added option to install plugins directly from sidebar extensions app by @bajrangCoder in #1200

### Improvements

- Improved paste operation with proper error handling in #1162
- Rewritten SFTP implementation(#1167):
  - Better performance and stability
  - Improved symlink support with better visual distinction
  - Proper error handling
  - Enhanced file reading (downloading) and writing
  - Uses native APIs for file system operations
  - Better buffer handling—now even 30-40 minute videos load within seconds (faster than internal storage)
  - Emoji support added
- Improved the FTP client (#1193) by @bajrangCoder
  - Supports emoji-named files
  - Improved symlink handling
  - Better handling of videos and images as binary files
  - Displays file names instead of full paths
- Reworked the plugin page UI—now displays essential info such as author, license, price, etc., in the list view by @bajrangCoder in #1196
- Tweaked breadcrumbs in the file browser to follow the app theme in #1167
- Updated the SSH library to `v3.1.2` in #1167
- Removed deprecated APIs in #1167
- Added experimental support for saving native logs in Acode Logger in #1167
- Tweaked the donation page #1188

### Other Changes

- **Chore**: Updated Ace Editor to `v1.39.0`
  - Added CSV & TSV mode
  - Improved search support for multi-line patterns (`\n`, `\t`)
  - And more—see the Ace Changelog
- Many translation updates for `hu-hu` by @summoner

## v1.10.7 (955)

- Update hu-hu.json by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/1092
- build(deps): bump path-to-regexp and express by @dependabot in https://github.com/Acode-Foundation/Acode/pull/1093
- Update hu-hu.json by @summoner001 in https://github.com/Acode-Foundation/Acode/pull/1094
- Exclude python `venv` and php `vendor` folders to speedup startup by @Jobians in https://github.com/Acode-Foundation/Acode/pull/1096
- Update de-de.json to 1.10.6.954 by @Micha-he in https://github.com/Acode-Foundation/Acode/pull/1097
- Update pl-pl.json by @andrewczm in https://github.com/Acode-Foundation/Acode/pull/1099
- minor fixes and tweaks by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1103
  - Added new command(file explorer) to open file manager
  - Added copy button to code blocks on plugin page
  - some error logging for debugging
  - few markdown tweaks
- Updating Brazilian Portuguese language by @sebastianjnuwu in https://github.com/Acode-Foundation/Acode/pull/1102
- add className by @NezitX in https://github.com/Acode-Foundation/Acode/pull/1104
- Add monochrome icon by @Npepperlinux in https://github.com/Acode-Foundation/Acode/pull/1108
- fix: issue while making request to any ipv4, etc from app by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1107
- Update zh-cn.json and zh-hant.json by @LaunchLee in https://github.com/Acode-Foundation/Acode/pull/1109
- fix: show "No matches found" when palette has no matching items by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1110
- build(deps): bump systeminformation from 5.21.8 to 5.23.14 by @dependabot in https://github.com/Acode-Foundation/Acode/pull/1111
- Follow up for #1110 by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1112
- fix: cleanup plugin install state on failed installations by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1113
- feat: implement infinite scroll for plugin list by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1114
- feat: add quick install button for plugins in sidebar by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1115
- Plugin Dependencies by @alMukaafih in https://github.com/Acode-Foundation/Acode/pull/1030
- updated install state to reflect fs behaviour of android by @alMukaafih in https://github.com/Acode-Foundation/Acode/pull/1118
- fix: clean broken or half installed plugins on start by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1121
- few improvements by @bajrangCoder in https://github.com/Acode-Foundation/Acode/pull/1122

## v1.10.6 (954)

### New Features

- **Install State for Plugins**: Added an install state to improve plugin updates (#1026) by @alMukaafih, further enhanced by @bajrangCoder.
- **Selection Mode in File Browser**: Introduced a selection mode in the file browser by @bajrangCoder.
- **Persistent Notification System**: Added a persistent notification system with toast notifications by @bajrangCoder.
- **In-App Browser Command**: Added a command to open an in-app browser with a given URL by @angeloyana.
- **Font Size Shortcut Keys**: Added new key shortcuts for changing font size by @bajrangCoder:
  - Increase Font Size: `Ctrl - +` or `Ctrl - =`
  - Decrease Font Size: `Ctrl + -` or `Ctrl - _`
- **Command Palette Enhancements**:
  - "Open Plugin Page" command for quick access to plugin pages, especially for keyboard users.
  - "Copy Device Info" command to share device information for troubleshooting.
- **GitHub Alert Support**: Added GitHub alert support in plugin descriptions by @bajrangCoder.
- **File Tab Drop Behavior**: Dropping a file tab into any input or editor now inserts its path by @bajrangCoder.
- **File Browser Context Menu**: Added a "Copy URI" option in the file browser context menu by @bajrangCoder.
- **Project Import as ZIP**: Added the option to import projects as ZIP files by @bajrangCoder.
- **Backup Plugins**: You can now back up plugins, whether they are paid or free by @bajrangCoder.
- **Task List Markdown Support**: Added support for task lists (`- [x]`) in the plugin page markdown by @bajrangCoder.
- **Install as Plugin for ZIP Files**: Added the "Install as Plugin" option in the sidebar files section for ZIP files containing a `plugin.json` in the root directory by @bajrangCoder.
- **`acode.installPlugin` API**: Introduced an API for plugins to install other plugins with user consent by @bajrangCoder(available from versionCode: `954`).
- **View Changelogs in Settings**: Added an option in the settings page to view changelogs directly inside the app by @bajrangCoder.
- **App Update Checker**: Implemented an app update checker that runs on startup by @bajrangCoder.
- feat: copy/cut current line when selection is empty with same key shortcut by @angeloyana
- feat: add symlinks support in SFTP by @bajrangCoder

### Fixes

- **Plugin Loading Failures**: Improved handling of plugin loading failures by @bajrangCoder:
  - Prevents the app from crashing when plugins fail to load.
  - Shows user feedback for each failed plugin while continuing to load others.
- **Internal URL Navigation**: Replaced browser navigation with scroll behavior for internal links in plugin descriptions. Links to the same markdown now scroll instead of opening a browser by @bajrangCoder.
- **Pro Version Ads Issue**: Fixed an issue where plugin context menu actions displayed ads even if the Pro version was purchased by @UnschooledGamer.
- **Termux Private URI Operations**: Resolved issues with deleting folders/files and renaming files in Termux private URI file systems.
- **Logger Enhancements**: Improved the logger to automatically detect failures and use `console.error` in Acode.
- **Preview and Server Port Issue**: Fixed an issue where the browser did not open on the given port when the preview port and server port differed.
- **Font Persistence**: Resolved an issue where fonts did not persist after restarting the app.
- **Markdown Linking**: Fixed issues with linking to headings within the same page in markdown.
- **Search Bar in File Browser**: Fixed a bug where the search bar in the file browser would get stuck and become unclosable.
- **Theme Page Issues**: Addressed issues with theme plugins, including preview rendering and checkbox state changes.
- **Formatter Mode Selection**: Fixed the formatter ignoring the selected mode for files by @alMukaafih.
- fix: fetch plugin updates even if any fails by @UnschooledGamer
- fix: plugin update page by removing unwanted option icon @bajrangCoder

### Others

- **Plugin Refactor**: Migrated the old plugin update icon to a new toast-like notification widget.

### Translators

- Updated translations for specific languages contributed by:
  - **@Micha-he**: `de-de.json`
  - **@LaunchLee**: `zh-cn.json` and `zh-hant.json`
  - **@andrewczm**: `pl-pl.json`
  - **@Nekitori17**: `vi-vn`
  - **@s4ntiksu**: `ru-ru.json`
  - **@summoner001**: `hu-hu.json`
  - **@antikruk**: `be-by.json`

---

## [1.10.5] (953)

- New
  - Plugin Filtering System in #1011
  - feat: Add more action menu in sidebar plugin in #1017
  - Implement Logger system in #1020
  - Feat: Use Current File for preview (Toggle option) in #1006
  - updated ace editor to v1.36.2 in #1025

- Fixes
  - Update de-de.json in #1039
  - fixed sidebar plugin search list scrolling in #1002
  - Improve zh-TW traditional Chinese translation in #1004
  - fix: Fixed save all changes option in #1010
  - chore(i18n): vi-vn in #1016
  - removed auto paste of url on plugin page in #1023
  - fixed weird spacing issue on header #925 in #1024
  - Update zh-cn.json and zh-hant.json in #1031
  - Refactor Iap.java: Use WeakReference for Context and Activity to prevent memory leaks in #1040
  - Updated Polish translation in #1043
  - ru-ru improved in #1041
  - Update pl-pl.json in #1044 & #1045
  - fix: termux related fs operations failure in #1046

## [1.10.4] (952)

- New
  - Nested Files/Folder Creation
  - Updated ace to latest version
  - Improved displaying of Download count on Plugins page as well as on Sidebar
  - Enhanced search functionality to allow searching across all available plugins from the "all" section of the plugin page.
  - Added a new option on Help page for submitting bug reports.
- Fixes
  - Fixed issue with the search bar on the plugin page
  - Fixed issue with the search bar closing accidentally when clicking elsewhere on the screen

## [1.10.2]

- New
  - [x] **Updated Ace editor** | 947
    - Updated Ace editor to version 1.33.1.

## [1.10.1]

- New
  - [x] **Updated Ace editor** | 946
    - Updated Ace editor to version 1.32.9
- Fixes
  - [x] **Scrolling** | 946
    - Fixed scrollbars not showing up properly.

## [1.10.0]

- New
  - [x] **Ace editor** | 937
    - Updated Ace editor to version 1.32.7
- Fixes
  - [x] **UI** | 944
    - Fixed status and navigation text color not visible in light theme.
  - [x] **Plugin** | 944
    - Fixed updates for plugin not showing up.
  - [x] **Markdown** | 945
    - Fixed markdown preview not working properly.
  - [x] **Text selection** | 937
    - Fixed context menu not showing up when selecting all text from context menu after click and hold.

## [1.9.0]

- New
  - [x] **New in app browser** | 324
    - New in app browser with new UI.
    - You can emulate multiple devices.
  - [x] **New mode** | 933
    - Zig mode
    - Astro mode
- Fixes
  - [x] **File** | 931
    - Fixed not able share, edit or open with other apps.
    - Fixed file rename not working properly. | 934
  - [x] **Preview** | 934
    - Fixed preview where it opens browser two times.

## [1.8.8]

- New
  - [x] **Natural Scrolling** | 331
    - Acode now uses natural scrolling.
- Fixes
  - [x] **Selecting text** | 331
    - Fixed an issue where selecting text using long press and adding text to selection behaves unexpectedly.
  - [x] **Open folders** | 331
    - Fixed an issue where removing folder from sidebar doesn't remove the selected folder.

## [1.8.7]

- New
  - [x] **Updated Ace editor** | 318
    - Updated Ace editor to version 1.28.0
  - [x] **New problems page** | 318
    - You can now see all the problems in one place.
    - You can also see the problems in opened file.
  - [x] **New settings** | 318
    - New settings to toggle side buttons.
  - [x] **New Plugin API** | 318
    - `SideButton` is a new component that can be used to add side buttons.
  - [x] **New theme color** | 318
    - New `danger-color` and `danger-text-color` theme color.
  - [x] **New key binding** | 318
    - Use `Ctrl+Shift+X` key binding to open problems page.
  - [x] **Plugin** | 320
    - Install plugin directly from browser.
  - [x] **Intent** | 323
    - Plugin has now API to handle intent with uri acode://module/action/value.
- Fixes
  - [x] **Plugin page** | 318
    - Improved plugin page UI.
    - Shows plugin quickly when opened and loads new information in background.
  - [x] **Unsaved changes** | 318
    - Fixed unsaved changes not showing up in file when app restarted.
  - [x] **Quicktools** | 319
    - Fixed quicktools slides back when touch moved slightly.
  - [x] **Settings** | 321
    - Fixed settings not saving properly.
  - [x] **Internal storage** | 322
    - Fixed renaming file.
  - [x] **Side buttons** | 323
    - Fixed side buttons not shown properly.
  - [x] **Open folders** | 330
    - Fixed move file/folder not working properly.
  - [x] **Editor** | 330
    - Improved scrolling.
  - [x] **Quicktools** | 330
    - Improved quicktools.

## [1.8.6] - Build 313

- New
  - [x] **Search in settings**
    - You can now search for any settings in settings page.
- Updates
  - [x] **Language**
    - Updated language pack for Russian, Spanish, Portuguese and Deutsche.
  - [x] **Updated Ace editor**
    - Updated Ace editor to version 1.5.0
- Fixes
  - [x] **Sidebar search**
    - Fixed sidebar search not rendering words with special characters.
  - [x] **Not Loading**
    - Fixed app not loading on older devices.
  - [x] **Scrolling**
    - Fixed scrolling not working properly on some devices.
  - [x] **Eruda console**
    - Fixed eruda console not working properly.
  - [x] **Scrollbar**
    - Fixed scrollbar not working properly.
  - [x] **Custom theme**
    - Fixed custom theme not working properly.

## [1.8.5] - Build 295

- New
  - [x] **Scroll speed**
    - New 'Fast x2' scroll speed.
  - [x] **Touch handling**
    - Prevent accidental touch when tapping tear drop.
  - [x] **Color Preview**
    - You can now see color preview in css, scss, less, stylus and sass codes.
    - No need to select the whole color.
    - Enable/disable this feature from editor settings.
  - [x] **Smaller app size**
    - Reduced app size.
  - [x] **Updated icon pack**
    - Updated icon pack (mono color).
  - [x] **Default file encoding**
    - You can set default file encoding from settings.
  - [x] **File encoding**
    - Remember file encoding for each file.
  - [x] **Sidebar apps**
    - File list and extension list now remembers scroll position.
  - [x] **File tab bar**
    - When repositioning file tab bar, tab container will scroll when current tab is at the edge.
- Fixes
  - [x] **Touch handling**
    - Fixed teardrop and text menu not updated when switching tabs.
  - [x] **File encoding**
    - Fixed file encoding not working properly.
  - [x] **File icon**
    - Fixed inconsistent file icon.
  - [x] **JavaScript console**
    - Fixed JavaScript console not opening.
  - [x] **Ads**
    - Fixed ads taking screen when keyboard is open.
  - [x] **Insert file**
    - Fixed 'insert file' in opened folder not working properly.

## [1.8.4] - Build 283

- New
  - [x] **Updated Ace editor**
    - Updated Ace editor to version 1.22.0
  - [x] **Open files position**
    - **Bottom** `beta`: This is new option for open files position. You can change
      this from settings. This will open files in bottom of the screen.
  - [x] **Search in All Files** `beta`
    - This feature can be used to search and replace in all files in the opened projects.
    - To use this feature, open side bar and click on the search icon.
    - Note: This feature is in beta, so it may not work as expected.
  - [x] **Fast File Listing in Find Files (Ctrl + P)**
    - Loads files at startup and caches them for faster loading.
    - Watches file being created or modified from sidebar and updates the list
      accordingly.
  - [x] **Ctrl Key Functionality**
    - Keyboard shortcuts:
      - Ctrl+S: Save
      - Ctrl+Shift+P: Open the command palette. (Your shortcut may be different
        depending on what is saved in .keybindings.json file.)
  - [x] **Plugin API**
    - `contextMenu` is a component that can be used to show context menu in your plugin page.
  - [x] **Customisable quick tools**
    - You can now customise quick tools from settings.
- Fixes
  - [x] **Scrolling Issue**
    - Resolved an issue causing automatic scrolling from the cursor's
      position when the back button is pressed with the soft keyboard up.
    - Fixed a bug where scrollbar gets visible even when the file is not
      scrollable.
  - [x] **Active files in sidebar**
    - Fixed active files taking whole height of sidebar.
  - [x] **File opened using intent**
    - Fixed file opened using intent is not set as active file.
  - [x] **App doesn't load**
    - Fixed an issue where the app wouldn't load when an error occurred.
  - [x] **File tab bar**
    - Changing file tab bar position will not make editor lose focus.
  - [x] **Sidebar**
    - Fixed sidebar resized unknowingly when dragged to open or close it.
  - [x] **Close all tabs**
    - Fixed "close all" action opens up multiple confirm dialog for every unsaved file.
    - Now it will ask what to do with unsaved files.
  - [x] **File changed alert**
    - Fixed file changed alert showing up even when file is not changed.
  - [x] **Explore**
    - Fixed file not opening when opened from Explore.
  - [x] **Extensions app in sidebar**
    - Fixed extensions app's explore not rendering properly.
  - [x] **Minor bugs**
    - Fixed many minor bugs.
    - Improved stability.

## [1.8.3] - Build 278

- [x] Bugs fixes

## [1.8.2] - Build 276

- [x] Updated ace editor to version v1.18.0
- [x] Bugs fixes

## [1.8.1] - Build 274

- [x] Clicking on gutter will go to that line
- [x] Plugin Stability improvement
- [x] Updated ace editor
- [x] Bugs fixes

## [1.8.0] - Build 272

- [x] Plugins can support themes, fonts and sidebar items
- [x] Redesigned sidebar and quicktools
- [x] UI improvements
- [x] Bugs fixes

## [1.7.2] - Build 268

- [x] Added new command to toggle quick tools
- [x] Added back search in quick tools
- [x] Palette will close on ESC key
- [x] Plugin settings UI
- [x] Bugs fixes

## [1.7.1] - Build 266

- [x] Swipe to change tab in plugins page
- [x] Fixed update paid plugin
- [x] Bugs fixes

## [1.7.0] - Build 262

- [x] New medium size teardrop
- [x] Fixed some indic languages rendering
- [x] Fixed selection bug
- [x] Support for paid plugins
- [x] Quick tools improvement
- [x] Settings will have info button, you can see more info about settings
- [x] Updated plugin system
- [x] You can see plugin review and rating
- [x] GitHub is removed from app but, you can still use it from plugin
- [x] Bugs fixes

## [1.7.0] - Build 260

- [x] Quick tools improvement
- [x] Settings will have info button, you can see more info about settings
- [x] Updated plugin system
- [x] You can see plugin review and rating
- [x] GitHub is removed from app but, you can still use it from plugin
- [x] Bugs fixes

## [1.6.1] - Build 245

- [x] Updated plugin CDN

## [1.6.0] - Build 244

- [x] Updated plugin APIs
- [x] Updated text menu
- [x] Install plugin form device
- [x] Updated ace editor

## [1.6.0] - Build 239

- [x] Fixed horizontal scroll bug
- [x] Updated ace editor

## [1.6.0] - Build 235

- [x] Retry FTP/SFTP connection when fail
- [x] Supports plugin
- [x] Updated custom theme settings
- [x] Set custom port for preview in app settings
- [x] New option find file
- [x] Stability improvement
- [x] UI improvement
- [x] Fixed keyboard issues
- [x] Fixed tap hold to select text
- [x] Fixed loading files using FTP/SFTP
- [x] Fixed File checking
- [x] Fixed settings
- [x] Various fixes
