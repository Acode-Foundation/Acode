// Also runs in the Android test WebView. All timings are milliseconds.
async function benchmarkTerminal(workloads) {
	const mini = workloads.includes("opencode-mini");
	if (mini && workloads.includes("opencode")) throw new Error("Run full and mini OpenCode separately");
	const openCode = workloads.includes("opencode") || mini;
	const install = workloads.includes("opencode-install");
	const manager = acode.require("terminal");
	const results = {};
	const start = performance.now();
	const session = await manager.createServer({ name: "Terminal benchmark" });
	const { terminal, websocket } = session.component;
	const rendered = waitForTerminal(terminal);
	let directory;
	try {
		await rendered("root@localhost");
		results.prompt = performance.now() - start;
		results.echo = [];
		let typed = "";
		for (const char of "0123456789abcdefghij") {
			// Vary the phase relative to vsync instead of always hitting the same frame.
			await new Promise((resolve) => setTimeout(resolve, 40 + ((typed.length * 7) % 31)));
			let received;
			websocket.addEventListener(
				"message",
				() => {
					received = performance.now();
				},
				{ once: true },
			);
			const before = performance.now();
			typed += char;
			await rendered(typed, char);
			const after = performance.now();
			if (!received) throw new Error("Missing shell echo");
			results.echo.push([received - before, after - received]);
		}
		const commandStart = performance.now();
		await rendered("command-42", "\x15printf 'command-%s\\n' \"$((6*7))\"\r");
		results.command = performance.now() - commandStart;
		const prompts = performance.now();
		await rendered("prompts-42", ":\r".repeat(20) + "printf 'prompts-%s\\n' \"$((6*7))\"\r");
		results.prompts = performance.now() - prompts;
		if (workloads.includes("node")) {
			results.node = [];
			for (let i = 0; i < 5; i++) {
				results.node.push(await timeCommand("node -p '6 * 7'", "42"));
			}
		}
		if (workloads.includes("vite") || openCode || install) {
			const dir = (await Executor.execute("mktemp -d /tmp/acode-cli.XXXXXX", true)).trim();
			if (!/^\/tmp\/acode-cli\.[a-zA-Z0-9]{6}$/.test(dir)) throw new Error("Invalid test directory");
			directory = dir;
		}
		if (workloads.includes("vite")) {
			await Executor.execute(`mkdir "${directory}/vite"`, true);
			// Android's executor needs an explicit shell for compound commands.
			const project = (command) => `sh -c 'cd "${directory}/vite" && ${command}'`;
			await Executor.execute(
				project(`echo "<script type=module src=/main.js></script>" > index.html &&
				echo "console.log(42)" > main.js &&
				npm install --no-audit --no-fund --save-exact vite@8.3.8`),
				true,
			);
			results.npm = await timeCommand(
				project("npm ci --offline --no-audit --no-fund >/dev/null && echo installed"),
				"installed",
			);
			results.vite = await timeCommand(
				project("./node_modules/.bin/vite build >/dev/null && test -s dist/index.html && echo built"),
				"built",
			);
		}
		let executable = "opencode";
		if (install) {
			const prefix = `${directory}/prefix`;
			executable = `${prefix}/bin/opencode`;
			results.install = await timeCommand(
				`sh -c 'npm install -g --prefix=${prefix} --cache=${directory}/cache --no-audit --no-fund opencode-ai@1.19.6 >/dev/null && echo installed'`,
				"installed",
			);
			results.versionCheck = await timeCommand(`${executable} --version`, "1.19.6");
		}
		if (openCode) {
			const home = `${directory}/home`;
			await Executor.execute(`mkdir "${home}"`, true);
			const flags = mini ? " --mini --no-replay" : "";
			const launch = `cd ${home} && HOME=${home} OPENCODE_DISABLE_AUTOUPDATE=1 ${executable}${flags}\r`;
			const before = performance.now();
			await rendered("Ask anything", launch, 180000);
			results.interface = mini ? "mini" : "full";
			results.openCode = performance.now() - before;
			results.typing = [];
			for (let i = 0; i < 5; i++) {
				const text = `acode-perf-key${i}`;
				const sent = performance.now();
				await rendered(text, text, 20000);
				results.typing.push(performance.now() - sent);
				await rendered("Ask anything", "\x15", 20000);
			}
			terminal.input("\x03");
			await new Promise((resolve) => setTimeout(resolve, 400));
			await rendered("root@localhost", "\x03", 20000);
		}
		return results;
	} finally {
		await closeBenchmarkSession(manager, session);
		if (directory) await Executor.execute(`rm -rf "${directory}"`, true);
	}

	async function timeCommand(command, expected) {
		const before = performance.now();
		const output = await Executor.execute(command, true);
		if (output.trim() !== expected) throw new Error(`Unexpected output for ${command}`);
		return performance.now() - before;
	}
}

