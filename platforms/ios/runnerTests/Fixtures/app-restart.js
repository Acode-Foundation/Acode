// Called by two separate simulator app launches. The first reports its unique
// temporary directory suffix so only its own project is reopened and removed.
async function benchmarkRestart(suffix, workload) {
	const manager = acode.require("terminal");
	const seed = suffix === "seed";
	const cwd = seed
		? (await Executor.execute("mktemp -d /public/acode-restart.XXXXXX", true)).trim()
		: "/public/acode-restart." + suffix;
	if (!/^\/public\/acode-restart\.[a-zA-Z0-9]{6}$/.test(cwd)) throw new Error("Invalid restart project");
	const report = { app: "restart", phase: seed ? "seed" : "verify", folder: cwd.slice(-6) };
	let session;
	try {
		session = await manager.createServer({ name: "Offline test", cwd, port: benchmarkPort });
		const { command } = await prepareSession(session, cwd, true, "terminal");
		if (workload === "vite") {
			const phase = seed ? "cold" : "warm";
			report.app = "vite-restart";
			report[phase] = {};
			const measure = benchmarkTimer(report, report[phase]);
			try {
				if (!seed) {
					await command("export npm_config_offline=true && test ! -d node_modules");
					await measure("restore", () => command(
						`test -s dist/index.html && node -e 'if (require("vite/package.json").version !== "8.3.8") process.exit(1)'`,
					));
				}
				await benchmarkWorkload({ measure, command, phase, report, app: "vite" });
			} catch (error) {
				report.error = String(error).slice(-4000);
			}
			return [report];
		}
		const check = "node -e 'if (!require(\"is-number\")(42)) process.exit(1)'";
		if (seed) {
			await command(`node -e 'require("dns").promises.lookup("registry.npmjs.org").then(({address})=>{if (!address.startsWith("127.")&&address!=="::1") console.log("resolved")})' | grep -qx resolved`);
			await command('echo "{}" > package.json');
			await command("npm install --save-exact is-number@7.0.0");
		} else {
			await command("export npm_config_offline=true && test ! -d node_modules");
			await command(check);
			const start = performance.now();
			await command("npm ci --offline");
			report.install = Math.round(performance.now() - start);
		}
		await command(check);
		return [report];
	} finally {
		if (session) await closeBenchmarkSession(manager, session);
		if (!seed) await Executor.execute("rm -rf " + cwd, true);
	}
}
