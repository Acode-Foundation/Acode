// Disposable simulator/emulator only. Each pair shares one project and HOME.
async function benchmarkApps(workloads) {
	const web = workloads.includes("web");
	const reopen = workloads.includes("reopen");
	const trials = workloads.includes("once") || reopen ? 1 : 3;
	const apps = workloads.filter((item) => !["web", "once", "reopen", "poll"].includes(item));
	if (reopen && (!web || apps.join() !== "opencode")) throw new Error("Use matrix,web,reopen,opencode");
	const supported = ["terminal", "opencode", "vite", "react", "express", "next", "go", "dart"];
	if (!apps.length || apps.some((app) => !supported.includes(app))) {
		throw new Error("Invalid application benchmark");
	}
	const tools = ["curl"];
	if (apps.some((app) => ["terminal", "opencode", "vite", "react", "express", "next"].includes(app))) {
		tools.push("nodejs", "npm");
	}
	if (apps.includes("go")) tools.push("go");
	if (apps.includes("dart")) tools.push("unzip", "patchelf", "binutils", "xz");
	await Executor.execute(`apk add ${tools.join(" ")}`, true);
	const reports = [];
	for (const app of apps) {
		for (let trial = 1; trial <= trials; trial++) {
			const report = { app, trial, runtime: web ? "web" : "linux" };
			if (workloads.includes("poll") && ["vite", "react"].includes(app)) report.polling = true;
			try {
				await runAppPair(report, web, reopen);
			} catch (error) {
				report.error = String(error).slice(-4000);
			}
			reports.push(report);
			console.log("TERMINAL_PAIR", JSON.stringify(report));
		}
	}
	return reports;
}

async function runAppPair(report, web, reopen) {
	const manager = acode.require("terminal");
	const base = web && !["opencode", "go", "dart"].includes(report.app) ? "/public" : "/tmp";
	const cwd = (await Executor.execute(`mktemp -d ${base}/acode-app.XXXXXX`, true)).trim();
	if (!/^\/(public|tmp)\/acode-app\.[a-zA-Z0-9]{6}$/.test(cwd)) {
		throw new Error("Invalid benchmark directory");
	}
	let session;
	try {
		const options = { name: "App benchmark", cwd };
		if (typeof benchmarkPort === "number") options.port = benchmarkPort;
		let shell;
		const phases = reopen ? ["cold", "warm", "warm2", "warm3"] : ["cold", "warm"];
		for (const phase of phases) {
			// The extra OpenCode check shares a Linux install across fresh sessions.
			const useWeb = web && !(reopen && phase === "cold");
			const sample = { runtime: useWeb ? "web" : "linux" };
			report[phase] = sample;
			const measure = benchmarkTimer(report, sample);
			if (reopen || !session || report.app === "terminal") {
				await measure("session", async () => {
					if (session) await closeBenchmarkSession(manager, session);
					session = await manager.createServer(options);
					shell = await prepareSession(session, cwd, useWeb, report.app);
				});
			}
			const { render, command, terminal } = shell;
			if (report.app === "terminal") {
				await benchmarkSession({ measure, command, manager, options, session, phase, web });
			} else if (report.app === "opencode") {
				try {
					await benchmarkOpenCode({ measure, render, command, terminal, sample, phase, cwd, report });
				} catch (error) {
					if (!reopen || !report.cold.version) throw error;
					// Each scheduled launch gets its own PTY. Retain partial input timings.
					report.failures ??= {};
					report.failures[phase] = String(error);
				}
			} else {
				await benchmarkWorkload({ measure, command, phase, report, app: report.app });
			}
		}
		if (report.failures) report.error = "Application checks failed";
	} finally {
		try {
			if (session) await closeBenchmarkSession(manager, session);
		} finally {
			// Android's guest rm wrapper handles hardlinks that BusyBox cannot remove under PRoot.
			await Executor.execute(`busybox rm -rf ${cwd}`, true).catch(() =>
				Executor.execute(`rm -rf ${cwd}`, true),
			);
		}
	}
}

function benchmarkTimer(report, sample) {
	return async (name, action) => {
		report.step = name;
		const start = performance.now();
		await action();
		sample[name] = Math.round(performance.now() - start);
		delete report.step;
	};
}

async function prepareSession(session, cwd, web, app) {
	const { terminal } = session.component;
	const render = waitForTerminal(terminal);
	await render("root@localhost");
	const command = benchmarkShell(terminal);
	await command(
		`cd ${cwd} && mkdir -p home && export HOME=$PWD/home GOCACHE=$PWD/cache CI=1 NEXT_TELEMETRY_DISABLED=1 DART_SUPPRESS_ANALYTICS=true`,
	);
	if (web) {
		await command('test -n "$ACODE_WEB_PORT"');
		if (!["opencode", "go", "dart"].includes(app)) {
			await command('test "$(node -p process.arch)" = wasm32');
		}
	} else await command("export ACODE_LINUX=1");
	return { render, command, terminal };
}

function benchmarkShell(terminal) {
	let sequence = 0;
	return (command, timeout = 300000) =>
		new Promise((resolve, reject) => {
			const token = `BE${++sequence}=`;
			const subscription = terminal.onWriteParsed(check);
			const timer = setTimeout(() => finish("command timed out"), timeout);
			terminal.input(`${command}; printf '\\n${token}%d\\n' "$?"\r`);

			function check() {
				const buffer = terminal.buffer.active;
				for (let i = buffer.length - 1; i >= buffer.baseY; i--) {
					const line = buffer.getLine(i)?.translateToString(true);
					if (!line?.startsWith(token) || !/^\d+$/.test(line.slice(token.length))) continue;
					const tail = [];
					for (let j = Math.max(0, i - 75); j <= i; j++) tail.push(buffer.getLine(j)?.translateToString(true));
					finish(line === token + "0" ? null : tail.join("\n"));
					break;
				}
			}

			function finish(error) {
				clearTimeout(timer);
				subscription.dispose();
				if (error) reject(new Error(error));
				else resolve();
			}
		});
}
