async function benchmarkOpenCode({ measure, render, command, terminal, sample, phase, cwd, report }) {
	if (phase === "cold") {
		await measure("install", () =>
			command(
				"npm install -g --prefix=$PWD/prefix --cache=$PWD/cache --no-fund --no-audit opencode-ai@latest",
				600000,
			),
		);
		await command('export PATH="$PWD/prefix/bin:$PATH" && opencode --version > version.txt');
		sample.version = (await Executor.execute(`cat ${cwd}/version.txt`, true)).trim();
	}
	if (phase !== "cold") await command('export PATH="$PWD/prefix/bin:$PATH"');
	const start = performance.now();
	const model = render(/Build\s+·\s+\S+/, null, 300000).then(() => {
		sample.model = Math.round(performance.now() - start);
	}, (error) => {
		// A missing model label must not hide local shell and palette results.
		report.failures ??= {};
		report.failures[phase + "-model"] = String(error);
	});
	await measure("prompt", () => render("Ask anything", "opencode\r", 240000));
	sample.bursts = [];
	for (let i = 0; i < 10; i++) {
		const text = `acode-perf-key${i}`;
		const start = performance.now();
		await render(text, text, 60000);
		sample.bursts.push(Math.round(performance.now() - start));
		await render("Ask anything", "\x15", 60000);
	}
	sample.keys = [];
	// Keep the rendered token on one row even on narrow terminals.
	for (const group of ["1234567", "89abcde", "fghijkl"]) {
		let typed = "key-";
		await render(typed, typed, 60000);
		for (const char of group) {
			const start = performance.now();
			typed += char;
			await render(typed, char, 60000);
			sample.keys.push(Math.round(performance.now() - start));
		}
		await render("Ask anything", "\x15", 60000);
	}
	await model;
	await measure("palette", () => render("Switch model", "\x10", 30000));
	try {
		await measure("scroll", () => scrollPalette(terminal));
	} catch (error) {
		report.failures ??= {};
		report.failures[phase + "-scroll"] = String(error);
	}
	await measure("cancel", () => render("Ask anything", "\x1b", 30000));
	await measure("shellMode", () => render("Run a command", "!", 30000));
	const file = `action-${phase}.txt`;
	await render("exit shell mode", `echo $((6*7)) > ${file}`, 30000);
	await measure("fileWrite", async () => {
		terminal.input("\r");
		const deadline = performance.now() + 90000;
		while (performance.now() < deadline) {
			const result = await Executor.execute(`cat ${cwd}/${file}`, true).catch(() => "");
			if (result.trim() === "42") return;
			await new Promise((resolve) => setTimeout(resolve, 250));
		}
		throw new Error("OpenCode did not write the expected file");
	});
	terminal.input("\x03");
	await new Promise((resolve) => setTimeout(resolve, 400));
	await measure("exit", () => render("root@localhost", "\x03", 30000));
}

async function scrollPalette(terminal) {
	const buffer = terminal.buffer.active;
	const lines = () => Array.from({ length: terminal.rows }, (_, row) =>
		buffer.getLine(buffer.baseY + row)?.translateToString(true),
	);
	const before = new Set(lines());
	// The picker handles arrow keys even when Page Down is ignored.
	for (let attempt = 0; attempt < 60; attempt++) {
		terminal.input("\x1b[B");
		await new Promise((resolve) => setTimeout(resolve, 150));
		if (lines().filter((line) => line && !before.has(line)).length >= 2) return;
	}
	throw new Error("Palette did not scroll");
}