function waitForTerminal(terminal) {
	return function rendered(token, input, timeout = 10000) {
		return new Promise((resolve, reject) => {
			const subscription = terminal.onRender(check);
			const timer = setTimeout(() => {
				subscription.dispose();
				reject(new Error(`Terminal did not render ${token}`));
			}, timeout);
			if (input) terminal.input(input);
			else check();

			function check() {
				const buffer = terminal.buffer.active;
				for (let row = buffer.baseY; row < buffer.length; row++) {
					const line = buffer.getLine(row)?.translateToString() ?? "";
					if (/Segmentation fault|Bun has crashed|Permission denied|command not found/.test(line)) {
						subscription.dispose();
						clearTimeout(timer);
						reject(new Error(`Command failed while waiting for ${token}: ${line.trim()}`));
						break;
					}
					if (typeof token === "string" ? line.includes(token) : token.test(line)) {
						clearTimeout(timer);
						subscription.dispose();
						resolve();
						break;
					}
				}
			}
		});
	};
}

async function benchmarkSession({ measure, command, manager, options, session, phase, web }) {
	const component = session.component;
	if (phase === "cold") {
		await command('export ACODE_MATRIX_SESSION=first && echo "{}" > package.json');
		await measure("install", () => command("npm install --no-audit --no-fund --save-exact is-number@7.0.0"));
		await measure("isolation", async () => {
			const peer = await manager.createServer({ ...options, name: "Isolation check" });
			try {
				const second = await prepareSession(peer, options.cwd, web, "terminal");
				await second.command('test -z "$ACODE_MATRIX_SESSION" && export ACODE_MATRIX_SESSION=second');
				await command('test "$ACODE_MATRIX_SESSION" = first');
			} finally {
				await closeBenchmarkSession(manager, peer);
			}
		});
	} else {
		await command('test -z "$ACODE_MATRIX_SESSION" && export ACODE_MATRIX_SESSION=restarted npm_config_offline=true');
	}
	if (web) await command("test ! -d node_modules");
	await measure("dependency", () =>
		command('node -e \'if (!require("is-number")(42)) process.exit(1)\''),
	);
	await measure("resize", async () => {
		const { cols, rows } = component.terminal;
		await component.resizeTerminal(100, 40, true);
		try {
			await command('test "$(stty size)" = "40 100"');
		} finally {
			await component.resizeTerminal(cols, rows, true);
		}
	});
	await measure("reconnect", async () => {
		const dropped = component.websocket;
		dropped.close();
		for (let attempt = 0; attempt < 100; attempt++) {
			if (component.websocket !== dropped && component.isConnected) {
				await command('test -n "$ACODE_MATRIX_SESSION" && test -f package.json');
				return;
			}
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		throw new Error("Session failed to reconnect");
	});
}
async function closeBenchmarkSession(manager, { id, file }) {
	await manager.close(id);
	if (!file?.tab?.isConnected) return;
	file._skipTerminalCloseConfirm = true;
	await file.remove(true, { ignorePinned: true });
}
